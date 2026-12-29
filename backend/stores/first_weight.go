package stores

import (
	"database/sql"
	"math"
)

// A set the plan gives no weight takes the first one lifted on it, and the workout that wrote it owns
// it: correcting that workout corrects the set, deleting it hands the set to the next workout that
// lifted it, and empties it only when there is none. Ownership ends when somebody types another
// weight, takes it away (weight_cleared: then nothing fills it again) or accepts a suggestion. The
// phone keeps the same rule (packages/shared/src/phone/offers.ts).

// liftedAt says where in a workout the set lies that was logged for a program's set. By place, as an
// edit of the workout replaces its rows.
type liftedAt struct {
	Workout, Exercise int64
	// Nth is which time the exercise comes in the workout, Pos which of its sets; both from 0.
	Nth, Pos int
}

func sameWeight(a, b float64) bool { return math.Abs(a-b) < 0.01 }

// ownFirstWeightTx notes that a workout lifted a set whose weight is still for workouts to say.
func ownFirstWeightTx(tx *sql.Tx, programSet int64, at liftedAt) error {
	if _, err := tx.Exec(`INSERT OR IGNORE INTO first_weight_links (program_set_id, workout_id, exercise_id, nth, pos) VALUES (?, ?, ?, ?, ?)`,
		programSet, at.Workout, at.Exercise, at.Nth, at.Pos); err != nil {
		return err
	}
	return refreshFirstWeightTx(tx, programSet)
}

// forgetFirstWeightTx leaves a set's weight to the person from here on.
func forgetFirstWeightTx(tx *sql.Tx, programSet int64) error {
	if _, err := tx.Exec(`DELETE FROM first_weight_links WHERE program_set_id = ?`, programSet); err != nil {
		return err
	}
	_, err := tx.Exec(`UPDATE program_sets SET first_weight = NULL, first_reps = NULL WHERE id = ?`, programSet)
	return err
}

// refreshFirstWeightTx writes into a set what its workouts say now.
func refreshFirstWeightTx(tx *sql.Tx, programSet int64) error {
	var weight float64
	var reps int
	var first sql.NullFloat64
	var firstReps sql.NullInt64
	var cleared bool
	err := tx.QueryRow(`SELECT target_weight, target_reps, first_weight, first_reps, weight_cleared FROM program_sets WHERE id = ?`, programSet).
		Scan(&weight, &reps, &first, &firstReps, &cleared)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	owned := first.Valid && sameWeight(first.Float64, weight)
	if cleared || (weight > 0 && !owned) {
		return forgetFirstWeightTx(tx, programSet)
	}
	lifted, liftedReps, err := firstLiftedTx(tx, programSet)
	if err != nil {
		return err
	}
	if sameWeight(lifted, weight) && !owned {
		return nil
	}
	// Reps the plan already asks for stay.
	ownReps := reps <= 0 || (firstReps.Valid && int(firstReps.Int64) == reps)
	var keptReps any
	if ownReps {
		reps, keptReps = liftedReps, liftedReps
	}
	if _, err := tx.Exec(`UPDATE program_sets SET target_weight = ?1, first_weight = ?1, target_reps = ?2, first_reps = ?3 WHERE id = ?4`,
		lifted, reps, keptReps, programSet); err != nil {
		return err
	}
	// A suggestion the new target has reached is none.
	_, err = tx.Exec(`UPDATE program_sets SET suggested_weight = NULL, suggested_reps = NULL, suggested_is_pr = 0
		WHERE id = ? AND ? > 0 AND (? <= 0 OR suggested_weight <= ?)`, programSet, lifted, weight, lifted)
	return err
}

// firstLiftedTx is the weight and reps of the earliest workout that still has one for the set; zeros
// when none has.
func firstLiftedTx(tx *sql.Tx, programSet int64) (float64, int, error) {
	rows, err := tx.Query(`SELECT workout_id, exercise_id, nth, pos FROM first_weight_links WHERE program_set_id = ? ORDER BY workout_id`, programSet)
	if err != nil {
		return 0, 0, err
	}
	var links []liftedAt
	for rows.Next() {
		var at liftedAt
		if err := rows.Scan(&at.Workout, &at.Exercise, &at.Nth, &at.Pos); err != nil {
			rows.Close()
			return 0, 0, err
		}
		links = append(links, at)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, 0, err
	}
	for _, at := range links {
		var weight float64
		var reps int
		var warmup bool
		err := tx.QueryRow(`SELECT weight, reps, is_warmup FROM sets WHERE workout_exercise_id = (
				SELECT id FROM workout_exercises WHERE workout_id = ? AND exercise_id = ? ORDER BY order_index, id LIMIT 1 OFFSET ?)
			ORDER BY set_number, id LIMIT 1 OFFSET ?`, at.Workout, at.Exercise, at.Nth, at.Pos).Scan(&weight, &reps, &warmup)
		if err != nil && err != sql.ErrNoRows {
			return 0, 0, err
		}
		if weight > 0 && !warmup {
			return weight, reps, nil
		}
	}
	return 0, 0, nil
}

// ownedSetsTx is the program sets a workout has a say in.
func ownedSetsTx(tx *sql.Tx, workout int64) ([]int64, error) {
	rows, err := tx.Query(`SELECT program_set_id FROM first_weight_links WHERE workout_id = ?`, workout)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func refreshFirstWeightsTx(tx *sql.Tx, programSets []int64) error {
	for _, id := range programSets {
		if err := refreshFirstWeightTx(tx, id); err != nil {
			return err
		}
	}
	return nil
}

// refreshWorkoutFirstWeightsTx follows a change to a workout's sets.
func refreshWorkoutFirstWeightsTx(tx *sql.Tx, workout int64) error {
	ids, err := ownedSetsTx(tx, workout)
	if err != nil {
		return err
	}
	return refreshFirstWeightsTx(tx, ids)
}
