package stores

import (
	"database/sql"
	"errors"
	"slices"

	"github.com/Cawlumm/lyftr-backend/models"
)

// What an exercise asks a set for. The slugs are held to packages/shared/src/utils/trackingTypes.json
// by TestTrackingTypesMatchSharedJSON; the app reads the same list.
const (
	TrackingWeightReps   = "weight_reps"
	TrackingReps         = "reps"
	TrackingTime         = "time"
	TrackingDistanceTime = "distance_time"
	TrackingTimeWeight   = "time_weight"
)

var TrackingTypes = []string{TrackingWeightReps, TrackingReps, TrackingTime, TrackingDistanceTime, TrackingTimeWeight}

// timeSlugs are strength-category catalog exercises held for time. Only plank today:
// push-up-to-side-plank is reps and stays weight_reps. No other name matching: carries,
// stairmaster and rope jumping are what the per-user override is for.
var timeSlugs = []string{"plank"}

func ValidTrackingType(v string) bool { return slices.Contains(TrackingTypes, v) }

// DefaultTrackingType is the live rule for a catalog row's type, written by every sync. The
// backfill in db/migrations.go (trackingTypeMigration) is the same rule frozen at the time it
// shipped; TestTrackingTypeBackfillMatchesDefault holds the two equal.
func DefaultTrackingType(category, slug string) string {
	switch {
	case category == "cardio":
		return TrackingDistanceTime
	case category == "stretching", slices.Contains(timeSlugs, slug):
		return TrackingTime
	}
	return TrackingWeightReps
}

// ResolvedTrackingTypeSQL is the one place an exercise's type for a reader is decided: the
// user's override when there is one, else the row's own. It returns the two select columns
// (resolved type, overridden flag) and the LEFT JOIN, aliased o, over an exercises row aliased
// e. userExpr is the SQL that names the reader: "?" (the caller binds the id after the other
// join arguments) or a subquery for loaders that know only the owning workout or program.
func ResolvedTrackingTypeSQL(userExpr string) (cols, join string) {
	return `COALESCE(o.tracking_type, e.tracking_type), o.tracking_type IS NOT NULL`,
		` LEFT JOIN exercise_tracking_overrides o ON o.exercise_id = e.id AND o.user_id = ` + userExpr
}

// Owner of a workout or program row, for ResolvedTrackingTypeSQL where no user id is in hand.
const (
	workoutOwnerSQL = `(SELECT w.user_id FROM workouts w WHERE w.id = we.workout_id)`
	programOwnerSQL = `(SELECT p.user_id FROM programs p WHERE p.id = pe.program_id)`
)

// ErrTrackingNotOverridable means the row is the caller's own custom exercise: its type is
// changed through its form, not by an override.
var ErrTrackingNotOverridable = errors.New("tracking type of a custom exercise is edited with the exercise")

// SetTrackingOverride records userID's own tracking type for a catalog exercise, replacing any
// earlier one, and returns the exercise as they now see it. The catalog row is shared by every
// account on the server, so the choice cannot live on it.
func (s *ExerciseStore) SetTrackingOverride(userID, id int64, trackingType string, locale string) (models.Exercise, error) {
	if !ValidTrackingType(trackingType) {
		return models.Exercise{}, &TaxonomyError{"tracking_type"}
	}
	if err := s.overridable(userID, id); err != nil {
		return models.Exercise{}, err
	}
	// Choosing the exercise's own type is not an override: storing it would freeze the row
	// against a later change to the catalog default.
	var own string
	if err := s.db.QueryRow(`SELECT tracking_type FROM exercises WHERE id = ?`, id).Scan(&own); err != nil {
		return models.Exercise{}, err
	}
	if own == trackingType {
		return s.ClearTrackingOverride(userID, id, locale)
	}
	if _, err := s.db.Exec(`INSERT INTO exercise_tracking_overrides (user_id, exercise_id, tracking_type) VALUES (?, ?, ?)
		ON CONFLICT(user_id, exercise_id) DO UPDATE SET tracking_type = excluded.tracking_type`,
		userID, id, trackingType); err != nil {
		return models.Exercise{}, err
	}
	return s.Get(id, locale, userID)
}

// ClearTrackingOverride drops userID's override, so the exercise reads as its own type again.
func (s *ExerciseStore) ClearTrackingOverride(userID, id int64, locale string) (models.Exercise, error) {
	if err := s.overridable(userID, id); err != nil {
		return models.Exercise{}, err
	}
	if _, err := s.db.Exec(`DELETE FROM exercise_tracking_overrides WHERE user_id = ? AND exercise_id = ?`, userID, id); err != nil {
		return models.Exercise{}, err
	}
	return s.Get(id, locale, userID)
}

// overridable reports ErrExerciseNotFound for a missing row or another user's custom one, and
// ErrTrackingNotOverridable for the caller's own custom one.
func (s *ExerciseStore) overridable(userID, id int64) error {
	var owner sql.NullInt64
	err := s.db.QueryRow(`SELECT owner_user_id FROM exercises WHERE id = ?`, id).Scan(&owner)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return ErrExerciseNotFound
	case err != nil:
		return err
	case !owner.Valid:
		return nil
	case owner.Int64 != userID:
		return ErrExerciseNotFound
	}
	return ErrTrackingNotOverridable
}
