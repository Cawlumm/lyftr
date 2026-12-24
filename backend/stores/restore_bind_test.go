package stores

import (
	"database/sql"
	"testing"
)

// noteWorkouts makes each workout's content its own, as two people's are.
func noteWorkouts(t *testing.T, conn *sql.DB) {
	t.Helper()
	mustExec(t, conn, `UPDATE workouts SET notes = 'did ' || name`)
}

// A and B have workouts under the same numbers, made in the same second.
func TestRestoreOfTwoAccountsWithCollidingIDs(t *testing.T) {
	for _, tc := range []struct {
		name       string
		aOld, bOld bool
	}{{"A old", true, false}, {"B old", false, true}, {"both old", true, true}} {
		a, ua := bulkWorkouts(t, "A1", "A2", "A3")
		b, ub := bulkWorkouts(t, "B1", "B2", "B3")
		noteWorkouts(t, a)
		noteWorkouts(t, b)
		af, bf := exportBytes(t, a, ua), exportBytes(t, b, ub)
		if tc.aOld {
			af = old(t, af)
		}
		if tc.bOld {
			bf = old(t, bf)
		}
		conn, uid := freshServer(t)
		restore(t, conn, uid, af)
		restore(t, conn, uid, bf)
		assertNothingAdded(t, conn, uid, tc.name+", A again", af)
		assertNothingAdded(t, conn, uid, tc.name+", B again", bf)
		if got := workoutNames(t, conn, uid); got != "A1,A2,A3,B1,B2,B3" {
			t.Errorf("%s: %s", tc.name, got)
		}
		if n := tableCount(t, conn, `SELECT COUNT(DISTINCT uid) FROM workouts`); n != 6 {
			t.Errorf("%s: %d uids", tc.name, n)
		}
	}
}

// B was restored from A, so B's rows stand under other numbers than A's.
func TestRestoreOfAnOlderFileThenTheCopysExport(t *testing.T) {
	a, ua := bulkWorkouts(t, "W1", "W2", "W3", "W4")
	newA := exportBytes(t, a, ua)
	b, ub := freshServer(t)
	restore(t, b, ub, newA)
	conn, uid := freshServer(t)
	restore(t, conn, uid, old(t, newA))
	restore(t, conn, uid, exportBytes(t, b, ub))
	if got := workoutNames(t, conn, uid); got != "W1,W2,W3,W4" {
		t.Error(got)
	}
}

// A to B to C, W2 deleted on B, then A's old file: nothing doubles and W2 is not lost.
func TestRestoreOfAnOlderFileAtTheThirdServer(t *testing.T) {
	a, ua := bulkWorkouts(t, "W1", "W2", "W3", "W4")
	newA := exportBytes(t, a, ua)
	b, ub := freshServer(t)
	restore(t, b, ub, newA)
	mustExec(t, b, `DELETE FROM workouts WHERE name = 'W2'`)
	conn, uid := freshServer(t)
	restore(t, conn, uid, exportBytes(t, b, ub))
	restore(t, conn, uid, old(t, newA))
	if got := workoutNames(t, conn, uid); got != "W1,W2,W3,W4" {
		t.Error(got)
	}
}

func TestRestoreRemembersARowMatchedByContent(t *testing.T) {
	for _, form := range []string{"new", "old"} {
		a, ua := bulkWorkouts(t, "W1", "W2", "W3")
		file := exportBytes(t, a, ua)
		if form == "old" {
			file = old(t, file)
		}
		// C holds the same workouts under numbers and uids of its own.
		conn, uid := freshServer(t)
		for range 5 {
			mustExec(t, conn, `INSERT INTO workouts (user_id, name) VALUES (?, 'gone')`, uid)
		}
		mustExec(t, conn, `DELETE FROM workouts`)
		mustExec(t, conn, `INSERT INTO workouts (user_id, name, started_at) SELECT ?, value, '2026-01-0' || (key + 1) || ' 10:00:00 +0000 UTC'
			FROM json_each('["W1","W2","W3"]')`, uid)
		if got := restore(t, conn, uid, file).Counts["workouts"]; got.Unchanged != 3 {
			t.Fatalf("%s: %+v", form, got)
		}
		mustExec(t, conn, `DELETE FROM workouts WHERE name = 'W2'`)
		if got := restore(t, conn, uid, file).Counts["workouts"]; got.Added != 0 || got.Deleted != 1 {
			t.Errorf("%s: %+v", form, got)
		}
		res, err := NewRestoreStore(conn).Restore(uid, file, restoreNow, RestoreOptions{BringBackDeleted: true})
		if err != nil || res.Counts["workouts"].Added != 1 {
			t.Errorf("%s: brought back %+v %v", form, res.Counts["workouts"], err)
		}
		assertNothingAdded(t, conn, uid, form+", after bringing back", file)
	}
}

func TestRestoreRefusesTwoExercisesWithOneID(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	file := []byte(`{"schema_version":1,"custom_exercises":[{"id":1,"custom_uuid":"c","name":"X"},{"id":2,"custom_uuid":"c","name":"Y"},{"id":3,"custom_uuid":"c","name":"X"}]}`)
	res := restore(t, conn, uid, file)
	if got := *res.Counts["custom_exercises"]; got != (RestoreCount{Added: 1, Unchanged: 1, Refused: 1}) {
		t.Errorf("%+v", got)
	}
	if len(res.Refusals) != 1 || res.Refusals[0].Reason != "duplicate_id" {
		t.Errorf("%+v", res.Refusals)
	}
}

// holdOwnCopies fills an account with the same three workouts and programs under its own uids.
func holdOwnCopies(t *testing.T, conn *sql.DB, uid int64) {
	t.Helper()
	mustExec(t, conn, `INSERT INTO workouts (user_id, name, started_at) SELECT ?, value, '2026-01-0' || (key + 1) || ' 10:00:00 +0000 UTC'
		FROM json_each('["W1","W2","W3"]')`, uid)
	mustExec(t, conn, `INSERT INTO programs (user_id, name, created_at) SELECT ?, value, '2026-03-01 09:00:00'
		FROM json_each('["P1","P2"]')`, uid)
}

// A row added from an older file keeps the id it can be told by after it is edited here.
func TestRestoreRemembersARowAddedFromAnOlderFile(t *testing.T) {
	src, a := bulkWorkouts(t, "W1", "W2", "W3")
	mustExec(t, src, `INSERT INTO food_logs (user_id, name, calories, logged_on, logged_at, meal) VALUES (?, 'Egg', 90, '2026-03-02', '2026-03-02 12:00:00 +0000 UTC', 'lunch')`, a)
	file := old(t, exportBytes(t, src, a))
	for _, tc := range []struct{ name, edit string }{
		{"retimed", `UPDATE workouts SET started_at = '2026-05-01 10:00:00 +0000 UTC' WHERE name = 'W2';
			UPDATE food_logs SET logged_at = '2026-03-02 13:00:00 +0000 UTC'`},
		{"renamed and edited", `UPDATE workouts SET name = 'Other', notes = 'more' WHERE name = 'W2';
			UPDATE food_logs SET logged_at = '2026-03-02 13:00:00 +0000 UTC', name = 'Eggs'`},
	} {
		conn, uid := freshServer(t)
		restore(t, conn, uid, file)
		mustExec(t, conn, tc.edit)
		assertNothingAdded(t, conn, uid, tc.name, file)
		mustExec(t, conn, `DELETE FROM workouts WHERE name IN ('W2', 'Other')`)
		mustExec(t, conn, `DELETE FROM food_logs`)
		assertNothingAdded(t, conn, uid, tc.name+", then deleted", file)
	}
}

// B was restored from A's older file, so B's uids are the ids C already knows as derived ones.
func TestRestoreRaisesADerivedIDThatAFileCarries(t *testing.T) {
	a, ua := bulkWorkouts(t, "W1", "W2", "W3")
	mustExec(t, a, `INSERT INTO programs (user_id, name, created_at) SELECT ?, value, '2026-03-01 09:00:00'
		FROM json_each('["P1","P2"]')`, ua)
	oldFile := old(t, exportBytes(t, a, ua))
	b, ub := freshServer(t)
	restore(t, b, ub, oldFile)
	newB := exportBytes(t, b, ub)

	conn, uid := freshServer(t)
	holdOwnCopies(t, conn, uid)
	for _, file := range [][]byte{oldFile, newB} {
		assertNothingAdded(t, conn, uid, "same content", file)
	}
	mustExec(t, conn, `UPDATE workouts SET name = 'Other', notes = 'more' WHERE name = 'W3'`)
	mustExec(t, conn, `DELETE FROM workouts WHERE name = 'W2'`)
	mustExec(t, conn, `DELETE FROM programs WHERE name = 'P2'`)
	assertNothingAdded(t, conn, uid, "after edit and deletes", newB)
}
