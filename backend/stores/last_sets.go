package stores

import (
	"database/sql"
	"encoding/json"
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

// LastSets answers for the given exercises, or for every exercise the user has logged when ids
// is nil. An exercise never logged is absent from the answer.
func (s *WorkoutStore) LastSets(uid int64, ids []int64) ([]LastTime, error) {
	filter, args := "", []any{uid}
	if ids != nil {
		raw, err := json.Marshal(ids)
		if err != nil {
			return nil, err
		}
		filter = ` AND we.exercise_id IN (SELECT value FROM json_each(?))`
		args = append(args, string(raw))
	}
	rows, err := s.db.Query(`
		SELECT exercise_id, workout_id, started_at, tz_offset_minutes, reps, weight, duration, distance
		FROM (
			SELECT we.exercise_id, w.id AS workout_id, w.started_at, w.tz_offset_minutes,
				s.reps, s.weight, s.duration, s.distance,
				we.order_index, we.id AS block_id, s.set_number, s.id AS set_id,
				DENSE_RANK() OVER (PARTITION BY we.exercise_id ORDER BY w.started_at DESC, w.id DESC) AS nth
			FROM workouts w
			JOIN workout_exercises we ON we.workout_id = w.id
			JOIN sets s ON s.workout_exercise_id = we.id
			WHERE w.user_id = ? AND s.is_warmup = 0 AND (s.reps > 0 OR s.duration > 0 OR s.distance > 0)`+filter+`
		)
		WHERE nth = 1
		ORDER BY exercise_id, order_index, block_id, set_number, set_id`, args...)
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
