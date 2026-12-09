package stores

import (
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
)

func heldReq(t *testing.T, ex int64, name string, start time.Time, offset int) models.CreateWorkoutRequest {
	t.Helper()
	return models.CreateWorkoutRequest{
		Name: name, StartedAt: start, TZOffsetMinutes: &offset,
		Exercises: []models.CreateWorkoutExerciseReq{{ExerciseID: ex, Sets: []models.CreateSetReq{{SetNumber: 1, Reps: 1}}}},
	}
}

func TestHeldWorkoutsMatchesByKeySecondAndLocalWallClock(t *testing.T) {
	conn := testDB(t)
	s := NewWorkoutStore(conn)
	uid := newUser(t, conn, "held@example.com")
	other := newUser(t, conn, "held-other@example.com")
	ex := yrExercise(t, conn, "Row", "back")

	start := time.Date(2026, 3, 1, 23, 30, 0, 456_000_000, time.UTC)
	held, err := s.HeldWorkouts(uid)
	if err != nil {
		t.Fatal(err)
	}
	wall := time.Date(2026, 3, 1, 18, 30, 0, 0, time.UTC)
	req := heldReq(t, ex, "Push A", start, -300)
	if made, err := s.ImportWorkout(uid, req, "k1", wall, held); err != nil || !made {
		t.Fatalf("first import = %v, %v", made, err)
	}
	if made, _ := s.ImportWorkout(uid, req, "k1", wall, held); made {
		t.Error("the same workout imported twice through one set")
	}

	fresh, err := s.HeldWorkouts(uid)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name string
		req  models.CreateWorkoutRequest
		key  string
		wall time.Time
		want bool
	}{
		{"same key", heldReq(t, ex, "Renamed", start.Add(time.Hour), 0), "k1", wall.Add(time.Hour), true},
		{"same second, no fraction", heldReq(t, ex, "Push A", start.Truncate(time.Second), 0), "k2", wall.Add(48 * time.Hour), true},
		{"local wall clock by stored offset", heldReq(t, ex, "Push A", start.Add(10*time.Hour), 0), "k3", wall, true},
		{"other name", heldReq(t, ex, "Push B", start, -300), "k4", wall, false},
		{"other time", heldReq(t, ex, "Push A", start.Add(time.Hour), 0), "k5", wall.Add(time.Hour), false},
	} {
		if got := fresh.Holds(tc.req, tc.key, tc.wall); got != tc.want {
			t.Errorf("%s: Holds = %v, want %v", tc.name, got, tc.want)
		}
	}
	theirs, err := s.HeldWorkouts(other)
	if err != nil {
		t.Fatal(err)
	}
	if theirs.Holds(req, "k1", wall) {
		t.Error("another user's workout counted as held")
	}
}

func TestImportWorkoutSecondInsertOfTheSameKeyIsSkipped(t *testing.T) {
	conn := testDB(t)
	s := NewWorkoutStore(conn)
	uid := newUser(t, conn, "clash@example.com")
	ex := yrExercise(t, conn, "Row", "back")
	wall := time.Date(2026, 3, 1, 10, 0, 0, 0, time.UTC)
	first := heldReq(t, ex, "A", wall, 0)

	h1, _ := s.HeldWorkouts(uid)
	if made, err := s.ImportWorkout(uid, first, "same-key", wall, h1); err != nil || !made {
		t.Fatalf("first = %v, %v", made, err)
	}
	// A concurrent request loaded its set before the first insert, so the in-memory check misses it.
	stale := &HeldWorkouts{keys: map[string]bool{}, moves: map[string]bool{}}
	second := heldReq(t, ex, "B", wall.Add(time.Hour), 0)
	made, err := s.ImportWorkout(uid, second, "same-key", wall.Add(time.Hour), stale)
	if err != nil || made {
		t.Fatalf("second = %v, %v, want skipped", made, err)
	}
	var n int
	conn.QueryRow(`SELECT COUNT(*) FROM workouts WHERE user_id = ?`, uid).Scan(&n)
	if n != 1 {
		t.Errorf("workouts = %d, want 1 (the failed insert rolled back)", n)
	}
}
