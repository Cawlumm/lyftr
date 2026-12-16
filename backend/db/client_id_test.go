package db

import (
	"strings"
	"testing"
)

func TestWorkoutClientIDMigration_Idempotent(t *testing.T) {
	setupMigrationTestDB(t)
	if _, err := DB.Exec(`INSERT INTO users (id, email, password_hash) VALUES (1, 'a@x.com', 'x'), (2, 'b@x.com', 'x')`); err != nil {
		t.Fatal(err)
	}
	workoutClientIDMigration() // a second boot changes nothing

	ins := func(user int, id any) error {
		_, err := DB.Exec(`INSERT INTO workouts (user_id, name, client_id) VALUES (?, 'w', ?)`, user, id)
		return err
	}
	for i := 0; i < 3; i++ {
		if err := ins(1, nil); err != nil {
			t.Fatalf("workouts without a client_id never clash: %v", err)
		}
	}
	if err := ins(1, "k"); err != nil {
		t.Fatal(err)
	}
	if err := ins(1, "k"); err == nil {
		t.Error("one user holds a client_id twice")
	}
	if err := ins(2, "k"); err != nil {
		t.Errorf("another user's workout with the same client_id: %v", err)
	}
}

func TestDeletedWorkoutClientIDsMigration_IdempotentAndCascades(t *testing.T) {
	setupMigrationTestDB(t)
	deletedWorkoutClientIDsMigration() // a second boot changes nothing
	if _, err := DB.Exec(`INSERT INTO users (id, email, password_hash) VALUES (1, 'a@x.com', 'x')`); err != nil {
		t.Fatal(err)
	}
	if _, err := DB.Exec(`INSERT INTO deleted_workout_client_ids (user_id, client_id) VALUES (1, 'k')`); err != nil {
		t.Fatal(err)
	}
	if _, err := DB.Exec(`DELETE FROM users WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM deleted_workout_client_ids`).Scan(&n); err != nil || n != 0 {
		t.Errorf("rows after the user was deleted = %d (%v), want 0", n, err)
	}
}

func TestLogClientIDMigration_Idempotent(t *testing.T) {
	setupMigrationTestDB(t)
	if _, err := DB.Exec(`INSERT INTO users (id, email, password_hash) VALUES (1, 'a@x.com', 'x'), (2, 'b@x.com', 'x')`); err != nil {
		t.Fatal(err)
	}
	logClientIDMigration() // a second boot changes nothing

	ins := map[string]func(user int, id any) error{
		"food_logs": func(user int, id any) error {
			_, err := DB.Exec(`INSERT INTO food_logs (user_id, name, meal, client_id) VALUES (?, 'f', 'lunch', ?)`, user, id)
			return err
		},
		"weight_logs": func(user int, id any) error {
			_, err := DB.Exec(`INSERT INTO weight_logs (user_id, weight, client_id) VALUES (?, 80, ?)`, user, id)
			return err
		},
	}
	for table, add := range ins {
		for i := 0; i < 3; i++ {
			if err := add(1, nil); err != nil {
				t.Fatalf("%s without a client_id never clash: %v", table, err)
			}
		}
		if err := add(1, "k"); err != nil {
			t.Fatal(err)
		}
		if err := add(1, "k"); err == nil {
			t.Errorf("%s: one user holds a client_id twice", table)
		}
		if err := add(2, "k"); err != nil {
			t.Errorf("%s: another user's row with the same client_id: %v", table, err)
		}
	}

	if _, err := DB.Exec(`INSERT INTO deleted_log_client_ids (user_id, client_id) VALUES (1, 'k')`); err != nil {
		t.Fatal(err)
	}
	if _, err := DB.Exec(`DELETE FROM users WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM deleted_log_client_ids`).Scan(&n); err != nil || n != 0 {
		t.Errorf("tombstones after the user was deleted = %d (%v), want 0", n, err)
	}
}

func TestWorkoutExercisesIndexMigration_PlansUseIndexes(t *testing.T) {
	setupMigrationTestDB(t)
	workoutExercisesIndexMigration() // a second boot changes nothing

	plan := func(q string) string {
		rows, err := DB.Query("EXPLAIN QUERY PLAN "+q, 1, 1)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var out string
		for rows.Next() {
			var id, parent, notused int
			var detail string
			if err := rows.Scan(&id, &parent, &notused, &detail); err != nil {
				t.Fatal(err)
			}
			out += detail + "\n"
		}
		return out
	}
	queries := map[string]string{
		"merge update": `UPDATE workout_exercises SET exercise_id = ? WHERE exercise_id = ?`,
		"history": `SELECT w.started_at, MAX(s.weight) FROM sets s
			JOIN workout_exercises we ON we.id = s.workout_exercise_id
			JOIN workouts w ON w.id = we.workout_id
			WHERE w.user_id = ? AND we.exercise_id = ? AND s.is_warmup = 0 GROUP BY w.id`,
		"delete by workout": `DELETE FROM workout_exercises WHERE workout_id = ? AND exercise_id = ?`,
	}
	for _, idx := range []string{"idx_workout_exercises_exercise", "idx_workout_exercises_workout"} {
		if _, err := DB.Exec(`DROP INDEX ` + idx); err != nil {
			t.Fatal(err)
		}
	}
	for name, q := range queries {
		t.Logf("before %s:\n%s", name, plan(q))
	}
	workoutExercisesIndexMigration()
	for name, q := range queries {
		got := plan(q)
		t.Logf("after %s:\n%s", name, got)
		if strings.Contains(got, "SCAN workout_exercises") || strings.Contains(got, "SCAN we") {
			t.Errorf("%s still scans workout_exercises:\n%s", name, got)
		}
	}
}
