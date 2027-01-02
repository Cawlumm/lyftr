package stores

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/importer"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/phonephotos"
	"github.com/Cawlumm/lyftr-backend/phonesync"
)

// ExportSchemaVersion is bumped when the JSON export changes in a way a reader of the
// previous shape would misread (a renamed or re-typed field). Adding a field does not bump it.
const ExportSchemaVersion = 1

// ExportStore reads everything one account owns and writes it out. Both formats stream: a
// workout at a time, so a multi-year history never sits in memory as one string.
type ExportStore struct{ db *sql.DB }

func NewExportStore(db *sql.DB) *ExportStore { return &ExportStore{db: db} }

// ExportExerciseRef names an exercise two ways: by this server's id, which only means
// something here, and by a key that survives a move to another server: oedb_id and slug for a
// catalog exercise, custom_uuid for one the user made.
type ExportExerciseRef struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	OedbID     string `json:"oedb_id,omitempty"`
	Slug       string `json:"slug,omitempty"`
	CustomUUID string `json:"custom_uuid,omitempty"`
}

type ExportSet struct {
	UID       string  `json:"uid,omitempty"`
	SetNumber int     `json:"set_number"`
	Reps      int     `json:"reps"`
	Weight    float64 `json:"weight"`
	Duration  int     `json:"duration"`
	Distance  float64 `json:"distance"`
	RPE       float64 `json:"rpe"`
	IsWarmup  bool    `json:"is_warmup"`
}

type ExportWorkoutExercise struct {
	UID           string            `json:"uid,omitempty"`
	Exercise      ExportExerciseRef `json:"exercise"`
	OrderIndex    int               `json:"order_index"`
	Notes         string            `json:"notes"`
	RestSeconds   int               `json:"rest_seconds"`
	SupersetGroup *int              `json:"superset_group"`
	// TrackingType is the exercise's type for this account (its override, else its own). The
	// CSV carries it; the JSON export already holds both halves as custom_exercises and
	// tracking_overrides, so it is not repeated there.
	TrackingType string      `json:"-"`
	Sets         []ExportSet `json:"sets"`
}

// ExportOffer is what a phone's workout says of a program's set (packages/shared/src/phone/offers.ts).
// From marks a first weight: the plan had none, and the phone never wrote it into the program. A
// server's export has none of these.
type ExportOffer struct {
	Set    string          `json:"set"`
	At     string          `json:"at"`
	Weight float64         `json:"weight"`
	Reps   int             `json:"reps"`
	From   json.RawMessage `json:"from,omitempty"`
}

type ExportWorkout struct {
	ID              int64     `json:"id"`
	UID             string    `json:"uid,omitempty"`
	Name            string    `json:"name"`
	Notes           string    `json:"notes"`
	Duration        int       `json:"duration"`
	StartedAt       time.Time `json:"started_at"`
	TZOffsetMinutes *int      `json:"tz_offset_minutes"`
	CreatedAt       time.Time `json:"created_at"`
	ProgramID       *int64    `json:"program_id"`
	ProgramDayID    *int64    `json:"program_day_id"`
	// The links by the ids that travel; the numbers above mean something on one server only.
	ProgramUID    string `json:"program_uid,omitempty"`
	ProgramDayUID string `json:"program_day_uid,omitempty"`
	// Every day the workout stood for when it was made of several, its own the last.
	CoveredDayIDs  []int64  `json:"covered_day_ids,omitempty"`
	CoveredDayUIDs []string `json:"covered_day_uids,omitempty"`
	// Set when an edit of the program removed the day this was logged under, which the
	// due-day tracker reads differently from a workout that never had a day.
	ProgramDayDropped bool                    `json:"program_day_dropped,omitempty"`
	Exercises         []ExportWorkoutExercise `json:"exercises"`
	Offers            []ExportOffer           `json:"offers,omitempty"`
}

type ExportProgramSet struct {
	UID             string   `json:"uid,omitempty"`
	SetNumber       int      `json:"set_number"`
	TargetReps      int      `json:"target_reps"`
	TargetWeight    float64  `json:"target_weight"`
	SuggestedWeight *float64 `json:"suggested_weight"`
	SuggestedReps   *int     `json:"suggested_reps"`
	SuggestedIsPR   bool     `json:"suggested_is_pr"`
	TargetDuration  int      `json:"target_duration"`
	TargetDistance  float64  `json:"target_distance"`
	// Taken away by hand: no workout fills it in again.
	WeightCleared bool `json:"weight_cleared,omitempty"`
}

type ExportProgramExercise struct {
	UID           string             `json:"uid,omitempty"`
	Exercise      ExportExerciseRef  `json:"exercise"`
	OrderIndex    int                `json:"order_index"`
	Notes         string             `json:"notes"`
	RestSeconds   int                `json:"rest_seconds"`
	SupersetGroup *int               `json:"superset_group"`
	Sets          []ExportProgramSet `json:"sets"`
}

type ExportProgramDay struct {
	UID        string                  `json:"uid,omitempty"`
	ID         int64                   `json:"id"`
	OrderIndex int                     `json:"order_index"`
	Name       string                  `json:"name"`
	IsRestDay  bool                    `json:"is_rest_day"`
	Exercises  []ExportProgramExercise `json:"exercises"`
}

type ExportProgram struct {
	UID       string             `json:"uid,omitempty"`
	ID        int64              `json:"id"`
	Name      string             `json:"name"`
	Notes     string             `json:"notes"`
	CreatedAt time.Time          `json:"created_at"`
	Days      []ExportProgramDay `json:"days"`
	Starter   bool               `json:"starter,omitempty"`
	// Exercises that belong to no day: none are written today, but a row left that way by an
	// older version is data the account holds, so it is kept rather than dropped.
	Exercises []ExportProgramExercise `json:"exercises,omitempty"`
}

type ExportCustomExercise struct {
	ID               int64           `json:"id"`
	CustomUUID       string          `json:"custom_uuid"`
	Name             string          `json:"name"`
	MuscleGroup      string          `json:"muscle_group"`
	SecondaryMuscles json.RawMessage `json:"secondary_muscles"`
	Category         string          `json:"category"`
	Equipment        string          `json:"equipment"`
	TrackingType     string          `json:"tracking_type"`
	Description      string          `json:"description"`
	Instructions     json.RawMessage `json:"instructions"`
	ArchivedAt       *time.Time      `json:"archived_at"`
	MergedIntoID     *int64          `json:"merged_into_id"`
	// Set when the exercise was merged into a catalogue one, which the number above cannot name
	// on another server.
	MergedInto *ExportExerciseRef `json:"merged_into,omitempty"`
	CreatedAt  *time.Time         `json:"created_at"`
}

// ExportTrackingOverride is the caller's own choice of how a catalog exercise is tracked.
type ExportTrackingOverride struct {
	Exercise     ExportExerciseRef `json:"exercise"`
	TrackingType string            `json:"tracking_type"`
}

type ExportSettings struct {
	WeightUnit    string          `json:"weight_unit"`
	CalorieTarget int             `json:"calorie_target"`
	ProteinTarget int             `json:"protein_target"`
	CarbTarget    int             `json:"carb_target"`
	FatTarget     int             `json:"fat_target"`
	Timezone      string          `json:"timezone"`
	DisplayName   string          `json:"display_name"`
	OnboardedAt   *string         `json:"onboarded_at"`
	Goal          string          `json:"goal"`
	DaysPerWeek   int             `json:"days_per_week"`
	Experience    string          `json:"experience"`
	Equipment     []string        `json:"equipment"`
	PlatesLbs     models.PlateSet `json:"plates_lbs"`
	PlatesKg      models.PlateSet `json:"plates_kg"`
	FoodHidden    bool            `json:"food_hidden"`
	WeightHidden  bool            `json:"weight_hidden"`
	LessMotion    bool            `json:"less_motion"`
	TargetsChosen bool            `json:"targets_chosen"`
}

// ExportMeta is what the caller knows that the database does not.
type ExportMeta struct {
	AppVersion string
	Now        time.Time
	// Account is the account itself. Its password and tokens are not part of it.
	Account ExportAccount
	// Identities are the account's, see accounts.Identity.
	Identities []accounts.Identity
	// ShopID is the account's name at the payment company, "" for one that has none.
	ShopID string
}

type ExportAccount struct {
	Email     string    `json:"email"`
	CreatedAt time.Time `json:"created_at"`
	// ConsentAt is when the terms were agreed to, where the server asks for that.
	ConsentAt *time.Time `json:"consent_at,omitempty"`
}

// About reads what an export says of the account itself.
func (m *ExportMeta) About(ctx context.Context, a accounts.Store, uid int64) (err error) {
	u, err := a.ByID(ctx, uid)
	if err != nil {
		return err
	}
	m.Account = ExportAccount{Email: u.Email, CreatedAt: u.CreatedAt.UTC(), ConsentAt: u.ConsentAt}
	if m.Identities, err = a.Identities(ctx, uid); err == nil {
		m.ShopID, err = a.HeldShopID(ctx, uid)
	}
	return err
}

// ExportTableKeys says where each user-owned table lands in the JSON export. A table with an
// empty key is deliberately left out; ExportOmitted gives the reason. A test holds this list to
// the schema, so a table added later fails until someone decides which of the two it is.
var ExportTableKeys = map[string]string{
	"user_settings":     "settings",
	"workouts":          "workouts",
	"workout_exercises": "workouts[].exercises",
	"sets":              "workouts[].exercises[].sets",
	"programs":          "programs",
	"program_days":      "programs[].days",
	"program_exercises": "programs[].days[].exercises",
	"program_sets":      "programs[].days[].exercises[].sets",
	"weight_logs":       "weight_logs",
	"food_logs":         "food_logs",
	"saved_foods":       "saved_foods",
	"own_foods":         "own_foods",
	"exercises":         "custom_exercises",
	"sync_parcels":      "phone_documents",
	"kept_documents":    "other_documents",
	"social_identities": "linked_sign_ins",

	"exercise_tracking_overrides": "tracking_overrides",
}

// ExportOmitted lists the tables the export leaves out, with why.
var ExportOmitted = map[string]string{
	"phone_photos":               "the photos of the phones' own exercises: every phone holds them, as with the files of exercise-photos",
	"gone_identities":            "what is left to remove at Google of accounts that are gone",
	"gone_customers":             "what is left to delete at the payment company of accounts that are gone",
	"users":                      "the account itself: credentials and tokens stay on the server; its address, dates and shop_id are in the file (ExportMeta)",
	"sync_logs":                  "server bookkeeping: how far the account's phones are",
	"reset_codes":                "credentials, not data the account holds",
	"limits":                     "server bookkeeping: how often somebody tried to sign in, for a few hours",
	"refresh_tokens":             "credentials, not data the account holds",
	"active_sessions":            "a workout in progress: a client-shaped draft that is saved as a workout when finished",
	"deleted_workout_client_ids": "server bookkeeping: ids of deleted workouts, so a late retry cannot re-create one",
	"deleted_log_client_ids":     "server bookkeeping: ids of deleted food and weight entries, so a late retry cannot re-create one",
	"deleted_uids":               "server bookkeeping: ids of deleted entries, so a restore does not bring them back",
	"restore_aliases":            "server bookkeeping: ids a restore found already held, so deleting stays deleted",
	"exercise_translations":      "catalog text, not the account's",
	"catalog_sync":               "server bookkeeping for the shared catalog",
	"migration_flags":            "server bookkeeping",
	"sqlite_sequence":            "SQLite's own counter",
	"first_weight_links":         "server bookkeeping: which workouts say a weight the plan had none of; the weight itself is in the program",
}

func exportUnits() map[string]string {
	return map[string]string{"weight": "lb", "distance": "m", "duration": "s"}
}

type jsonDoc struct {
	w     *bufio.Writer
	enc   *json.Encoder
	wrote bool
}

func newJSONDoc(w io.Writer) *jsonDoc {
	bw := bufio.NewWriterSize(w, exportBufferSize)
	enc := json.NewEncoder(bw)
	enc.SetEscapeHTML(false)
	return &jsonDoc{w: bw, enc: enc}
}

func (d *jsonDoc) open() error {
	_, err := d.w.WriteString("{")
	return err
}

func (d *jsonDoc) key(name string) error {
	if d.wrote {
		if _, err := d.w.WriteString(","); err != nil {
			return err
		}
	}
	d.wrote = true
	b, _ := json.Marshal(name)
	if _, err := d.w.Write(b); err != nil {
		return err
	}
	_, err := d.w.WriteString(":")
	return err
}

func (d *jsonDoc) value(name string, v any) error {
	if err := d.key(name); err != nil {
		return err
	}
	return d.enc.Encode(v)
}

// array writes name: [ ... ] with each element encoded as it is produced.
func (d *jsonDoc) array(name string, each func(emit func(any) error) error) error {
	if err := d.key(name); err != nil {
		return err
	}
	if _, err := d.w.WriteString("["); err != nil {
		return err
	}
	first := true
	emit := func(v any) error {
		if !first {
			if _, err := d.w.WriteString(","); err != nil {
				return err
			}
		}
		first = false
		return d.enc.Encode(v)
	}
	if err := each(emit); err != nil {
		return err
	}
	_, err := d.w.WriteString("]")
	return err
}

func (d *jsonDoc) close() error {
	if _, err := d.w.WriteString("}\n"); err != nil {
		return err
	}
	return d.w.Flush()
}

// WriteJSON writes the whole account as one JSON document.
func (s *ExportStore) WriteJSON(w io.Writer, uid int64, meta ExportMeta) error {
	settings, err := s.settings(uid)
	if err != nil {
		return fmt.Errorf("export settings: %w", err)
	}
	d := newJSONDoc(w)
	steps := []func() error{
		d.open,
		func() error { return d.head(meta) },
		func() error { return d.value("units", exportUnits()) },
		func() error { return d.value("settings", settings) },
		func() error {
			return d.array("custom_exercises", func(emit func(any) error) error {
				return s.eachCustomExercise(uid, func(e ExportCustomExercise) error { return emit(e) })
			})
		},
		func() error {
			return d.array("tracking_overrides", func(emit func(any) error) error {
				return s.eachTrackingOverride(uid, func(o ExportTrackingOverride) error { return emit(o) })
			})
		},
		func() error {
			return d.array("workouts", func(emit func(any) error) error {
				return s.eachWorkout(uid, func(w *ExportWorkout) error { return emit(w) })
			})
		},
		func() error {
			return d.array("programs", func(emit func(any) error) error {
				return s.eachProgram(uid, func(p *ExportProgram) error { return emit(p) })
			})
		},
		func() error {
			return d.array("weight_logs", s.flatRows("weight_logs", uid))
		},
		func() error {
			return d.array("food_logs", s.flatRows("food_logs", uid))
		},
		func() error {
			return d.array("saved_foods", s.flatRows("saved_foods", uid))
		},
		func() error {
			return d.array("own_foods", s.flatRows("own_foods", uid))
		},
		func() error {
			return d.phoneDocuments(context.Background(), uid, phonesync.NewServer(NewSyncStore(s.db)))
		},
		func() error {
			// Read whole: a person's documents are capped (MaxKept). The phone reads this list too.
			docs, err := NewKeptStore(s.db).List(uid, "")
			if err != nil {
				return err
			}
			return d.value("other_documents", docs)
		},
		d.close,
	}
	for _, step := range steps {
		if err := step(); err != nil {
			return err
		}
	}
	return nil
}

// WritePhonesJSON is WriteJSON for a server for phones only, where an account holds nothing but what its
// phones sent.
func WritePhonesJSON(ctx context.Context, w io.Writer, uid int64, sync *phonesync.Server, photos phonephotos.Store, meta ExportMeta) error {
	d := newJSONDoc(w)
	for _, step := range []func() error{
		d.open,
		func() error { return d.head(meta) },
		func() error { return d.phoneDocuments(ctx, uid, sync) },
		func() error { return d.phonePhotos(ctx, uid, photos) },
		d.close,
	} {
		if err := step(); err != nil {
			return err
		}
	}
	return nil
}

func (d *jsonDoc) head(meta ExportMeta) error {
	err := errors.Join(
		d.value("schema_version", ExportSchemaVersion),
		d.value("exported_at", meta.Now.UTC().Format(time.RFC3339)),
		d.value("app_version", meta.AppVersion),
		d.value("made_by", "server"),
		d.value("account", meta.Account),
		d.value("linked_sign_ins", append([]accounts.Identity{}, meta.Identities...)))
	if meta.ShopID != "" {
		err = errors.Join(err, d.value("shop_id", meta.ShopID))
	}
	return err
}

// phoneDocuments is what the account's phones hold and sent here, as they sent it: the last version of
// each document, and the mark of each one that was deleted.
func (d *jsonDoc) phoneDocuments(ctx context.Context, uid int64, sync *phonesync.Server) error {
	return d.array("phone_documents", func(emit func(any) error) error {
		return sync.Current(ctx, uid, func(doc json.RawMessage) error { return emit(doc) })
	})
}

// phonePhotos is the photos the account's phones put on their own exercises, one in memory at a time.
// A file without photos has no phone_photos.
func (d *jsonDoc) phonePhotos(ctx context.Context, uid int64, photos phonephotos.Store) error {
	ids, err := photos.IDs(ctx, uid)
	if err != nil || len(ids) == 0 {
		return err
	}
	return d.array("phone_photos", func(emit func(any) error) error {
		for _, id := range ids {
			jpeg, err := photos.Get(ctx, uid, id, false)
			if errors.Is(err, phonephotos.ErrNone) { // removed since it was listed
				continue
			}
			if err == nil {
				err = emit(struct {
					ID   string `json:"id"`
					JPEG []byte `json:"jpeg_base64"`
				}{id, jpeg})
			}
			if err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *ExportStore) settings(uid int64) (ExportSettings, error) {
	st, err := scanSettings(s.db.QueryRow(userSettingsSelect+` WHERE user_id = ?`, uid))
	if errors.Is(err, sql.ErrNoRows) {
		st, err = models.DefaultUserSettings(uid), nil
	}
	if err != nil {
		return ExportSettings{}, err
	}
	return ExportSettings{st.WeightUnit, st.CalorieTarget, st.ProteinTarget, st.CarbTarget, st.FatTarget, st.Timezone, st.DisplayName,
		st.OnboardedAt, st.Goal, st.DaysPerWeek, st.Experience, st.Equipment,
		st.PlatesLbs, st.PlatesKg, st.FoodHidden, st.WeightHidden, st.LessMotion, st.TargetsChosen}, nil
}

// exportPage is how many rows one read takes before the cursor is closed and they are
// written. Every read here is bounded this way because the database holds one connection: a
// cursor left open while a slow client takes its time would freeze every other request.
const exportPage = 200

// exportBufferSize is the JSON writer's buffer; a variable so a test can make it flush early.
var exportBufferSize = 32 << 10

// flatRows dumps a table that has no children by its columns, whatever they are, so a column
// added to it is exported without anyone remembering to. user_id is the caller's own and adds
// nothing to the file, and old_uid is bookkeeping of a restore. Rows are read a page at a time by id, and written with no cursor open.
func (s *ExportStore) flatRows(table string, uid int64) func(emit func(any) error) error {
	return func(emit func(any) error) error {
		after := int64(0)
		for {
			page, err := s.flatPage(table, uid, after)
			if err != nil {
				return err
			}
			for _, row := range page {
				if err := emit(row); err != nil {
					return err
				}
			}
			if len(page) < exportPage {
				return nil
			}
			after = page[len(page)-1]["id"].(int64)
		}
	}
}

func (s *ExportStore) flatPage(table string, uid, after int64) ([]map[string]any, error) {
	rows, err := s.db.Query(`SELECT * FROM `+table+` WHERE user_id = ? AND id > ? ORDER BY id LIMIT ?`, uid, after, exportPage)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	cols, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	var page []map[string]any
	for rows.Next() {
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		row := make(map[string]any, len(cols))
		for i, c := range cols {
			if c == "user_id" || c == "old_uid" {
				continue
			}
			if b, ok := vals[i].([]byte); ok {
				row[c] = string(b)
			} else {
				row[c] = vals[i]
			}
		}
		page = append(page, row)
	}
	return page, rows.Err()
}

func rawJSONOr(s sql.NullString, fallback string) json.RawMessage {
	if s.Valid && json.Valid([]byte(s.String)) {
		return json.RawMessage(s.String)
	}
	return json.RawMessage(fallback)
}

func (s *ExportStore) eachCustomExercise(uid int64, fn func(ExportCustomExercise) error) error {
	rows, err := s.db.Query(`SELECT e.id, COALESCE(e.custom_uuid, ''), e.name, e.muscle_group, e.secondary_muscles, e.category, e.equipment,
		e.tracking_type, e.description, e.instructions, e.archived_at, e.merged_into_id, e.created_at,
		t.id, t.name, COALESCE(t.oedb_id, ''), COALESCE(t.slug, '')
		FROM exercises e LEFT JOIN exercises t ON t.id = e.merged_into_id AND t.owner_user_id IS NULL
		WHERE e.owner_user_id = ? ORDER BY e.id`, uid)
	if err != nil {
		return err
	}
	defer rows.Close()
	var all []ExportCustomExercise
	for rows.Next() {
		var e ExportCustomExercise
		var sec, ins sql.NullString
		var archived, created sql.NullTime
		var merged, intoID sql.NullInt64
		var intoName, intoOedb, intoSlug sql.NullString
		if err := rows.Scan(&e.ID, &e.CustomUUID, &e.Name, &e.MuscleGroup, &sec, &e.Category, &e.Equipment,
			&e.TrackingType, &e.Description, &ins, &archived, &merged, &created,
			&intoID, &intoName, &intoOedb, &intoSlug); err != nil {
			return err
		}
		e.SecondaryMuscles = rawJSONOr(sec, "[]")
		e.Instructions = rawJSONOr(ins, "[]")
		if archived.Valid {
			e.ArchivedAt = &archived.Time
		}
		if created.Valid {
			e.CreatedAt = &created.Time
		}
		if merged.Valid {
			e.MergedIntoID = &merged.Int64
		}
		if intoID.Valid {
			e.MergedInto = &ExportExerciseRef{ID: intoID.Int64, Name: intoName.String, OedbID: intoOedb.String, Slug: intoSlug.String}
		}
		all = append(all, e)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	for _, e := range all {
		if err := fn(e); err != nil {
			return err
		}
	}
	return nil
}

// eachTrackingOverride reads the whole table before calling fn: it has no id to page by, holds
// at most one row per exercise, and nothing may be written while a cursor is open.
func (s *ExportStore) eachTrackingOverride(uid int64, fn func(ExportTrackingOverride) error) error {
	rows, err := s.db.Query(`SELECT e.id, e.name, COALESCE(e.oedb_id, ''), COALESCE(e.slug, ''), COALESCE(e.custom_uuid, ''), o.tracking_type
		FROM exercise_tracking_overrides o JOIN exercises e ON e.id = o.exercise_id
		WHERE o.user_id = ? ORDER BY e.id`, uid)
	if err != nil {
		return err
	}
	defer rows.Close()
	var all []ExportTrackingOverride
	for rows.Next() {
		var o ExportTrackingOverride
		r := &o.Exercise
		if err := rows.Scan(&r.ID, &r.Name, &r.OedbID, &r.Slug, &r.CustomUUID, &o.TrackingType); err != nil {
			return err
		}
		all = append(all, o)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	for _, o := range all {
		if err := fn(o); err != nil {
			return err
		}
	}
	return nil
}

func nullIntPtr(n sql.NullInt64) *int {
	if !n.Valid {
		return nil
	}
	v := int(n.Int64)
	return &v
}

func nullInt64Ptr(n sql.NullInt64) *int64 {
	if !n.Valid {
		return nil
	}
	return &n.Int64
}

// eachWorkout calls fn once per workout, oldest first. The order is settled by one read of
// ids; the workouts themselves are then read a page at a time with the cursor closed before
// anything is written, so fn (a network writer) never runs with a connection held.
func (s *ExportStore) eachWorkout(uid int64, fn func(*ExportWorkout) error) error {
	idRows, err := s.db.Query(`SELECT id FROM workouts WHERE user_id = ? ORDER BY started_at, id`, uid)
	if err != nil {
		return err
	}
	var ids []int64
	for idRows.Next() {
		var id int64
		if err := idRows.Scan(&id); err != nil {
			idRows.Close()
			return err
		}
		ids = append(ids, id)
	}
	idRows.Close()
	if err := idRows.Err(); err != nil {
		return err
	}
	for start := 0; start < len(ids); start += exportPage {
		chunk := ids[start:min(start+exportPage, len(ids))]
		loaded, err := s.loadWorkouts(uid, chunk)
		if err != nil {
			return err
		}
		for _, id := range chunk {
			if w := loaded[id]; w != nil {
				if err := fn(w); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

// loadWorkouts reads the given workouts with their exercises and sets in one joined query and
// closes it before returning.
func (s *ExportStore) loadWorkouts(uid int64, ids []int64) (map[int64]*ExportWorkout, error) {
	marks := strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
	args := []any{uid}
	for _, id := range ids {
		args = append(args, id)
	}
	trackCols, trackJoin := ResolvedTrackingTypeSQL(workoutOwnerSQL)
	rows, err := s.db.Query(`SELECT w.id, w.name, w.notes, w.duration, w.started_at, w.tz_offset_minutes, w.created_at,
			w.program_id, w.program_day_id, COALESCE(w.uid, ''), COALESCE(p.uid, ''), COALESCE(pd.uid, ''), w.program_day_dropped, w.covered_day_ids,
			(SELECT json_group_array(COALESCE(cd.uid, '')) FROM json_each(NULLIF(w.covered_day_ids, '')) j JOIN program_days cd ON cd.id = j.value AND cd.program_id = p.id),
			we.id, we.order_index, we.notes, we.rest_seconds, we.superset_group, we.uid,
			e.id, e.name, e.oedb_id, e.slug, e.custom_uuid, `+trackCols+`,
			st.set_number, st.reps, st.weight, st.duration, st.distance, st.rpe, st.is_warmup, st.uid
		FROM workouts w
		LEFT JOIN programs p ON p.id = w.program_id AND p.user_id = w.user_id
		LEFT JOIN program_days pd ON pd.id = w.program_day_id AND pd.program_id = p.id
		LEFT JOIN workout_exercises we ON we.workout_id = w.id
		LEFT JOIN exercises e ON e.id = we.exercise_id`+trackJoin+`
		LEFT JOIN sets st ON st.workout_exercise_id = we.id
		WHERE w.user_id = ? AND w.id IN (`+marks+`)
		ORDER BY w.id, we.order_index, we.id, st.set_number, st.id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[int64]*ExportWorkout, len(ids))
	var cur *ExportWorkout
	var curWE int64
	for rows.Next() {
		var w ExportWorkout
		var covered, coveredUIDs string
		var tz, progID, dayID, weID, weOrder, weRest, weSuper, exID sql.NullInt64
		var weNotes, weUID, setUID, exName, oedb, slug, uuid, tracking sql.NullString
		var overridden sql.NullBool
		var setNum, reps, dur, warm sql.NullInt64
		var weight, dist, rpe sql.NullFloat64
		if err := rows.Scan(&w.ID, &w.Name, &w.Notes, &w.Duration, &w.StartedAt, &tz, &w.CreatedAt, &progID, &dayID,
			&w.UID, &w.ProgramUID, &w.ProgramDayUID, &w.ProgramDayDropped, &covered, &coveredUIDs,
			&weID, &weOrder, &weNotes, &weRest, &weSuper, &weUID, &exID, &exName, &oedb, &slug, &uuid, &tracking, &overridden,
			&setNum, &reps, &weight, &dur, &dist, &rpe, &warm, &setUID); err != nil {
			return nil, err
		}
		if cur == nil || cur.ID != w.ID {
			w.TZOffsetMinutes = nullIntPtr(tz)
			w.ProgramID = nullInt64Ptr(progID)
			w.ProgramDayID = nullInt64Ptr(dayID)
			w.CoveredDayIDs = readCovered(covered)
			if len(w.CoveredDayIDs) > 0 {
				_ = json.Unmarshal([]byte(coveredUIDs), &w.CoveredDayUIDs)
			}
			w.Exercises = []ExportWorkoutExercise{}
			cur, curWE = &w, 0
			out[w.ID] = cur
		}
		if !weID.Valid {
			continue
		}
		if weID.Int64 != curWE {
			cur.Exercises = append(cur.Exercises, ExportWorkoutExercise{
				UID:           weUID.String,
				Exercise:      ExportExerciseRef{ID: exID.Int64, Name: exName.String, OedbID: oedb.String, Slug: slug.String, CustomUUID: uuid.String},
				OrderIndex:    int(weOrder.Int64),
				Notes:         weNotes.String,
				RestSeconds:   int(weRest.Int64),
				SupersetGroup: nullIntPtr(weSuper),
				TrackingType:  tracking.String,
				Sets:          []ExportSet{},
			})
			curWE = weID.Int64
		}
		if setNum.Valid {
			ex := &cur.Exercises[len(cur.Exercises)-1]
			ex.Sets = append(ex.Sets, ExportSet{
				UID:       setUID.String,
				SetNumber: int(setNum.Int64), Reps: int(reps.Int64), Weight: weight.Float64,
				Duration: int(dur.Int64), Distance: dist.Float64, RPE: rpe.Float64, IsWarmup: warm.Int64 != 0,
			})
		}
	}
	return out, rows.Err()
}

func (s *ExportStore) eachProgram(uid int64, fn func(*ExportProgram) error) error {
	rows, err := s.db.Query(`SELECT id, name, notes, created_at, COALESCE(uid, ''), starter FROM programs WHERE user_id = ? ORDER BY id`, uid)
	if err != nil {
		return err
	}
	var programs []*ExportProgram
	for rows.Next() {
		var p ExportProgram
		if err := rows.Scan(&p.ID, &p.Name, &p.Notes, &p.CreatedAt, &p.UID, &p.Starter); err != nil {
			rows.Close()
			return err
		}
		p.Days = []ExportProgramDay{}
		programs = append(programs, &p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, p := range programs {
		if err := s.loadProgram(p); err != nil {
			return err
		}
		if err := fn(p); err != nil {
			return err
		}
	}
	return nil
}

func (s *ExportStore) loadProgram(p *ExportProgram) error {
	drows, err := s.db.Query(`SELECT id, order_index, is_rest_day, name, COALESCE(uid, '') FROM program_days WHERE program_id = ? AND removed_at IS NULL ORDER BY order_index, id`, p.ID)
	if err != nil {
		return err
	}
	dayAt := map[int64]int{}
	for drows.Next() {
		var d ExportProgramDay
		var rest int
		if err := drows.Scan(&d.ID, &d.OrderIndex, &rest, &d.Name, &d.UID); err != nil {
			drows.Close()
			return err
		}
		d.IsRestDay = rest != 0
		d.Exercises = []ExportProgramExercise{}
		dayAt[d.ID] = len(p.Days)
		p.Days = append(p.Days, d)
	}
	drows.Close()
	if err := drows.Err(); err != nil {
		return err
	}

	rows, err := s.db.Query(`SELECT pe.id, pe.program_day_id, pe.order_index, pe.notes, pe.rest_seconds, pe.superset_group,
			e.id, e.name, e.oedb_id, e.slug, e.custom_uuid,
			ps.set_number, ps.target_reps, ps.target_weight, ps.suggested_weight, ps.suggested_reps, ps.suggested_is_pr,
			ps.target_duration, ps.target_distance, COALESCE(pe.uid, ''), COALESCE(ps.uid, ''), COALESCE(ps.weight_cleared, 0)
		FROM program_exercises pe
		JOIN exercises e ON e.id = pe.exercise_id
		LEFT JOIN program_sets ps ON ps.program_exercise_id = pe.id
		WHERE pe.program_id = ? AND `+liveProgramExercise+`
		ORDER BY pe.program_day_id, pe.order_index, pe.id, ps.set_number, ps.id`, p.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	var curID int64
	var list *[]ExportProgramExercise
	for rows.Next() {
		var peID, order, rest int64
		var dayID, superset, setNum, reps, sugReps, sugPR sql.NullInt64
		var notes, oedb, slug, uuid sql.NullString
		var ref ExportExerciseRef
		var weight, sugWeight, targetDist sql.NullFloat64
		var peUID, psUID string
		var cleared bool
		var targetDur sql.NullInt64
		if err := rows.Scan(&peID, &dayID, &order, &notes, &rest, &superset,
			&ref.ID, &ref.Name, &oedb, &slug, &uuid,
			&setNum, &reps, &weight, &sugWeight, &sugReps, &sugPR, &targetDur, &targetDist, &peUID, &psUID, &cleared); err != nil {
			return err
		}
		ref.OedbID, ref.Slug, ref.CustomUUID = oedb.String, slug.String, uuid.String
		if peID != curID {
			curID = peID
			list = &p.Exercises
			if dayID.Valid {
				if i, ok := dayAt[dayID.Int64]; ok {
					list = &p.Days[i].Exercises
				}
			}
			*list = append(*list, ExportProgramExercise{
				UID:      peUID,
				Exercise: ref, OrderIndex: int(order), Notes: notes.String, RestSeconds: int(rest),
				SupersetGroup: nullIntPtr(superset), Sets: []ExportProgramSet{},
			})
		}
		if setNum.Valid {
			ex := &(*list)[len(*list)-1]
			set := ExportProgramSet{UID: psUID, SetNumber: int(setNum.Int64), TargetReps: int(reps.Int64), TargetWeight: weight.Float64, SuggestedIsPR: sugPR.Int64 != 0,
				TargetDuration: int(targetDur.Int64), TargetDistance: targetDist.Float64, WeightCleared: cleared}
			if sugWeight.Valid {
				v := sugWeight.Float64
				set.SuggestedWeight = &v
			}
			set.SuggestedReps = nullIntPtr(sugReps)
			ex.Sets = append(ex.Sets, set)
		}
	}
	return rows.Err()
}

// CSVHeader is the column list of the workouts CSV, the importer's set_rows layout. The weight
// column carries its unit in the name.
func CSVHeader(weightUnit string) []string {
	return []string{"Date", "Workout Name", "Duration", "Exercise Name", "Set Order", "Weight (" + csvWeightUnit(weightUnit) + ")",
		"Reps", "Distance (meters)", "Seconds", "Notes", "Workout Notes", "RPE", "Superset", "Tracking Type", "Duration (s)", "UTC Offset"}
}

// CSVTextCell guards a free-text cell against spreadsheet formula injection: a cell opening
// with = + - @ tab or CR is run as a formula by Excel and Sheets, so it is written with a
// leading apostrophe. A text that already opens with apostrophes before one of those
// characters gets one more, so that stripping exactly one on the way back is always exact.
func CSVTextCell(s string) string {
	if importer.NeedsFormulaGuard(s) {
		return "'" + s
	}
	return s
}

// utcOffsetText writes minutes east of UTC as "-05:00".
func utcOffsetText(minutes int) string {
	sign := "+"
	if minutes < 0 {
		sign, minutes = "-", -minutes
	}
	return fmt.Sprintf("%s%02d:%02d", sign, minutes/60, minutes%60)
}

func csvWeightUnit(u string) string {
	if u == "kg" {
		return "kg"
	}
	return "lb"
}

// FormatCSVDuration writes seconds as "1h 5m", or "45m" under an hour, rounded
// to the nearest minute.
func FormatCSVDuration(seconds int) string {
	m := (seconds + 30) / 60
	if m < 0 {
		m = 0
	}
	if m >= 60 {
		return fmt.Sprintf("%dh %dm", m/60, m%60)
	}
	return fmt.Sprintf("%dm", m)
}

func csvNumber(v float64, places int) string {
	p := math.Pow10(places)
	return strconv.FormatFloat(math.Round(v*p)/p, 'f', -1, 64)
}

// WriteWorkoutsCSV writes one row per set (one empty row for an exercise or workout with none), workouts oldest first. Date is the wall clock where
// the workout happened (its own tz_offset_minutes), never the reader's zone; a workout older
// than that column falls back to the account's zone, then UTC.
func (s *ExportStore) WriteWorkoutsCSV(w io.Writer, uid int64) error {
	settings, err := s.settings(uid)
	if err != nil {
		return fmt.Errorf("export settings: %w", err)
	}
	fallback := time.UTC
	if loc, err := time.LoadLocation(settings.Timezone); err == nil {
		fallback = loc
	}
	cw := csv.NewWriter(w)
	if err := cw.Write(CSVHeader(settings.WeightUnit)); err != nil {
		return err
	}
	kg := settings.WeightUnit == "kg"
	err = s.eachWorkout(uid, func(wo *ExportWorkout) error {
		local := wo.StartedAt.In(fallback)
		if wo.TZOffsetMinutes != nil {
			local = wo.StartedAt.UTC().Add(time.Duration(*wo.TZOffsetMinutes) * time.Minute)
		}
		date := local.Format("2006-01-02 15:04:05")
		offset := ""
		if wo.TZOffsetMinutes != nil {
			offset = utcOffsetText(*wo.TZOffsetMinutes)
		}
		duration := FormatCSVDuration(wo.Duration)
		exactDuration := strconv.Itoa(wo.Duration)
		title, wnotes := CSVTextCell(wo.Name), CSVTextCell(wo.Notes)
		// A workout with no exercises, or an exercise with no sets, still gets a row (the
		// fields it has no value for left empty) so it survives a round trip.
		if len(wo.Exercises) == 0 {
			return cw.Write([]string{date, title, duration, "", "", "", "", "", "", "", wnotes, "", "", "", exactDuration, offset})
		}
		for _, ex := range wo.Exercises {
			group := ""
			if ex.SupersetGroup != nil {
				group = strconv.Itoa(*ex.SupersetGroup)
			}
			name, notes := CSVTextCell(ex.Exercise.Name), CSVTextCell(ex.Notes)
			if len(ex.Sets) == 0 {
				if err := cw.Write([]string{date, title, duration, name, "", "", "", "", "", notes, wnotes, "", group, ex.TrackingType, exactDuration, offset}); err != nil {
					return err
				}
			}
			working := 0
			for _, st := range ex.Sets {
				order := "W"
				if !st.IsWarmup {
					working++
					order = strconv.Itoa(working)
				}
				weight := st.Weight
				if kg {
					weight = st.Weight / models.LbsPerKg
				}
				rpe := ""
				if st.RPE > 0 {
					rpe = csvNumber(st.RPE, 1)
				}
				if err := cw.Write([]string{
					date, title, duration, name, order,
					csvNumber(weight, 2), strconv.Itoa(st.Reps), csvNumber(st.Distance, 2), strconv.Itoa(st.Duration),
					notes, wnotes, rpe, group, ex.TrackingType, exactDuration, offset,
				}); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	cw.Flush()
	return cw.Error()
}
