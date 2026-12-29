package stores

import (
	"database/sql"
	"errors"
	"slices"

	"github.com/Cawlumm/lyftr-backend/models"
)

// Partial edits of a finished workout. Nothing about a workout is stored twice (totals, bests and
// "last time" are read from the sets), so changing a row is all there is to do. Two changes to the
// same field leave the later one; changes to different sets or fields keep both.

var (
	// ErrWorkoutRowNotFound: the exercise or set named is not in this workout.
	ErrWorkoutRowNotFound = errors.New("workout row not found")
	ErrTooManyWorkoutSets = errors.New("too many workout sets")
)

func ownedWorkout(tx *sql.Tx, uid, wid int64) error {
	var id int64
	return tx.QueryRow(`SELECT id FROM workouts WHERE id = ? AND user_id = ?`, wid, uid).Scan(&id)
}

// UpdateInfo changes a workout's name, note, length or moment and answers without its exercises.
// offset goes with req.StartedAt. sql.ErrNoRows if the workout is not the user's.
func (s *WorkoutStore) UpdateInfo(uid, wid int64, req models.UpdateWorkoutInfoRequest, offset *int) (models.Workout, error) {
	var w models.Workout
	err := inTxDo(s.db, func(tx *sql.Tx) error {
		if err := ownedWorkout(tx, uid, wid); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE workouts SET name = COALESCE(?, name), notes = COALESCE(?, notes), duration = COALESCE(?, duration),
			started_at = COALESCE(?, started_at), tz_offset_minutes = COALESCE(?, tz_offset_minutes) WHERE id = ?`,
			req.Name, req.Notes, req.Duration, req.StartedAt, offset, wid); err != nil {
			return err
		}
		return scanWorkout(tx.QueryRow(`SELECT `+workoutCols+` FROM workouts WHERE id = ?`, wid), &w)
	})
	return w, err
}

// setBlock is the workout exercise a set belongs to, within this workout.
func setBlock(tx *sql.Tx, wid, set int64) (block int64, err error) {
	err = tx.QueryRow(`SELECT we.id FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
		WHERE s.id = ? AND we.workout_id = ?`, set, wid).Scan(&block)
	return block, err
}

func (s *WorkoutStore) editSets(uid, wid int64, fn func(*sql.Tx) (int64, error)) (models.WorkoutSets, error) {
	out := models.WorkoutSets{WorkoutID: wid, Sets: []models.Set{}}
	block, err := inTx(s.db, func(tx *sql.Tx) (int64, error) {
		if err := ownedWorkout(tx, uid, wid); err != nil {
			return 0, err
		}
		block, err := fn(tx)
		if err != nil {
			return 0, err
		}
		return block, refreshWorkoutFirstWeightsTx(tx, wid)
	})
	if err != nil || block == 0 {
		return out, err
	}
	out.WorkoutExerciseID = block
	sets, err := s.loadSets(block)
	if sets != nil {
		out.Sets = sets
	}
	return out, err
}

func (s *WorkoutStore) UpdateSet(uid, wid, set int64, req models.UpdateWorkoutSetRequest) (models.WorkoutSets, error) {
	return s.editSets(uid, wid, func(tx *sql.Tx) (int64, error) {
		block, err := setBlock(tx, wid, set)
		if err == sql.ErrNoRows {
			return 0, ErrWorkoutRowNotFound
		}
		if err != nil {
			return 0, err
		}
		_, err = tx.Exec(`UPDATE sets SET reps = COALESCE(?, reps), weight = COALESCE(?, weight), duration = COALESCE(?, duration),
			distance = COALESCE(?, distance), rpe = COALESCE(?, rpe), is_warmup = COALESCE(?, is_warmup) WHERE id = ?`,
			req.Reps, req.Weight, req.Duration, req.Distance, req.RPE, req.IsWarmup, set)
		return block, err
	})
}

// blockSetIDs is an exercise's sets in order.
func blockSetIDs(tx *sql.Tx, block int64) ([]int64, error) {
	rows, err := tx.Query(`SELECT id FROM sets WHERE workout_exercise_id = ? ORDER BY set_number, id`, block)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func numberSets(tx *sql.Tx, ids []int64) error {
	for i, id := range ids {
		if _, err := tx.Exec(`UPDATE sets SET set_number = ? WHERE id = ?`, i+1, id); err != nil {
			return err
		}
	}
	return nil
}

// AddSet adds one set to an exercise of the workout. A client_id already used adds nothing.
func (s *WorkoutStore) AddSet(uid, wid, block int64, req models.AddWorkoutSetRequest) (models.WorkoutSets, error) {
	return s.editSets(uid, wid, func(tx *sql.Tx) (int64, error) {
		var id int64
		err := tx.QueryRow(`SELECT id FROM workout_exercises WHERE id = ? AND workout_id = ?`, block, wid).Scan(&id)
		if err == sql.ErrNoRows {
			return 0, ErrWorkoutRowNotFound
		}
		if err != nil {
			return 0, err
		}
		if req.ClientID != "" {
			var n int
			if err := tx.QueryRow(`SELECT COUNT(*) FROM sets WHERE workout_exercise_id = ? AND client_id = ?`, block, req.ClientID).Scan(&n); err != nil {
				return 0, err
			}
			gone, err := logIDDeleted(tx, uid, req.ClientID)
			if err != nil || n > 0 || gone {
				return block, err
			}
		}
		have, err := blockSetIDs(tx, block)
		if err != nil {
			return 0, err
		}
		var total int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id WHERE we.workout_id = ?`, wid).Scan(&total); err != nil {
			return 0, err
		}
		if total >= models.MaxWorkoutSets {
			return 0, ErrTooManyWorkoutSets
		}
		res, err := tx.Exec(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight, duration, distance, rpe, is_warmup, client_id)
			VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?)`,
			block, req.Reps, req.Weight, req.Duration, req.Distance, req.RPE, req.IsWarmup, nullableClientID(req.ClientID))
		if err != nil {
			return 0, err
		}
		added, err := res.LastInsertId()
		if err != nil {
			return 0, err
		}
		at := len(have)
		if req.SetNumber > 0 && req.SetNumber <= at {
			at = req.SetNumber - 1
		}
		return block, numberSets(tx, slices.Insert(have, at, added))
	})
}

// RemoveSet removes one set. One already gone is not an error: the answer then names no exercise.
// The exercise stays when its last set goes, so that the removal can be undone.
func (s *WorkoutStore) RemoveSet(uid, wid, set int64) (models.WorkoutSets, error) {
	return s.editSets(uid, wid, func(tx *sql.Tx) (int64, error) {
		block, err := setBlock(tx, wid, set)
		if err == sql.ErrNoRows {
			return 0, nil
		}
		if err != nil {
			return 0, err
		}
		if _, err := tx.Exec(`INSERT OR IGNORE INTO deleted_log_client_ids (user_id, client_id)
			SELECT ?, client_id FROM sets WHERE id = ? AND client_id IS NOT NULL`, uid, set); err != nil {
			return 0, err
		}
		if _, err := tx.Exec(`DELETE FROM sets WHERE id = ?`, set); err != nil {
			return 0, err
		}
		ids, err := blockSetIDs(tx, block)
		if err != nil {
			return 0, err
		}
		return block, numberSets(tx, ids)
	})
}
