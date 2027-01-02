package stores

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"
)

// old is what v1.0.0 wrote: no uid, no made_by, no program uids.
func old(t *testing.T, file []byte) []byte {
	return withoutKeys(t, file, "uid", "program_uid", "program_day_uid", "program_day_dropped", "made_by")
}

// accountX holds two of each kind, so one can be edited and one deleted.
func accountX(t *testing.T) (*sql.DB, int64) {
	t.Helper()
	conn := testDB(t)
	uid := seedExportAccount(t, conn, "x@x.com", "A", "lbs", 0)
	// Kept documents are matched by their uid and counted nowhere (controllers/kept_test.go restores them).
	mustExec(t, conn, `DELETE FROM kept_documents`)
	mustExec(t, conn, `UPDATE exercise_tracking_overrides SET tracking_type = 'time'`)
	mustExec(t, conn, `UPDATE food_logs SET logged_at = '2026-03-01 12:00:00 +0000 UTC'`)
	w := mustExec(t, conn, `INSERT INTO workouts (user_id, name, started_at) VALUES (?, 'Second', '2026-03-02 10:00:00 +0000 UTC')`, uid)
	mustExec(t, conn, `INSERT INTO workout_exercises (workout_id, exercise_id) VALUES (?, (SELECT MIN(id) FROM exercises))`, w)
	mustExec(t, conn, `INSERT INTO food_logs (user_id, name, calories, logged_on, logged_at, meal) VALUES (?, 'Second food', 100, '2026-03-02', '2026-03-02 12:00:00 +0000 UTC', 'lunch')`, uid)
	mustExec(t, conn, `INSERT INTO weight_logs (user_id, weight, logged_on) VALUES (?, 179, '2026-03-02')`, uid)
	mustExec(t, conn, `INSERT INTO saved_foods (user_id, name) VALUES (?, 'Second saved')`, uid)
	return conn, uid
}

// editDeleteRename changes the account after its old export was taken.
func editDeleteRename(t *testing.T, conn *sql.DB, uid int64) {
	t.Helper()
	mustExec(t, conn, `UPDATE workouts SET name = 'Renamed' WHERE user_id = ? AND name = 'Second'`, uid)
	mustExec(t, conn, `UPDATE food_logs SET name = 'Edited food', calories = 999 WHERE user_id = ? AND name = 'food-A'`, uid)
	mustExec(t, conn, `DELETE FROM food_logs WHERE user_id = ? AND name = 'Second food'`, uid)
	mustExec(t, conn, `DELETE FROM saved_foods WHERE user_id = ? AND name = 'Second saved'`, uid)
	mustExec(t, conn, `DELETE FROM weight_logs WHERE user_id = ? AND logged_on = '2026-03-02'`, uid)
	mustExec(t, conn, `UPDATE weight_logs SET weight = 181 WHERE user_id = ?`, uid)
}

func assertNothingAdded(t *testing.T, conn *sql.DB, uid int64, name string, file []byte) {
	t.Helper()
	before := exportBytes(t, conn, uid)
	res := restore(t, conn, uid, file)
	for kind, c := range res.Counts {
		if c.Added != 0 {
			t.Errorf("%s: %s = %+v (%v)", name, kind, c, res.Refusals)
		}
	}
	if string(before) != string(exportBytes(t, conn, uid)) {
		t.Errorf("%s: the account changed", name)
	}
}

func TestOldExportThenEditsThenNewExportDoublesLosesAndRevivesNothing(t *testing.T) {
	t.Run("same account", func(t *testing.T) {
		conn, uid := accountX(t)
		oldFile := old(t, exportBytes(t, conn, uid))
		assertNothingAdded(t, conn, uid, "old, untouched", oldFile)
		editDeleteRename(t, conn, uid)
		newFile := exportBytes(t, conn, uid)
		assertNothingAdded(t, conn, uid, "new", newFile)
		assertNothingAdded(t, conn, uid, "old after edits", oldFile)
	})
	t.Run("another server", func(t *testing.T) {
		src, x := accountX(t)
		oldFile := old(t, exportBytes(t, src, x))
		// The origin, upgraded, exports again with its own ids before anything changes there.
		newFile := exportBytes(t, src, x)
		conn, uid := freshServer(t)
		restore(t, conn, uid, oldFile)
		editDeleteRename(t, conn, uid)
		assertNothingAdded(t, conn, uid, "new export of the origin", newFile)
		assertNothingAdded(t, conn, uid, "old again", oldFile)
	})
}

func TestRestoreNeverTakesADifferentRowForOneItHolds(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	loadedCatalogue(t, conn)
	w := func(id string, reps string) string {
		return `{"uid":"` + id + `","name":"Push","started_at":"2026-03-01T10:00:00Z","exercises":[{"exercise":{"name":"Bench"},"sets":[{"reps":` + reps + `,"weight":100}]}]}`
	}
	p := func(id, reps string) string {
		return `{"uid":"` + id + `","name":"Plan","created_at":"2026-03-01T10:00:00Z","days":[{"name":"A","exercises":[{"exercise":{"name":"Bench"},"sets":[{"target_reps":` + reps + `}]}]}]}`
	}
	file := func(workouts, programs string) []byte {
		return []byte(`{"schema_version":1,"workouts":[` + workouts + `],"programs":[` + programs + `]}`)
	}
	restore(t, conn, uid, file(w("u2", "8"), p("p2", "8")))
	// u1 differs from u2 and comes first in the file.
	res := restore(t, conn, uid, file(w("u1", "5")+","+w("u2", "8"), p("p1", "5")+","+p("p2", "8")))
	for _, kind := range []string{"workouts", "programs"} {
		if got := res.Counts[kind]; got.Added != 1 || got.Unchanged != 1 {
			t.Errorf("%s = %+v", kind, got)
		}
	}
	// Another id for the same content is the same workout.
	res = restore(t, conn, uid, file(w("u3", "5"), p("p3", "5")))
	if res.Counts["workouts"].Unchanged != 1 || res.Counts["programs"].Unchanged != 1 {
		t.Errorf("%+v %+v", res.Counts["workouts"], res.Counts["programs"])
	}
}

func TestOwnFoodsOfTwoServersDoNotCollide(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	file := func(name string) []byte {
		return []byte(`{"schema_version":1,"own_foods":[{"id":1,"name":"` + name + `","used_at":"2026-03-01T10:00:00Z"}]}`)
	}
	restore(t, conn, uid, file("Oats"))
	if res := restore(t, conn, uid, file("Soup")); res.Counts["own_foods"].Added != 1 {
		t.Errorf("%+v", res.Counts["own_foods"])
	}
}

func TestRestoreNeverAddsASecondWeighInForADay(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	w := func(id, weight string) string {
		return `{"uid":"` + id + `","weight":` + weight + `,"logged_on":"2026-03-01","logged_at":"2026-03-01T10:00:00Z"}`
	}
	restore(t, conn, uid, []byte(`{"schema_version":1,"weight_logs":[`+w("a", "100")+`]}`))
	file := []byte(`{"schema_version":1,"weight_logs":[` + w("a", "100") + `,` + w("b", "101") + `]}`)
	for range 2 {
		res := restore(t, conn, uid, file)
		if got := res.Counts["weight_logs"]; got.Added != 0 || got.Refused != 1 || got.Unchanged != 1 {
			t.Errorf("%+v", got)
		}
	}
}

func TestRestoreWaitsForTheCatalogue(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	for _, file := range []string{
		`"workouts":[{"name":"W","started_at":"2026-03-01T10:00:00Z","exercises":[{"exercise":{"name":"Squat","oedb_id":"o1"}}]}]`,
		`"programs":[{"name":"P","days":[{"exercises":[{"exercise":{"name":"Squat","slug":"squat"}}]}]}]`,
	} {
		_, err := NewRestoreStore(conn).Restore(uid, []byte(`{"schema_version":1,`+file+`,"saved_foods":[{"name":"x"}]}`), restoreNow, RestoreOptions{})
		if !errors.Is(err, ErrRestoreCatalogNotReady) {
			t.Errorf("err = %v", err)
		}
	}
	if n := tableCount(t, conn, `SELECT (SELECT COUNT(*) FROM exercises) + (SELECT COUNT(*) FROM saved_foods)`); n != 0 {
		t.Errorf("rows written: %d", n)
	}
}

// What a server holds it exports, and what it exports a restore takes.
func TestRestoreTakesWhatAServerCanStore(t *testing.T) {
	src := testDB(t)
	a := seedExportAccount(t, src, "a@x.com", "A", "lbs", 0)
	mustExec(t, src, `UPDATE exercise_tracking_overrides SET tracking_type = 'time'`)
	long := strings.Repeat("n", 30_000)
	mustExec(t, src, `UPDATE workouts SET name = ?, notes = ?, duration = 900000`, long, long)
	mustExec(t, src, `UPDATE food_logs SET servings = 150, image_url = ?, name = ?`, "https://x/"+strings.Repeat("u", 900), long)
	mustExec(t, src, `UPDATE weight_logs SET weight = 2500`)
	file := exportBytes(t, src, a)
	conn, uid := freshServer(t)
	res := restore(t, conn, uid, file)
	for kind, c := range res.Counts {
		if c.Refused != 0 {
			t.Errorf("%s = %+v (%v)", kind, c, res.Refusals)
		}
	}
}

func TestRestoreSurvivesDuplicateNames(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	mustExec(t, conn, `INSERT INTO exercises (name, owner_user_id, custom_uuid) VALUES ('Sled ', ?, 'held')`, uid)
	res := restore(t, conn, uid, []byte(`{"schema_version":1,
		"saved_foods":[{"uid":"a","name":"Oats","brand":"b"},{"uid":"b","name":"Oats","brand":"b"},{"uid":"c","name":"Oats","brand":"b","calories":5}],
		"own_foods":[{"uid":"d","name":"Oats","used_at":"2026-03-01T10:00:00Z"},{"uid":"e","name":"Oats","used_at":"2026-03-01T10:00:00Z"}],
		"custom_exercises":[{"custom_uuid":"1","name":"Yoke "},{"custom_uuid":"2","name":"yoke"},{"custom_uuid":"3","name":"Sled"}]}`))
	want := map[string]RestoreCount{
		"saved_foods":      {Added: 1, Unchanged: 1, Refused: 1},
		"own_foods":        {Added: 1, Unchanged: 1},
		"custom_exercises": {Added: 1, Unchanged: 2},
	}
	for kind, w := range want {
		if !reflect.DeepEqual(*res.Counts[kind], w) {
			t.Errorf("%s = %+v, want %+v", kind, res.Counts[kind], w)
		}
	}
	if len(res.Refusals) != 1 || res.Refusals[0].Reason != ReasonNameTaken {
		t.Errorf("%+v", res.Refusals)
	}
}

// A day the server does not know by id is not guessed by its place.
func TestRestoreDoesNotLinkAWorkoutToAnotherDay(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	program := func(day, name string) []byte {
		return []byte(`{"schema_version":1,"programs":[{"uid":"p","name":"P","created_at":"2026-03-01T10:00:00Z","days":[{"uid":"` + day + `","name":"` + name + `","order_index":0}]}],
			"workouts":[{"uid":"w` + day + `","name":"` + name + `","started_at":"2026-03-0` + map[string]string{"legs": "2", "pull": "3"}[day] + `T10:00:00Z","program_uid":"p","program_day_uid":"` + day + `"}]}`)
	}
	restore(t, conn, uid, program("legs", "Legs"))
	restore(t, conn, uid, program("pull", "Pull"))
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM workouts w JOIN program_days d ON d.id = w.program_day_id WHERE w.name != d.name`); n != 0 {
		t.Error("a workout was linked to another day")
	}
}

func TestRestoreCanBringBackWhatWasDeleted(t *testing.T) {
	for _, form := range []string{"new", "old"} {
		conn, uid := accountX(t)
		mustExec(t, conn, `UPDATE workouts SET client_id = '11111111-2222-4333-8444-555555555555', uid = '11111111-2222-4333-8444-555555555555' WHERE name = 'Second'`)
		file := exportBytes(t, conn, uid)
		if form == "old" {
			file = old(t, file)
		}
		rows := counts(t, conn, uid)
		for _, table := range []string{"workouts", "programs", "food_logs", "weight_logs", "saved_foods", "own_foods"} {
			mustExec(t, conn, `DELETE FROM `+table+` WHERE user_id = ?`, uid)
		}
		mustExec(t, conn, `INSERT INTO deleted_workout_client_ids (user_id, client_id) VALUES (?, '11111111-2222-4333-8444-555555555555')`, uid)
		if res := restore(t, conn, uid, file); res.Counts["workouts"].Deleted != 2 || res.Counts["food_logs"].Deleted != 2 {
			t.Errorf("%s default: %+v %+v", form, res.Counts["workouts"], res.Counts["food_logs"])
		}
		res, err := NewRestoreStore(conn).Restore(uid, file, restoreNow, RestoreOptions{BringBackDeleted: true})
		if err != nil {
			t.Fatal(err)
		}
		for kind, c := range res.Counts {
			if c.Deleted != 0 || c.Refused != 0 {
				t.Errorf("%s: %s = %+v (%v)", form, kind, c, res.Refusals)
			}
		}
		if got := counts(t, conn, uid); !reflect.DeepEqual(got, rows) {
			t.Errorf("%s: %v, want %v", form, got, rows)
		}
		if n := tableCount(t, conn, `SELECT (SELECT COUNT(*) FROM deleted_uids) + (SELECT COUNT(*) FROM deleted_workout_client_ids)`); n != 0 {
			t.Errorf("%s: %d deletion marks left", form, n)
		}
	}
}

func TestRestoreKeepsAMergeIntoTheCatalogue(t *testing.T) {
	src := testDB(t)
	a := restoreUser(t, src, "a@x.com")
	cat := mustExec(t, src, `INSERT INTO exercises (name, oedb_id) VALUES ('Catalog A', 'oedb-A')`)
	mustExec(t, src, `INSERT INTO exercises (name, owner_user_id, custom_uuid, archived_at, merged_into_id) VALUES ('Mine', ?, 'm', CURRENT_TIMESTAMP, ?)`, a, cat)
	file := exportBytes(t, src, a)
	conn, uid := freshServer(t)
	restore(t, conn, uid, file)
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM exercises m JOIN exercises c ON c.id = m.merged_into_id WHERE m.name = 'Mine' AND c.oedb_id = 'oedb-A'`); n != 1 {
		t.Error("the merge was lost")
	}
}

func TestRestoreHoldsSettingsToTheSameRules(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	restore(t, conn, uid, []byte(`{"schema_version":1,"settings":{"display_name":"  Sam  ","weight_unit":"stone","calorie_target":-1,"protein_target":140,
		"equipment":["none"],"timezone":"Mars/Base","goal":"","onboarded_at":"2026-01-02T03:04:05Z"}}`))
	var out map[string]any
	row := exportBytes(t, conn, uid)
	if err := json.Unmarshal(row, &out); err != nil {
		t.Fatal(err)
	}
	s := out["settings"].(map[string]any)
	if s["display_name"] != "Sam" || s["weight_unit"] != "lbs" || s["calorie_target"] != float64(2000) || s["protein_target"] != float64(140) ||
		s["timezone"] != "UTC" || len(s["equipment"].([]any)) != 0 || s["onboarded_at"] != "2026-01-02T03:04:05Z" {
		t.Errorf("settings = %v", s)
	}
}

// Many small values in little space: refused while it is read, before it costs memory.
func TestRestoreBoundsWhatOneFileCanExpandTo(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	sets := strings.TrimSuffix(strings.Repeat(`{},`, 5000), ",")
	w := `{"name":"W","started_at":"2026-03-01T10:00:00Z","exercises":[{"sets":[` + sets + `]}]}`
	file := `{"schema_version":1,"workouts":[` + strings.TrimSuffix(strings.Repeat(w+",", 70), ",") + `]}`
	if _, err := NewRestoreStore(conn).Restore(uid, []byte(file), restoreNow, RestoreOptions{}); !errors.Is(err, ErrRestoreTooComplex) {
		t.Errorf("err = %v", err)
	}
}

// Thousands of rows of one name and second must not be compared pair by pair.
func TestRestoreComparesEachHeldRowOnce(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	file := func(calories string, from int) []byte {
		rows := make([]string, 3000)
		for i := range rows {
			rows[i] = fmt.Sprintf(`{"id":%d,"name":"Egg","meal":"lunch","calories":%s,"logged_at":"2026-03-01T12:00:00Z","logged_on":"2026-03-01"}`, from+i, calories)
		}
		return []byte(`{"schema_version":1,"food_logs":[` + strings.Join(rows, ",") + `]}`)
	}
	restore(t, conn, uid, file("1", 1))
	start := time.Now()
	res := restore(t, conn, uid, file("2", 10_000))
	if took := time.Since(start); res.Counts["food_logs"].Added != 3000 || took > 15*time.Second {
		t.Errorf("%+v in %v", res.Counts["food_logs"], took)
	}
}
