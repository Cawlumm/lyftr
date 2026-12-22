package stores

import (
	"testing"

	"github.com/Cawlumm/lyftr-backend/seed"
)

func TestDemoDataWithoutCatalogHasExercisesAndSyncAdoptsThem(t *testing.T) {
	conn := testDB(t)
	s := NewExerciseStore(conn) // no snapshot: catalog sync is off, EnsureCatalog gives ErrNoCatalog
	seed.DemoUser(conn)
	seed.DemoData(conn, s)

	var workouts, empty int
	conn.QueryRow(`SELECT COUNT(*) FROM workouts`).Scan(&workouts)
	conn.QueryRow(`SELECT COUNT(*) FROM workouts w WHERE NOT EXISTS (SELECT 1 FROM workout_exercises we WHERE we.workout_id = w.id)`).Scan(&empty)
	if workouts == 0 || empty != 0 {
		t.Fatalf("workouts = %d, of which without exercises = %d; want >0 and 0", workouts, empty)
	}
	var progEx int
	conn.QueryRow(`SELECT COUNT(*) FROM program_exercises`).Scan(&progEx)
	if progEx == 0 {
		t.Error("the demo program has no exercises")
	}

	var before, id int64
	conn.QueryRow(`SELECT COUNT(*) FROM exercises`).Scan(&before)
	if err := conn.QueryRow(`SELECT id FROM exercises WHERE name = 'Barbell Deadlift'`).Scan(&id); err != nil {
		t.Fatal(err)
	}

	materialize(t, s, "en", catalogExercise("uuid-dl", "Barbell Deadlift"))

	var after int64
	var oedbID string
	var gotID int64
	conn.QueryRow(`SELECT COUNT(*) FROM exercises`).Scan(&after)
	conn.QueryRow(`SELECT id, oedb_id FROM exercises WHERE name = 'Barbell Deadlift'`).Scan(&gotID, &oedbID)
	if after != before || gotID != id || oedbID != "uuid-dl" {
		t.Errorf("sync duplicated or re-keyed the seeded row: rows %d -> %d, id %d -> %d, oedb_id %q", before, after, id, gotID, oedbID)
	}
}
