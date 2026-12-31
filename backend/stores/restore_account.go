package stores

import (
	"database/sql"
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/utils"
)

// settingsFields are the file's keys a restore takes, one to a field of the request.
var settingsFields = []string{"weight_unit", "distance_unit", "calorie_target", "protein_target", "carb_target", "fat_target", "timezone",
	"display_name", "goal", "days_per_week", "experience", "equipment", "plates_lbs", "plates_kg", "food_hidden", "weight_hidden", "less_motion"}

// settings takes the file's settings for an account that has never logged anything, and
// otherwise leaves the account's. Each field is held to the rules of PUT /settings
// (CheckSettings); one that breaks them is left as it was.
func (r *restorer) settings(raw json.RawMessage) error {
	var fields map[string]json.RawMessage
	if len(raw) == 0 || len(raw) > maxRestoreDoc || json.Unmarshal(raw, &fields) != nil || fields == nil {
		return nil
	}
	var logged bool
	if err := r.tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM workouts WHERE user_id = ?1)
		OR EXISTS (SELECT 1 FROM programs WHERE user_id = ?1) OR EXISTS (SELECT 1 FROM weight_logs WHERE user_id = ?1)
		OR EXISTS (SELECT 1 FROM food_logs WHERE user_id = ?1) OR EXISTS (SELECT 1 FROM saved_foods WHERE user_id = ?1)
		OR EXISTS (SELECT 1 FROM own_foods WHERE user_id = ?1) OR EXISTS (SELECT 1 FROM exercises WHERE owner_user_id = ?1)`,
		r.uid).Scan(&logged); err != nil {
		return err
	}
	if logged {
		r.res.Settings = SettingsKept
		return nil
	}
	accepted := map[string]json.RawMessage{}
	for _, key := range settingsFields {
		v, ok := fields[key]
		if !ok {
			continue
		}
		var one models.UpdateSettingsRequest
		body, err := json.Marshal(map[string]json.RawMessage{key: v})
		if err == nil && json.Unmarshal(body, &one) == nil && CheckSettings(&one) == nil {
			accepted[key] = v
		}
	}
	var req models.UpdateSettingsRequest
	body, err := json.Marshal(accepted)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(body, &req); err != nil {
		return err
	}
	// Each passed alone; this trims the name.
	if err := CheckSettings(&req); err != nil {
		return err
	}
	if _, err := upsertSettings(r.tx, r.uid, req); err != nil {
		return err
	}
	// Targets that were handed out there, not chosen, are not a choice here either. A file from
	// before the field had its numbers shown: saving them above keeps them so.
	if string(fields["targets_chosen"]) == "false" {
		if _, err := r.tx.Exec(`UPDATE user_settings SET targets_chosen = 0 WHERE user_id = ?`, r.uid); err != nil {
			return err
		}
	}
	// Who finished the first-run questions there is not asked them again here.
	var done string
	if json.Unmarshal(fields["onboarded_at"], &done) == nil {
		if at, err := time.Parse(time.RFC3339, done); err == nil && at.Year() >= 1900 && at.Year() <= r.now.Year()+10 {
			if _, err := r.tx.Exec(`UPDATE user_settings SET onboarded_at = COALESCE(onboarded_at, ?) WHERE user_id = ?`,
				at.UTC().Format(time.RFC3339), r.uid); err != nil {
				return err
			}
		}
	}
	r.res.Settings = SettingsApplied
	return nil
}

func slugOK(s string) bool {
	return len(s) <= 40 && (s == "" || validUID(strings.ReplaceAll(s, " ", "-")))
}

// exerciseResolver finds the row an export's exercise means on this server. The catalogue is
// only ever read.
type exerciseResolver struct {
	// uuids and names are the account's own exercises; a merged one answers with its target.
	uuids map[string]int64
	names map[string]int64
	// active counts the non-archived ones, which MaxCustomExercises caps.
	active int
	cache  map[ExportExerciseRef]int64
	// catalogue is read once, on first use: the file may name thousands of exercises it does not
	// hold, and the database has one connection.
	catalogue *catalogueIndex
}

// catalogueIndex is the catalogue's rows by each of the things a reference names one by; where
// several share one, the first.
type catalogueIndex struct{ oedb, slug, name map[string]int64 }

// nameKey is a name as two exercises are told apart by it: trimmed, and as SQLite's NOCASE
// compares it, which folds A to Z only.
func nameKey(s string) string {
	b := []byte(strings.TrimSpace(s))
	for i, c := range b {
		if c >= 'A' && c <= 'Z' {
			b[i] = c + 'a' - 'A'
		}
	}
	return string(b)
}

func (r *restorer) customExercises(rows []ExportCustomExercise) error {
	x := &r.ex
	x.uuids, x.names, x.cache = map[string]int64{}, map[string]int64{}, map[ExportExerciseRef]int64{}
	merged := map[int64]int64{}
	if err := r.each(`SELECT id, COALESCE(custom_uuid, ''), name, archived_at IS NOT NULL, merged_into_id FROM exercises WHERE owner_user_id = ?`,
		func(rows *sql.Rows) error {
			var id int64
			var uuid, name string
			var archived bool
			var into sql.NullInt64
			if err := rows.Scan(&id, &uuid, &name, &archived, &into); err != nil {
				return err
			}
			x.uuids[uuid] = id
			if !archived {
				x.names[nameKey(name)] = id
				x.active++
			}
			if into.Valid {
				merged[id] = into.Int64
			}
			return nil
		}, r.uid); err != nil {
		return err
	}
	for uuid, id := range x.uuids {
		for range 20 {
			to, ok := merged[id]
			if !ok {
				break
			}
			id = to
		}
		x.uuids[uuid] = id
	}

	const kind = "custom_exercises"
	byOldID, mergedInto := map[int64]int64{}, map[int64]int64{}
	// What the file's first exercise under each uuid says.
	first := map[string]string{}
	for _, e := range rows {
		var made time.Time
		if e.CreatedAt != nil {
			made = *e.CreatedAt
		}
		uuid := e.CustomUUID
		if !validUID(uuid) {
			uuid = derivedUID("exercise", strconv.FormatInt(e.ID, 10), made.UTC().Format(time.RFC3339), e.Name)
		}
		unnumbered := e
		unnumbered.ID = 0
		says, err := json.Marshal(unnumbered)
		if err != nil {
			return err
		}
		if a, ok := first[uuid]; !ok {
			first[uuid] = string(says)
		} else if a != string(says) {
			r.res.refuse(kind, uuid, e.Name, ReasonDuplicateID)
			continue
		}
		id, held := x.uuids[uuid]
		if !held {
			// custom_uuid is unique across the server. One that is somebody else's is not
			// taken: this account gets its own, the same one every time.
			var taken bool
			if err := r.tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM exercises WHERE custom_uuid = ?)`, uuid).Scan(&taken); err != nil {
				return err
			}
			own := uuid
			if taken {
				own = derivedUID("exercise", nameKey(e.Name), uuid, strconv.FormatInt(r.uid, 10))
				id, held = x.uuids[own]
			}
			if !held && e.ArchivedAt == nil {
				id, held = x.names[nameKey(e.Name)]
			}
			if !held {
				reason := ""
				var err error
				if id, reason, err = r.insertCustom(e, own, made); err != nil {
					return err
				}
				if reason != "" {
					r.res.refuse(kind, uuid, e.Name, reason)
					continue
				}
				r.res.Counts[kind].Added++
				// Merged into a catalogue exercise: the link goes by the catalogue's ids.
				if e.MergedInto != nil && e.ArchivedAt != nil {
					to, ok, err := r.catalogueID(*e.MergedInto)
					if err != nil {
						return err
					}
					if ok {
						if _, err := r.tx.Exec(`UPDATE exercises SET merged_into_id = ? WHERE id = ? AND owner_user_id = ?`, to, id, r.uid); err != nil {
							return err
						}
						id = to
					}
				} else if e.MergedIntoID != nil {
					mergedInto[id] = *e.MergedIntoID
				}
			} else {
				r.res.Counts[kind].Unchanged++
			}
		} else {
			r.res.Counts[kind].Unchanged++
		}
		x.uuids[uuid] = id
		if e.ID != 0 {
			byOldID[e.ID] = id
		}
	}
	for id, old := range mergedInto {
		if to, ok := byOldID[old]; ok && to != id {
			if _, err := r.tx.Exec(`UPDATE exercises SET merged_into_id = ? WHERE id = ? AND owner_user_id = ?`, to, id, r.uid); err != nil {
				return err
			}
		}
	}
	return nil
}

// insertCustom makes one of the account's own exercises. Slugs outside today's lists are kept:
// rows written before the lists were narrowed hold them (see taxonomy.go).
func (r *restorer) insertCustom(e ExportCustomExercise, uuid string, made time.Time) (int64, string, error) {
	var secondary, steps []string
	name := strings.TrimSpace(e.Name)
	if json.Unmarshal(orEmptyList(e.SecondaryMuscles), &secondary) != nil || json.Unmarshal(orEmptyList(e.Instructions), &steps) != nil ||
		name == "" || !slugOK(e.MuscleGroup) || !slugOK(e.Equipment) || !slugOK(e.Category) {
		return 0, ReasonInvalid, nil
	}
	for _, m := range secondary {
		if !slugOK(m) {
			return 0, ReasonInvalid, nil
		}
	}
	if e.ArchivedAt == nil && r.ex.active >= MaxCustomExercises {
		return 0, ReasonCustomLimit, nil
	}
	tracking := e.TrackingType
	if !ValidTrackingType(tracking) {
		tracking = DefaultTrackingType(e.Category, "")
	}
	var archived any
	if e.ArchivedAt != nil {
		archived = e.ArchivedAt.UTC()
	}
	sec, err := json.Marshal(append([]string{}, secondary...))
	if err != nil {
		return 0, "", err
	}
	ins, err := json.Marshal(append([]string{}, steps...))
	if err != nil {
		return 0, "", err
	}
	id, err := insertID(r.tx, `INSERT INTO exercises
		(name, muscle_group, secondary_muscles, category, equipment, description, instructions, tracking_type, owner_user_id, custom_uuid, archived_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		name, e.MuscleGroup, string(sec), e.Category, e.Equipment, e.Description, string(ins), tracking, r.uid, uuid, archived, r.made(made))
	if err != nil {
		if utils.IsUniqueViolation(err) {
			return 0, ReasonNameTaken, nil
		}
		return 0, "", err
	}
	if e.ArchivedAt == nil {
		r.ex.active++
		r.ex.names[nameKey(name)] = id
	}
	return id, "", nil
}

func orEmptyList(raw json.RawMessage) []byte {
	if len(raw) == 0 {
		return []byte("[]")
	}
	return raw
}

func (r *restorer) catalogue() (*catalogueIndex, error) {
	if r.ex.catalogue != nil {
		return r.ex.catalogue, nil
	}
	c := &catalogueIndex{oedb: map[string]int64{}, slug: map[string]int64{}, name: map[string]int64{}}
	add := func(m map[string]int64, key string, id int64) {
		if _, ok := m[key]; !ok && key != "" {
			m[key] = id
		}
	}
	if err := r.each(`SELECT id, COALESCE(oedb_id, ''), COALESCE(slug, ''), name FROM exercises WHERE owner_user_id IS NULL ORDER BY id`,
		func(rows *sql.Rows) error {
			var id int64
			var oedb, slug, name string
			if err := rows.Scan(&id, &oedb, &slug, &name); err != nil {
				return err
			}
			add(c.oedb, oedb, id)
			add(c.slug, slug, id)
			add(c.name, name, id)
			return nil
		}); err != nil {
		return nil, err
	}
	r.ex.catalogue = c
	return c, nil
}

// catalogueID finds a catalogue row by the catalogue's id, then its slug, and for a reference
// that carries neither (a row from before the catalogue had ids) its exact name.
func (r *restorer) catalogueID(ref ExportExerciseRef) (int64, bool, error) {
	c, err := r.catalogue()
	if err != nil {
		return 0, false, err
	}
	if id, ok := c.oedb[ref.OedbID]; ok {
		return id, true, nil
	}
	if id, ok := c.slug[ref.Slug]; ok {
		return id, true, nil
	}
	if ref.OedbID == "" && ref.Slug == "" && ref.CustomUUID == "" {
		id, ok := c.name[ref.Name]
		return id, ok, nil
	}
	return 0, false, nil
}

// lookupExercise finds what a reference means here without making anything; 0 is nothing.
func (r *restorer) lookupExercise(ref ExportExerciseRef) (int64, error) {
	ref.ID = 0
	if id, ok := r.ex.cache[ref]; ok {
		return id, nil
	}
	if ref.CustomUUID != "" {
		if id, ok := r.ex.uuids[ref.CustomUUID]; ok {
			return id, nil
		}
	}
	id, ok, err := r.catalogueID(ref)
	if err != nil || ok {
		return id, err
	}
	return r.ex.names[nameKey(ref.Name)], nil
}

// exercise resolves a reference in a workout or program, making it the account's own when
// nothing here matches. sets say how a new one is tracked.
func (r *restorer) exercise(ref ExportExerciseRef, sets []ExportSet) (int64, string, error) {
	ref.ID = 0
	id, err := r.lookupExercise(ref)
	if err != nil {
		return 0, "", err
	}
	ok := id != 0
	if !ok {
		category, tracking := "strength", TrackingWeightReps
		for _, s := range sets {
			if s.Distance > 0 {
				category, tracking = "cardio", TrackingDistanceTime
				break
			}
			if s.Duration > 0 && s.Reps == 0 {
				tracking = TrackingTime
			}
		}
		uuid := derivedUID("unknown exercise", ref.OedbID, ref.Slug, ref.CustomUUID, nameKey(ref.Name), strconv.FormatInt(r.uid, 10))
		// Made by an earlier restore and archived since: the same one again.
		if id, ok = r.ex.uuids[uuid]; !ok {
			var reason string
			var err error
			id, reason, err = r.insertCustom(ExportCustomExercise{Name: ref.Name, Category: category, Equipment: "other", TrackingType: tracking}, uuid, r.now)
			if err != nil {
				return 0, "", err
			}
			if reason != "" {
				return 0, ReasonUnknownExercise, nil
			}
			r.ex.uuids[uuid] = id
			r.res.CreatedExercises++
		}
	}
	r.ex.cache[ref] = id
	return id, "", nil
}

// trackingOverrides restores how the account tracks catalogue exercises; a choice made here
// stays.
func (r *restorer) trackingOverrides(rows []ExportTrackingOverride) error {
	const kind = "tracking_overrides"
	for _, o := range rows {
		if !ValidTrackingType(o.TrackingType) {
			r.res.refuse(kind, "", o.Exercise.Name, ReasonInvalid)
			continue
		}
		id, ok, err := r.catalogueID(o.Exercise)
		if err != nil {
			return err
		}
		if !ok {
			r.res.refuse(kind, "", o.Exercise.Name, ReasonUnknownExercise)
			continue
		}
		res, err := r.tx.Exec(`INSERT OR IGNORE INTO exercise_tracking_overrides (user_id, exercise_id, tracking_type) VALUES (?, ?, ?)`,
			r.uid, id, o.TrackingType)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n > 0 {
			r.res.Counts[kind].Added++
		} else {
			r.res.Counts[kind].Unchanged++
		}
	}
	return nil
}
