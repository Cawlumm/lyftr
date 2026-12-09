package stores

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/importer"
	"github.com/Cawlumm/lyftr-backend/models"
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

// ImportedKeys returns the subset of keys the user already holds a workout for.
func (s *WorkoutStore) ImportedKeys(uid int64) (map[string]bool, error) {
	rows, err := s.db.Query(`SELECT import_key FROM workouts WHERE user_id = ? AND import_key IS NOT NULL`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			return nil, err
		}
		out[k] = true
	}
	return out, rows.Err()
}

// heldWorkoutSQL finds a workout the user already has: the same import key, or one of that name
// that started in the same second (stored times carry fractions, a CSV's do not) or whose own
// local wall clock, by its stored offset, reads as the CSV's. The second form is what a Lyftr
// export writes (see ExportStore.WriteWorkoutsCSV), and it holds when the account's zone is
// not the one the workout happened in.
const heldWorkoutSQL = `SELECT COUNT(*) FROM workouts WHERE user_id = ? AND (import_key = ? OR (name = ? AND (
	replace(substr(started_at, 1, 19), 'T', ' ') = ?
	OR datetime(replace(substr(started_at, 1, 19), 'T', ' '), CAST(COALESCE(tz_offset_minutes, 0) AS TEXT) || ' minutes') = ?)))`

type queryRower interface {
	QueryRow(query string, args ...any) *sql.Row
}

func holdsWorkout(q queryRower, uid int64, req models.CreateWorkoutRequest, key string, wall time.Time) (bool, error) {
	var n int
	err := q.QueryRow(heldWorkoutSQL, uid, key, req.Name,
		req.StartedAt.UTC().Format("2006-01-02 15:04:05"), wall.Format("2006-01-02 15:04:05")).Scan(&n)
	return n > 0, err
}

// HoldsWorkout reports whether an import of req would be skipped as already there.
func (s *WorkoutStore) HoldsWorkout(uid int64, req models.CreateWorkoutRequest, key string, wall time.Time) (bool, error) {
	return holdsWorkout(s.db, uid, req, key, wall)
}

// ImportWorkout stores one imported workout in its own transaction: no progression, no PR
// snapshot, nothing staged. created is false when the user already holds it (heldWorkoutSQL);
// wall is the date and time as the file wrote it.
func (s *WorkoutStore) ImportWorkout(uid int64, req models.CreateWorkoutRequest, key string, wall time.Time) (created bool, err error) {
	err = inTxDo(s.db, func(tx *sql.Tx) error {
		held, err := holdsWorkout(tx, uid, req, key, wall)
		if err != nil {
			return err
		}
		if held {
			return nil
		}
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
	return created, err
}

// CheckCustomTaxonomy is the check a create applies to its slugs, run ahead of time so an
// import can refuse a bad choice before it has made any exercise.
func CheckCustomTaxonomy(req models.CreateExerciseRequest) error {
	return checkTaxonomy(NormalizeCustom(req))
}
