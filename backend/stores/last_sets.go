package stores

import (
	"database/sql"
	"time"
)

// "Last time": for each exercise, the working sets of the user's most recent workout that has
// one, in any program or none. Warm-ups are left out, so a workout with nothing but warm-ups of
// an exercise is not its last time.

type LastSet struct {
	Reps     int     `json:"reps"`
	Weight   float64 `json:"weight"`
	Duration int     `json:"duration"`
	Distance float64 `json:"distance"`
}

type LastTime struct {
	ExerciseID      int64     `json:"exercise_id"`
	WorkoutID       int64     `json:"workout_id"`
	StartedAt       time.Time `json:"started_at"`
	TZOffsetMinutes *int      `json:"tz_offset_minutes,omitempty"`
	// In the order done; two blocks of the exercise in one workout follow each other.
	Sets []LastSet `json:"sets"`
}

// workingSet is a set, aliased s, that says something about last time.
const workingSet = `s.is_warmup = 0 AND (s.reps > 0 OR s.duration > 0 OR s.distance > 0)`

// LastSets answers for every exercise the user has logged. One never logged is absent.
// The workout is picked first and only its sets are read: ranking every set ever logged cost
// three times as much on a history of 1,000 workouts.
func (s *WorkoutStore) LastSets(uid int64) ([]LastTime, error) {
	rows, err := s.db.Query(`
		WITH done AS (
			SELECT we.exercise_id, w.id AS workout_id, w.started_at, w.tz_offset_minutes,
				ROW_NUMBER() OVER (PARTITION BY we.exercise_id ORDER BY w.started_at DESC, w.id DESC) AS nth
			FROM workouts w
			JOIN workout_exercises we ON we.workout_id = w.id
			WHERE w.user_id = ? AND EXISTS (SELECT 1 FROM sets s WHERE s.workout_exercise_id = we.id AND `+workingSet+`)
		)
		SELECT d.exercise_id, d.workout_id, d.started_at, d.tz_offset_minutes, s.reps, s.weight, s.duration, s.distance
		FROM done d
		JOIN workout_exercises we ON we.workout_id = d.workout_id AND we.exercise_id = d.exercise_id
		JOIN sets s ON s.workout_exercise_id = we.id
		WHERE d.nth = 1 AND `+workingSet+`
		ORDER BY d.exercise_id, we.order_index, we.id, s.set_number, s.id`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []LastTime{}
	for rows.Next() {
		var last LastTime
		var set LastSet
		var offset sql.NullInt64
		if err := rows.Scan(&last.ExerciseID, &last.WorkoutID, &last.StartedAt, &offset,
			&set.Reps, &set.Weight, &set.Duration, &set.Distance); err != nil {
			return nil, err
		}
		if n := len(out); n == 0 || out[n-1].ExerciseID != last.ExerciseID {
			if offset.Valid {
				v := int(offset.Int64)
				last.TZOffsetMinutes = &v
			}
			out = append(out, last)
		}
		out[len(out)-1].Sets = append(out[len(out)-1].Sets, set)
	}
	return out, rows.Err()
}
