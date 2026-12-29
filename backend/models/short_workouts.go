package models

import "time"

// ShortWorkouts is the list of workouts with only what training is counted from (GET
// /workouts?short=N). Each exercise's facts are sent once, beside the workouts and not in each.
type ShortWorkouts struct {
	Workouts  []ShortWorkout  `json:"workouts"`
	Exercises []ShortExercise `json:"exercises"`
}

// ShortWorkout keeps the instant and its own offset: the reader works out the day as for a whole one.
type ShortWorkout struct {
	ID              int64                  `json:"id"`
	Name            string                 `json:"name"`
	StartedAt       time.Time              `json:"started_at"`
	TZOffsetMinutes *int                   `json:"tz_offset_minutes,omitempty"`
	Exercises       []ShortWorkoutExercise `json:"exercises,omitempty"`
}

type ShortWorkoutExercise struct {
	ExerciseID int64      `json:"exercise_id"`
	Sets       []ShortSet `json:"sets,omitempty"`
}

type ShortSet struct {
	Reps     int     `json:"reps,omitempty"`
	Weight   float64 `json:"weight,omitempty"` // lbs
	IsWarmup bool    `json:"is_warmup,omitempty"`
}

type ShortExercise struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	CatalogName  string `json:"catalog_name,omitempty"`
	MuscleGroup  string `json:"muscle_group"`
	Equipment    string `json:"equipment"`
	IsCustom     bool   `json:"is_custom"`
	TrackingType string `json:"tracking_type"`
}

// Shorten leaves out of whole workouts what the short form does not say.
func Shorten(workouts []Workout) ShortWorkouts {
	out := ShortWorkouts{Workouts: make([]ShortWorkout, 0, len(workouts)), Exercises: []ShortExercise{}}
	told := map[int64]bool{}
	for _, w := range workouts {
		short := ShortWorkout{ID: w.ID, Name: w.Name, StartedAt: w.StartedAt, TZOffsetMinutes: w.TZOffsetMinutes}
		for _, we := range w.Exercises {
			if e := we.Exercise; !told[we.ExerciseID] {
				told[we.ExerciseID] = true
				out.Exercises = append(out.Exercises, ShortExercise{
					ID: we.ExerciseID, Name: e.Name, CatalogName: e.CatalogName, MuscleGroup: e.MuscleGroup,
					Equipment: e.Equipment, IsCustom: e.IsCustom, TrackingType: e.TrackingType,
				})
			}
			row := ShortWorkoutExercise{ExerciseID: we.ExerciseID}
			for _, s := range we.Sets {
				row.Sets = append(row.Sets, ShortSet{Reps: s.Reps, Weight: s.Weight, IsWarmup: s.IsWarmup})
			}
			short.Exercises = append(short.Exercises, row)
		}
		out.Workouts = append(out.Workouts, short)
	}
	return out
}
