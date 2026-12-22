package models

// The requests that change one part of a program. Each leaves every other row, and its id, alone.

type UpdateProgramInfoRequest struct {
	Name  *string `json:"name"`
	Notes *string `json:"notes"`
}

type ProgramDayOrderRequest struct {
	IDs []int64 `json:"ids" validate:"max=500"`
}

type AddProgramDayRequest struct {
	ClientID  string `json:"client_id"`
	Name      string `json:"name"`
	IsRestDay bool   `json:"is_rest_day"`
	// Position is the 0-based place in the round; omitted adds at the end.
	Position *int `json:"position" validate:"omitempty,gte=0"`
	// CopyOf is one of the caller's days, in any program: the new day takes its exercises and
	// targets, and its name and kind unless Name is given.
	CopyOf int64 `json:"copy_of"`
}

type UpdateProgramDayRequest struct {
	Name      *string `json:"name"`
	IsRestDay *bool   `json:"is_rest_day"`
}

type AddProgramExerciseReq struct {
	ClientID    string        `json:"client_id"`
	ExerciseID  int64         `json:"exercise_id" validate:"required"`
	Notes       string        `json:"notes"`
	RestSeconds *int          `json:"rest_seconds" validate:"omitempty,gte=0,lte=86400"`
	Sets        []PatchSetReq `json:"sets" validate:"max=500,dive"`
}

type AddProgramExercisesRequest struct {
	Position  *int                    `json:"position" validate:"omitempty,gte=0"`
	Exercises []AddProgramExerciseReq `json:"exercises" validate:"max=100,dive"`
}

// PatchSetReq is one planned set. ID names a set the exercise already has, and a target left out
// of it stays as it is; 0 is a new set.
type PatchSetReq struct {
	ID             int64    `json:"id"`
	TargetReps     *int     `json:"target_reps" validate:"omitempty,gte=0,lte=10000"`
	TargetWeight   *float64 `json:"target_weight" validate:"omitempty,gte=0,lte=1000000"`
	TargetDuration *int     `json:"target_duration" validate:"omitempty,gte=0,lte=86400"`
	TargetDistance *float64 `json:"target_distance" validate:"omitempty,gte=0,lte=1000000"`
}

// UpdateProgramExerciseRequest changes the fields it carries. Sets is the exercise's whole list.
type UpdateProgramExerciseRequest struct {
	ExerciseID  *int64         `json:"exercise_id" validate:"omitempty,gt=0"`
	Notes       *string        `json:"notes"`
	RestSeconds *int           `json:"rest_seconds" validate:"omitempty,gte=0,lte=86400"`
	Sets        *[]PatchSetReq `json:"sets" validate:"omitempty,max=500,dive"`
}

type ProgramExerciseOrderItem struct {
	ID            int64 `json:"id"`
	SupersetGroup *int  `json:"superset_group" validate:"omitempty,gte=1,lte=999"`
}

type ProgramExerciseOrderRequest struct {
	Exercises []ProgramExerciseOrderItem `json:"exercises" validate:"max=500,dive"`
}

// ProgramChange answers every partial change: the round as it now stands and only the days that
// changed. DayIDs is every day in order, so one that is missing was removed.
type ProgramChange struct {
	ProgramID       int64        `json:"program_id"`
	Name            string       `json:"name"`
	Notes           string       `json:"notes"`
	CurrentDayIndex int          `json:"current_day_index"`
	DoneDayIDs      []int64      `json:"done_day_ids"`
	DayIDs          []int64      `json:"day_ids"`
	Days            []ProgramDay `json:"days"`
}
