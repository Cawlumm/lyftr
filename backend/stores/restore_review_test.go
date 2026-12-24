package stores

import (
	"bytes"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"
)

// bulkWorkouts is an account whose workouts were all made in one second, as an import makes
// them, after one that was deleted: their ids do not start where a new server's would.
func bulkWorkouts(t *testing.T, names ...string) (*sql.DB, int64) {
	t.Helper()
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	mustExec(t, conn, `INSERT INTO workouts (user_id, name) VALUES (?, 'test')`, uid)
	mustExec(t, conn, `DELETE FROM workouts`)
	mustExec(t, conn, `DELETE FROM deleted_uids`)
	for i, name := range names {
		mustExec(t, conn, `INSERT INTO workouts (user_id, name, started_at, created_at) VALUES (?, ?, ?, '2026-03-01 09:00:00')`,
			uid, name, time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC).AddDate(0, 0, i))
	}
	return conn, uid
}

func workoutNames(t *testing.T, conn *sql.DB, uid int64) string {
	t.Helper()
	var names string
	if err := conn.QueryRow(`SELECT COALESCE(group_concat(name), '') FROM (SELECT name FROM workouts WHERE user_id = ? ORDER BY name)`, uid).Scan(&names); err != nil {
		t.Fatal(err)
	}
	return names
}

func TestRestoreOfAnOlderFileMatchesBulkRowsUnderShiftedIDs(t *testing.T) {
	names := make([]string, 300)
	for i := range names {
		names[i] = fmt.Sprintf("W%03d", i)
	}
	src, a := bulkWorkouts(t, names...)
	file := exportBytes(t, src, a)
	conn, uid := freshServer(t)
	restore(t, conn, uid, file)
	res := restore(t, conn, uid, old(t, file))
	if got := res.Counts["workouts"]; got.Added != 0 || got.Unchanged != 300 {
		t.Errorf("%+v", got)
	}
}

// The older file holds W1 to W4, the newer one W2 no longer.
func TestRestoreOfAnOlderFileAfterDeletions(t *testing.T) {
	for _, tc := range []struct {
		name, deletedOnB, want string
		added, deleted         int
	}{
		{"deleted at the source", "", "W1,W2,W3,W4", 1, 0},
		{"deleted on both sides", "W4", "W1,W2,W3", 1, 1},
	} {
		src, a := bulkWorkouts(t, "W1", "W2", "W3", "W4")
		oldFile := old(t, exportBytes(t, src, a))
		mustExec(t, src, `DELETE FROM workouts WHERE name = 'W2'`)
		conn, uid := freshServer(t)
		restore(t, conn, uid, exportBytes(t, src, a))
		mustExec(t, conn, `DELETE FROM workouts WHERE name = ?`, tc.deletedOnB)
		res := restore(t, conn, uid, oldFile)
		if got := res.Counts["workouts"]; got.Added != tc.added || got.Deleted != tc.deleted {
			t.Errorf("%s: %+v", tc.name, got)
		}
		if got := workoutNames(t, conn, uid); got != tc.want {
			t.Errorf("%s: %s, want %s", tc.name, got, tc.want)
		}
	}
}

func TestRestoreOfAnOlderFileAfterTheNewerOneAndEdits(t *testing.T) {
	src, x := accountX(t)
	newFile := exportBytes(t, src, x)
	conn, uid := freshServer(t)
	// Another account's rows come first, so no row here has its number at the source.
	other := restoreUser(t, conn, "other@x.com")
	restore(t, conn, other, newFile)
	restore(t, conn, uid, newFile)
	editDeleteRename(t, conn, uid)
	assertNothingAdded(t, conn, uid, "older file", old(t, newFile))
	if bytes.Contains(exportBytes(t, conn, uid), []byte("old_uid")) {
		t.Error("old_uid is in the export")
	}
}

// Every unknown slug used to read the whole catalogue three times over, holding the one
// database connection.
func TestRestoreReadsTheCatalogueOnce(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	mustExec(t, conn, `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 2000)
		INSERT INTO exercises (name, oedb_id, slug) SELECT 'Catalog ' || i, 'o' || i, 's' || i FROM n`)
	workouts := make([]string, 20)
	for i := range workouts {
		refs := make([]string, 4999)
		for j := range refs {
			refs[j] = fmt.Sprintf(`{"exercise":{"name":"X","slug":"unknown-%d-%d"}}`, i, j)
		}
		workouts[i] = fmt.Sprintf(`{"uid":"w%d","name":"W","started_at":"2026-03-01T10:00:00Z","exercises":[%s]}`, i, strings.Join(refs, ","))
	}
	file := []byte(`{"schema_version":1,"workouts":[` + strings.Join(workouts, ",") + `]}`)
	start := time.Now()
	res := restore(t, conn, uid, file)
	if took := time.Since(start); res.Counts["workouts"].Added != 20 || took > 20*time.Second {
		t.Errorf("%+v in %v", res.Counts["workouts"], took)
	}
}

func TestRestoreKeepsTheDayAfterAnOlderFile(t *testing.T) {
	src := testDB(t)
	a := seedExportAccount(t, src, "a@x.com", "A", "lbs", 0)
	mustExec(t, src, `UPDATE exercise_tracking_overrides SET tracking_type = 'time'`)
	mustExec(t, src, `UPDATE program_days SET name = 'Push'`)
	oldFile := old(t, exportBytes(t, src, a))
	mustExec(t, src, `INSERT INTO workouts (user_id, name, started_at, program_id, program_day_id)
		VALUES (?, 'Later', '2026-03-03 10:00:00 +0000 UTC', (SELECT id FROM programs), (SELECT id FROM program_days))`, a)
	conn, uid := freshServer(t)
	restore(t, conn, uid, oldFile)
	restore(t, conn, uid, exportBytes(t, src, a))
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM workouts w JOIN program_days d ON d.id = w.program_day_id
		WHERE w.name = 'Later' AND d.name = 'Push' AND w.program_day_dropped = 0`); n != 1 {
		t.Error("the later workout lost its day")
	}
}

func TestRestoreRefusesTwoDifferentRowsWithOneID(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	w := func(reps string) string {
		return `{"uid":"same","name":"W","started_at":"2026-03-01T10:00:00Z","exercises":[{"exercise":{"name":"X","custom_uuid":"c"},"sets":[{"reps":` + reps + `}]}]}`
	}
	f := func(name string) string {
		return `{"uid":"f","name":"` + name + `","meal":"lunch","logged_at":"2026-03-01T10:00:00Z","logged_on":"2026-03-01"}`
	}
	file := []byte(`{"schema_version":1,"custom_exercises":[{"custom_uuid":"c","name":"X"}],
		"workouts":[` + w("5") + `,` + w("8") + `,` + w("5") + `],"food_logs":[` + f("Egg") + `,` + f("Rice") + `,` + f("Egg") + `]}`)
	// The second run finds the first row held: the other one is still not "unchanged".
	for run, want := range []RestoreCount{{Added: 1, Unchanged: 1, Refused: 1}, {Unchanged: 2, Refused: 1}} {
		res := restore(t, conn, uid, file)
		for _, kind := range []string{"workouts", "food_logs"} {
			if got := *res.Counts[kind]; got != want {
				t.Errorf("run %d: %s = %+v, want %+v", run, kind, got, want)
			}
		}
		for _, r := range res.Refusals {
			if r.Reason != ReasonDuplicateID {
				t.Errorf("run %d: %+v", run, r)
			}
		}
	}
}

func TestRestoreWaitsForTheCatalogueForNamesAlone(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	workout := `"workouts":[{"name":"W","started_at":"2026-03-01T10:00:00Z","exercises":[{"exercise":{"name":"Squat"}}]}]`
	_, err := NewRestoreStore(conn).Restore(uid, []byte(`{"schema_version":1,`+workout+`}`), restoreNow, RestoreOptions{})
	if !errors.Is(err, ErrRestoreCatalogNotReady) {
		t.Errorf("err = %v", err)
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM exercises`); n != 0 {
		t.Errorf("exercises made: %d", n)
	}
	// The file's own list names it, so nothing is asked of the catalogue.
	res := restore(t, conn, uid, []byte(`{"schema_version":1,`+workout+`,"custom_exercises":[{"custom_uuid":"s","name":"squat"}]}`))
	if res.Counts["workouts"].Added != 1 || res.CreatedExercises != 0 {
		t.Errorf("%+v %v", res.Counts["workouts"], res.Refusals)
	}
}
