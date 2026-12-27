package db

import (
	"strings"
	"testing"
)

// The statements are the ones stores runs: the usage count of an exercise and the merge of two.
func TestWorkoutExercisesAreIndexedByExercise(t *testing.T) {
	setupMigrationTestDB(t)
	alterMigrations()
	alterMigrations() // a second boot changes nothing

	for name, q := range map[string]string{
		"usage count": `SELECT COUNT(DISTINCT we.workout_id) FROM workout_exercises we
			JOIN workouts w ON w.id = we.workout_id WHERE we.exercise_id = 1 AND w.user_id = 1`,
		"merge": `UPDATE workout_exercises SET exercise_id = 2
			WHERE exercise_id = 1 AND workout_id IN (SELECT id FROM workouts WHERE user_id = 1)`,
	} {
		rows, err := DB.Query("EXPLAIN QUERY PLAN " + q)
		if err != nil {
			t.Fatal(err)
		}
		var plan strings.Builder
		for rows.Next() {
			var id, parent, unused int
			var detail string
			if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
				t.Fatal(err)
			}
			plan.WriteString(detail + "\n")
		}
		rows.Close()
		t.Logf("%s:\n%s", name, plan.String())
		if !strings.Contains(plan.String(), "idx_workout_exercises_exercise (exercise_id=?") {
			t.Errorf("%s does not use the exercise index:\n%s", name, plan.String())
		}
	}
}
