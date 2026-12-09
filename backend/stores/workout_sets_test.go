package stores

import (
	"testing"
	"time"

	"database/sql"

	"github.com/Cawlumm/lyftr-backend/models"
)

func TestWorkoutUpdate_roundTripsSetFields(t *testing.T) {
	conn := testDB(t)
	s := NewWorkoutStore(conn)
	uid := newUser(t, conn, "sets@example.com")
	ex := yrExercise(t, conn, "Row", "back")

	req := models.CreateWorkoutRequest{
		Name:      "w",
		StartedAt: time.Date(2026, 3, 2, 12, 0, 0, 0, time.UTC),
		Exercises: []models.CreateWorkoutExerciseReq{{
			ExerciseID: ex,
			Sets: []models.CreateSetReq{
				{SetNumber: 1, Reps: 5, Weight: 135, Duration: 90, Distance: 400.5, RPE: 8.5, IsWarmup: true},
				{SetNumber: 2, Reps: 5, Weight: 185},
			},
		}},
	}
	var wid int64
	if err := inTxDo(conn, func(tx *sql.Tx) (err error) {
		wid, err = createWorkoutTx(tx, uid, req)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	got, err := s.Update(uid, wid, req, "en")
	if err != nil {
		t.Fatal(err)
	}
	sets := got.Exercises[0].Sets
	if len(sets) != 2 {
		t.Fatalf("sets = %d, want 2", len(sets))
	}
	a := sets[0]
	if a.Duration != 90 || a.Distance != 400.5 || a.RPE != 8.5 || !a.IsWarmup || a.Weight != 135 {
		t.Errorf("set 1 lost fields: %+v", a)
	}
	if b := sets[1]; b.Duration != 0 || b.Distance != 0 || b.RPE != 0 || b.IsWarmup {
		t.Errorf("set 2 gained fields: %+v", b)
	}
}
