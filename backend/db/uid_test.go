package db

import (
	"database/sql"
	"path/filepath"
	"testing"
	"time"
)

var uidTables = []string{"workouts", "workout_exercises", "sets", "programs", "program_days", "program_exercises",
	"program_sets", "weight_logs", "food_logs", "saved_foods", "own_foods"}

// A database from before uids, with 60,000 sets, is filled in once and left alone after.
func TestUIDMigrationOnALargeDatabase(t *testing.T) {
	conn, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "old.db")+"?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(on)")
	if err != nil {
		t.Fatal(err)
	}
	conn.SetMaxOpenConns(1)
	prev := DB
	DB = conn
	t.Cleanup(func() { conn.Close(); DB = prev })
	if err := BuildSchema(); err != nil {
		t.Fatal(err)
	}
	exec := func(q string) {
		t.Helper()
		if _, err := conn.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	count := func(q string) int {
		t.Helper()
		var n int
		if err := conn.QueryRow(q).Scan(&n); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
		return n
	}
	// Back to the shape before this migration.
	for _, table := range uidTables {
		exec(`DROP TRIGGER IF EXISTS trg_` + table + `_uid`)
		exec(`DROP TRIGGER IF EXISTS trg_` + table + `_gone`)
		exec(`DROP INDEX IF EXISTS idx_` + table + `_uid`)
		exec(`ALTER TABLE ` + table + ` DROP COLUMN uid`)
		if count(`SELECT COUNT(*) FROM pragma_table_info('`+table+`') WHERE name = 'old_uid'`) == 1 {
			exec(`ALTER TABLE ` + table + ` DROP COLUMN old_uid`)
		}
	}
	exec(`DROP TABLE deleted_uids`)
	exec(`DELETE FROM migration_flags WHERE name = 'row_uids'`)

	exec(`INSERT INTO users (email, password_hash) VALUES ('a@x.com', 'x')`)
	exec(`INSERT INTO exercises (name) VALUES ('Squat')`)
	exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 3000)
		INSERT INTO workouts (user_id, name, client_id) SELECT 1, 'W', CASE WHEN i = 1 THEN 'kept-client-id' END FROM n`)
	exec(`INSERT INTO workout_exercises (workout_id, exercise_id) SELECT id, 1 FROM workouts`)
	exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 20)
		INSERT INTO sets (workout_exercise_id, set_number, reps) SELECT we.id, n.i, 5 FROM workout_exercises we, n`)
	if got := count(`SELECT COUNT(*) FROM sets`); got != 60000 {
		t.Fatalf("sets = %d", got)
	}

	start := time.Now()
	uidMigration()
	took := time.Since(start)
	t.Logf("uid migration over 60,000 sets took %v", took)
	if took > 30*time.Second {
		t.Errorf("migration took %v", took)
	}
	for _, table := range []string{"workouts", "workout_exercises", "sets"} {
		if n := count(`SELECT COUNT(*) - COUNT(DISTINCT uid) FROM ` + table); n != 0 {
			t.Errorf("%s: %d rows without their own uid", table, n)
		}
	}
	if count(`SELECT COUNT(*) FROM workouts WHERE uid = 'kept-client-id'`) != 1 {
		t.Error("a client_id did not become the uid")
	}
	if count(`SELECT COUNT(*) FROM sets WHERE uid GLOB '????????-????-4???-[89ab]???-????????????'`) != 60000 {
		t.Error("uids are not version 4 UUIDs")
	}
	var first, again string
	q := `SELECT group_concat(uid) FROM (SELECT uid FROM sets ORDER BY id LIMIT 50)`
	if err := conn.QueryRow(q).Scan(&first); err != nil {
		t.Fatal(err)
	}
	uidMigration()
	if err := BuildSchema(); err != nil {
		t.Fatal(err)
	}
	if err := conn.QueryRow(q).Scan(&again); err != nil || again != first {
		t.Errorf("a second run changed uids: %v", err)
	}

	// New rows get one, deleted documents are remembered, and a deleted account leaves nothing.
	exec(`INSERT INTO weight_logs (user_id, weight, client_id) VALUES (1, 1, 'from-client')`)
	exec(`INSERT INTO weight_logs (user_id, weight) VALUES (1, 2)`)
	if count(`SELECT COUNT(*) FROM weight_logs WHERE uid = 'from-client'`) != 1 || count(`SELECT COUNT(*) FROM weight_logs WHERE length(uid) = 36`) != 1 {
		t.Error("new rows have no uid")
	}
	exec(`UPDATE weight_logs SET old_uid = 'at-the-source' WHERE weight = 1`)
	exec(`DELETE FROM weight_logs WHERE weight = 1`)
	if count(`SELECT COUNT(*) FROM deleted_uids WHERE old_uid = 'at-the-source'`) != 1 {
		t.Error("a deletion forgot old_uid")
	}
	exec(`DELETE FROM workouts WHERE id = 2`)
	if count(`SELECT COUNT(*) FROM deleted_uids WHERE user_id = 1`) != 2 {
		t.Error("deleted documents were not remembered")
	}
	exec(`DELETE FROM users WHERE id = 1`)
	if count(`SELECT COUNT(*) FROM deleted_uids`) != 0 {
		t.Error("a deleted account left ids behind")
	}
}
