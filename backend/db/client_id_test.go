package db

import "testing"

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
