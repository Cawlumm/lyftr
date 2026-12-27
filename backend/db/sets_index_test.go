package db

import "testing"

func TestSetsAreIndexedByTheirExerciseRow(t *testing.T) {
	setupMigrationTestDB(t)
	alterMigrations()
	var id, parent, unused int
	var plan string
	if err := DB.QueryRow(`EXPLAIN QUERY PLAN SELECT reps FROM sets WHERE workout_exercise_id = 1`).Scan(&id, &parent, &unused, &plan); err != nil {
		t.Fatal(err)
	}
	if plan != "SEARCH sets USING INDEX idx_sets_workout_exercise (workout_exercise_id=?)" {
		t.Fatal(plan)
	}
}
