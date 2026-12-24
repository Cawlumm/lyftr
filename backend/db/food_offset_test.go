package db

import "testing"

func TestUsualFoodMigration_backfillsOffsetsFromTheAccountZone(t *testing.T) {
	setupMigrationTestDB(t)
	alterMigrations()
	for _, q := range []string{
		`ALTER TABLE food_logs DROP COLUMN tz_offset_minutes`,
		`INSERT INTO users (id, email, password_hash) VALUES (1, 'a@b.c', 'x')`,
		`INSERT INTO user_settings (user_id, timezone) VALUES (1, 'Asia/Tokyo')`,
		`INSERT INTO food_logs (user_id, name, meal, logged_at) VALUES (1, 'Rice', 'lunch', '2026-05-01 03:00:00 +0000 UTC')`,
	} {
		if _, err := DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	usualFoodMigration()
	usualFoodMigration()
	var off int
	if err := DB.QueryRow(`SELECT tz_offset_minutes FROM food_logs`).Scan(&off); err != nil || off != 540 {
		t.Fatalf("offset %d %v", off, err)
	}
}
