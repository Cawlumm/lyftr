package models

import "time"

// The requests that change one part of a finished workout.

// UpdateWorkoutInfoRequest changes the fields it carries. StartedAt moves the workout to another
// moment, with the offset in force there.
type UpdateWorkoutInfoRequest struct {
	Name            *string    `json:"name"`
	Notes           *string    `json:"notes"`
	Duration        *int       `json:"duration" validate:"omitempty,gte=0,lte=604800"` // seconds
	StartedAt       *time.Time `json:"started_at"`
	TZOffsetMinutes *int       `json:"tz_offset_minutes" validate:"omitempty,gte=-1080,lte=1080"`
}

type UpdateWorkoutSetRequest struct {
	Reps     *int     `json:"reps" validate:"omitempty,gte=0,lte=10000"`
	Weight   *float64 `json:"weight" validate:"omitempty,gte=0,lte=1000000"`
	Duration *int     `json:"duration" validate:"omitempty,gte=0,lte=86400"`
	Distance *float64 `json:"distance" validate:"omitempty,gte=0,lte=1000000"`
	RPE      *float64 `json:"rpe" validate:"omitempty,gte=0,lte=10"`
	IsWarmup *bool    `json:"is_warmup"`
}

type AddWorkoutSetRequest struct {
	ClientID string `json:"client_id"`
	// SetNumber is the place among the exercise's sets, from 1; omitted adds at the end.
	SetNumber int     `json:"set_number" validate:"gte=0"`
	Reps      int     `json:"reps" validate:"gte=0,lte=10000"`
	Weight    float64 `json:"weight" validate:"gte=0,lte=1000000"`
	Duration  int     `json:"duration" validate:"gte=0,lte=86400"`
	Distance  float64 `json:"distance" validate:"gte=0,lte=1000000"`
	RPE       float64 `json:"rpe" validate:"gte=0,lte=10"`
	IsWarmup  bool    `json:"is_warmup"`
}

// WorkoutSets answers every change to a set: the sets of the one exercise it belongs to.
type WorkoutSets struct {
	WorkoutID         int64 `json:"workout_id"`
	WorkoutExerciseID int64 `json:"workout_exercise_id"`
	Sets              []Set `json:"sets"`
}
