package stores

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/importer"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/utils"
)

// ImportCandidates lists what an import may point at: the catalog rows the app lists plus the
// caller's own non-archived customs. A custom merged into another is archived, so it is not
// here; ResolveImportTargets sends a stale id to where its history went.
func (s *ExerciseStore) ImportCandidates(userID int64) ([]importer.Candidate, error) {
	rows, err := s.db.Query(`SELECT id, name, COALESCE(slug, ''), equipment, owner_user_id IS NOT NULL
		FROM exercises
		WHERE (owner_user_id IS NULL AND upstream_missing_at IS NULL)
		   OR (owner_user_id = ? AND archived_at IS NULL)
		ORDER BY id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []importer.Candidate
	for rows.Next() {
		var c importer.Candidate
		if err := rows.Scan(&c.ID, &c.Name, &c.Slug, &c.Equipment, &c.Custom); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// ResolveImportTargets checks that every id is an exercise the caller may log, and returns
// the id each one now lives under (a merged custom's target). ErrExerciseNotVisible covers
// an id that does not exist and another user's custom alike.
func (s *ExerciseStore) ResolveImportTargets(userID int64, ids []int64) (map[int64]int64, error) {
	for _, id := range ids {
		var owner sql.NullInt64
		err := s.db.QueryRow(`SELECT owner_user_id FROM exercises WHERE id = ?`, id).Scan(&owner)
		if errors.Is(err, sql.ErrNoRows) || err == nil && owner.Valid && owner.Int64 != userID {
			return nil, ErrExerciseNotVisible
		}
		if err != nil {
			return nil, err
		}
	}
	merged, err := s.MergedTargets(userID, ids)
	if err != nil {
		return nil, err
	}
	out := make(map[int64]int64, len(ids))
	for _, id := range ids {
		if to, ok := merged[id]; ok {
			out[id] = to
			continue
		}
		out[id] = id
	}
	return out, nil
}

// CustomByName finds the caller's active custom exercise called name, under the same Unicode
// case folding a create uses to refuse a clash.
func (s *ExerciseStore) CustomByName(userID int64, name string) (int64, bool, error) {
	rows, err := s.db.Query(`SELECT id, name FROM exercises WHERE owner_user_id = ? AND archived_at IS NULL`, userID)
	if err != nil {
		return 0, false, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var other string
		if err := rows.Scan(&id, &other); err != nil {
			return 0, false, err
		}
		if strings.EqualFold(other, name) {
			return id, true, nil
		}
	}
	return 0, false, rows.Err()
}

// heldWorkoutsSQL lists what the user already has, as the two forms a workout is held under:
// the stored start to the second (stored times carry fractions, a CSV's do not), and the
// workout's own local wall clock by its stored offset. The second is what a Lyftr export writes
// (see ExportStore.WriteWorkoutsCSV), and it holds when the account's zone is not the one the
// workout happened in.
const heldWorkoutsSQL = `SELECT name,
	replace(substr(started_at, 1, 19), 'T', ' '),
	datetime(replace(substr(started_at, 1, 19), 'T', ' '), CAST(COALESCE(tz_offset_minutes, 0) AS TEXT) || ' minutes'),
	import_key
FROM workouts WHERE user_id = ?`

// HeldWorkouts is what a user already holds, loaded once so a file of thousands of workouts is
// checked in memory instead of by a query each.
type HeldWorkouts struct {
	keys  map[string]bool
	moves map[string]bool
}

func heldMove(name, at string) string { return name + "\x00" + at }

// Holds reports whether an import of req would be skipped as already there: the same import
// key, or one of that name that started in the same second or whose wall clock reads as wall.
func (h *HeldWorkouts) Holds(req models.CreateWorkoutRequest, key string, wall time.Time) bool {
	return h.keys[key] ||
		h.moves[heldMove(req.Name, req.StartedAt.UTC().Format("2006-01-02 15:04:05"))] ||
		h.moves[heldMove(req.Name, wall.Format("2006-01-02 15:04:05"))]
}

// HasKey reports whether a workout with this import key is held.
func (h *HeldWorkouts) HasKey(key string) bool { return h.keys[key] }

// MarkKey records a key as seen without storing anything, so a repeat of a skipped workout in
// the same file counts as a duplicate.
func (h *HeldWorkouts) MarkKey(key string) { h.keys[key] = true }

func (h *HeldWorkouts) add(req models.CreateWorkoutRequest, key string, wall time.Time) {
	h.keys[key] = true
	h.moves[heldMove(req.Name, req.StartedAt.UTC().Format("2006-01-02 15:04:05"))] = true
	h.moves[heldMove(req.Name, wall.Format("2006-01-02 15:04:05"))] = true
}

// HeldWorkouts loads the user's held workouts in one query.
func (s *WorkoutStore) HeldWorkouts(uid int64) (*HeldWorkouts, error) {
	rows, err := s.db.Query(heldWorkoutsSQL, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	h := &HeldWorkouts{keys: map[string]bool{}, moves: map[string]bool{}}
	for rows.Next() {
		var name string
		var utc, local, key sql.NullString
		if err := rows.Scan(&name, &utc, &local, &key); err != nil {
			return nil, err
		}
		if utc.Valid {
			h.moves[heldMove(name, utc.String)] = true
		}
		if local.Valid {
			h.moves[heldMove(name, local.String)] = true
		}
		if key.Valid {
			h.keys[key.String] = true
		}
	}
	return h, rows.Err()
}

// isImportKeyClash is the unique (user_id, import_key) index refusing a second copy: a
// concurrent import of the same file got there first. Any other failure is not one.
func isImportKeyClash(err error) bool {
	return utils.IsUniqueViolation(err) && strings.Contains(err.Error(), "workouts.import_key")
}

// ImportWorkout stores one imported workout in its own transaction: no progression, no PR
// snapshot, nothing staged. created is false when held already has it (HeldWorkouts), and a
// created workout is added to held; wall is the date and time as the file wrote it.
func (s *WorkoutStore) ImportWorkout(uid int64, req models.CreateWorkoutRequest, key string, wall time.Time, held *HeldWorkouts) (created bool, err error) {
	if held.Holds(req, key, wall) {
		return false, nil
	}
	err = inTxDo(s.db, func(tx *sql.Tx) error {
		id, err := createWorkoutTx(tx, uid, req)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE workouts SET import_key = ? WHERE id = ?`, key, id); err != nil {
			return err
		}
		created = true
		return nil
	})
	if created {
		held.add(req, key, wall)
	} else if isImportKeyClash(err) {
		held.add(req, key, wall)
		return false, nil
	}
	return created, err
}

// CheckCustomTaxonomy is the check a create applies to its slugs, run ahead of time so an
// import can refuse a bad choice before it has made any exercise.
func CheckCustomTaxonomy(req models.CreateExerciseRequest) error {
	return checkTaxonomy(NormalizeCustom(req))
}
