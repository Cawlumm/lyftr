package db

import "testing"

// Who had targets shown before the column keeps them shown; who comes later has chosen none.
func TestTargetsChosenMigration(t *testing.T) {
	setupMigrationTestDB(t)
	alterMigrations()
	if _, err := DB.Exec(`ALTER TABLE user_settings DROP COLUMN targets_chosen`); err != nil {
		t.Fatalf("make the schema look as before: %v", err)
	}
	user := func(email string) int64 {
		res, err := DB.Exec(`INSERT INTO users (email, password_hash) VALUES (?, 'x')`, email)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	withRow, without := user("row@example.com"), user("none@example.com")
	if _, err := DB.Exec(`INSERT INTO user_settings (user_id, weight_unit) VALUES (?, 'kg')`, withRow); err != nil {
		t.Fatal(err)
	}

	targetsChosenMigration()

	chosen := func(uid int64) (v bool) {
		if err := DB.QueryRow(`SELECT targets_chosen FROM user_settings WHERE user_id = ?`, uid).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return
	}
	// An account that never saved a setting was shown the same numbers.
	if !chosen(withRow) || !chosen(without) {
		t.Errorf("existing accounts: with a row %v, without %v, want both true", chosen(withRow), chosen(without))
	}
	later := user("later@example.com")
	if _, err := DB.Exec(`INSERT INTO user_settings (user_id) VALUES (?)`, later); err != nil {
		t.Fatal(err)
	}
	targetsChosenMigration()
	if chosen(later) {
		t.Error("an account made after the migration has chosen none, also after a second start")
	}
}
