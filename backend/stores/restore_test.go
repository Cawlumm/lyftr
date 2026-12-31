package stores

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"
)

var restoreNow = time.Date(2026, 3, 5, 12, 0, 0, 0, time.UTC)

func exportBytes(t *testing.T, conn *sql.DB, uid int64) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := NewExportStore(conn).WriteJSON(&buf, uid, ExportMeta{AppVersion: "v-test", Now: restoreNow}); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func restore(t *testing.T, conn *sql.DB, uid int64, file []byte) RestoreResult {
	t.Helper()
	res, err := NewRestoreStore(conn).Restore(uid, file, restoreNow, RestoreOptions{})
	if err != nil {
		t.Fatalf("restore: %v", err)
	}
	return res
}

func restoreUser(t *testing.T, conn *sql.DB, email string) int64 {
	t.Helper()
	return mustExec(t, conn, `INSERT INTO users (email, password_hash) VALUES (?, 'hash-`+email+`')`, email)
}

// loadedCatalogue is a server whose catalogue has arrived, holding nothing the file names.
func loadedCatalogue(t *testing.T, conn *sql.DB) {
	t.Helper()
	mustExec(t, conn, `INSERT INTO exercises (name) VALUES ('Some catalogue exercise')`)
}

// sourceFile is a whole account, with what the plain export seed leaves at defaults.
func sourceFile(t *testing.T) []byte {
	t.Helper()
	conn := testDB(t)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "kg", -300)
	mustExec(t, conn, `UPDATE exercise_tracking_overrides SET tracking_type = 'time'`)
	mustExec(t, conn, `UPDATE workouts SET program_id = (SELECT id FROM programs), program_day_id = (SELECT id FROM program_days)`)
	mustExec(t, conn, `UPDATE weight_logs SET logged_at = '2026-03-01 04:00:00 +0000 UTC'`)
	mustExec(t, conn, `UPDATE food_logs SET logged_at = '2026-03-01 12:00:00 +0000 UTC', tz_offset_minutes = -300`)
	return exportBytes(t, conn, uid)
}

// freshServer is another server that knows the same catalogue row and nothing else.
func freshServer(t *testing.T) (*sql.DB, int64) {
	t.Helper()
	conn := testDB(t)
	// Ids differ from the source's on purpose.
	mustExec(t, conn, `INSERT INTO exercises (name) VALUES ('Filler 1'), ('Filler 2'), ('Filler 3')`)
	mustExec(t, conn, `INSERT INTO exercises (name, oedb_id, slug) VALUES ('Catalog A', 'oedb-A', 'slug-A')`)
	return conn, restoreUser(t, conn, "b@x.com")
}

// sameDoc strips what only means something to one server.
func sameDoc(t *testing.T, raw []byte) map[string]any {
	t.Helper()
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	var strip func(any)
	strip = func(v any) {
		switch x := v.(type) {
		case map[string]any:
			for _, k := range []string{"id", "program_id", "program_day_id", "client_id"} {
				delete(x, k)
			}
			for _, c := range x {
				strip(c)
			}
		case []any:
			for _, c := range x {
				strip(c)
			}
		}
	}
	strip(doc)
	// What phones keep in step through a server is theirs to send again, not the file's to bring.
	delete(doc, "phone_documents")
	return doc
}

func counts(t *testing.T, conn *sql.DB, uid int64) map[string]int {
	t.Helper()
	out := map[string]int{}
	for _, table := range []string{"workouts", "programs", "weight_logs", "food_logs", "saved_foods", "own_foods"} {
		out[table] = tableCount(t, conn, `SELECT COUNT(*) FROM `+table+` WHERE user_id = ?`, uid)
	}
	out["exercises"] = tableCount(t, conn, `SELECT COUNT(*) FROM exercises`)
	out["sets"] = tableCount(t, conn, `SELECT COUNT(*) FROM sets`)
	out["program_sets"] = tableCount(t, conn, `SELECT COUNT(*) FROM program_sets`)
	return out
}

func TestRestoreFillsAnEmptyAccountWithTheSameDocument(t *testing.T) {
	file := sourceFile(t)
	conn, uid := freshServer(t)
	res := restore(t, conn, uid, file)

	for kind, n := range map[string]int{"workouts": 1, "programs": 1, "weight_logs": 1, "food_logs": 1,
		"saved_foods": 1, "own_foods": 1, "custom_exercises": 1, "tracking_overrides": 1} {
		if got := res.Counts[kind]; got.Added != n || got.Refused != 0 {
			t.Errorf("%s = %+v, want %d added (%v)", kind, got, n, res.Refusals)
		}
	}
	if res.Settings != SettingsApplied || res.CreatedExercises != 0 {
		t.Errorf("settings %q created %d", res.Settings, res.CreatedExercises)
	}
	got, want := sameDoc(t, exportBytes(t, conn, uid)), sameDoc(t, file)
	if !reflect.DeepEqual(got, want) {
		g, _ := json.Marshal(got)
		w, _ := json.Marshal(want)
		t.Errorf("export after restore differs\n got %s\nwant %s", g, w)
	}
}

func TestRestoreTwiceChangesNothing(t *testing.T) {
	file := sourceFile(t)
	conn, uid := freshServer(t)
	restore(t, conn, uid, file)
	before, rows := exportBytes(t, conn, uid), counts(t, conn, uid)

	res := restore(t, conn, uid, file)
	for kind, c := range res.Counts {
		if c.Added != 0 || c.Refused != 0 || c.Deleted != 0 {
			t.Errorf("second %s = %+v (%v)", kind, c, res.Refusals)
		}
	}
	if res.Counts["workouts"].Unchanged != 1 || res.Settings != SettingsKept {
		t.Errorf("second = %+v %q", res.Counts["workouts"], res.Settings)
	}
	if !bytes.Equal(before, exportBytes(t, conn, uid)) || !reflect.DeepEqual(rows, counts(t, conn, uid)) {
		t.Error("a second restore changed the account")
	}
}

// Restoring into the account the file came from adds nothing, with or without uids in it.
func TestRestoreIntoTheSourceAccountAddsNothing(t *testing.T) {
	conn := testDB(t)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "lbs", 0)
	mustExec(t, conn, `UPDATE exercise_tracking_overrides SET tracking_type = 'time'`)
	file := exportBytes(t, conn, uid)
	for name, f := range map[string][]byte{"with uids": file, "old export": withoutKeys(t, file, "uid", "program_uid", "program_day_uid", "made_by")} {
		rows := counts(t, conn, uid)
		res := restore(t, conn, uid, f)
		for kind, c := range res.Counts {
			if c.Added != 0 || c.Refused != 0 {
				t.Errorf("%s: %s = %+v (%v)", name, kind, c, res.Refusals)
			}
		}
		if !reflect.DeepEqual(rows, counts(t, conn, uid)) {
			t.Errorf("%s: rows changed", name)
		}
	}
}

func withoutKeys(t *testing.T, raw []byte, keys ...string) []byte {
	t.Helper()
	var doc any
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	var strip func(any)
	strip = func(v any) {
		switch x := v.(type) {
		case map[string]any:
			for _, k := range keys {
				delete(x, k)
			}
			for _, c := range x {
				strip(c)
			}
		case []any:
			for _, c := range x {
				strip(c)
			}
		}
	}
	strip(doc)
	out, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestRestoreReadsAnExportWithoutUids(t *testing.T) {
	file := withoutKeys(t, sourceFile(t), "uid", "program_uid", "program_day_uid", "made_by")
	conn, uid := freshServer(t)
	res := restore(t, conn, uid, file)
	if res.Counts["workouts"].Added != 1 || res.Counts["food_logs"].Added != 1 {
		t.Fatalf("%+v %v", res.Counts, res.Refusals)
	}
	// The program link survives through the old numeric ids.
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM workouts w JOIN programs p ON p.id = w.program_id
		JOIN program_days d ON d.id = w.program_day_id WHERE w.user_id = ?`, uid); n != 1 {
		t.Error("workout lost its program")
	}
	res = restore(t, conn, uid, file)
	for kind, c := range res.Counts {
		if c.Added != 0 {
			t.Errorf("second %s = %+v", kind, c)
		}
	}
}

func TestRestoreKeepsWhatIsThere(t *testing.T) {
	file := sourceFile(t)
	conn, uid := freshServer(t)
	restore(t, conn, uid, file)
	mustExec(t, conn, `UPDATE workouts SET name = 'Renamed here'`)
	mustExec(t, conn, `UPDATE user_settings SET weight_unit = 'lbs'`)
	mustExec(t, conn, `INSERT INTO workouts (user_id, name, started_at) VALUES (?, 'Only here', '2026-03-04 10:00:00 +0000 UTC')`, uid)
	// Another weigh-in on the same day, under a different uid: the server's stays.
	mustExec(t, conn, `UPDATE weight_logs SET uid = 'mine', weight = 170, client_id = NULL`)

	res := restore(t, conn, uid, file)
	if got := res.Counts["weight_logs"]; got.Refused != 1 || got.Added != 0 {
		t.Errorf("weight = %+v", got)
	}
	if len(res.Refusals) != 1 || res.Refusals[0].Reason != ReasonDayTaken || res.Refusals[0].Kind != "weight_logs" || res.Refusals[0].UID == "" {
		t.Errorf("refusals = %+v", res.Refusals)
	}
	if res.Settings != SettingsKept {
		t.Errorf("settings = %q", res.Settings)
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM workouts WHERE user_id = ? AND name IN ('Renamed here', 'Only here')`, uid); n != 2 {
		t.Error("a workout was overwritten or removed")
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM weight_logs WHERE weight = 170`); n != 1 {
		t.Error("weigh-in overwritten")
	}
}

func TestRestoreLeavesWhatWasDeletedDeleted(t *testing.T) {
	file := sourceFile(t)
	conn, uid := freshServer(t)
	restore(t, conn, uid, file)
	for _, table := range []string{"workouts", "programs", "food_logs", "weight_logs", "saved_foods", "own_foods"} {
		mustExec(t, conn, `DELETE FROM `+table+` WHERE user_id = ?`, uid)
	}
	res := restore(t, conn, uid, file)
	for _, kind := range []string{"workouts", "programs", "food_logs", "weight_logs", "saved_foods", "own_foods"} {
		if got := res.Counts[kind]; got.Deleted != 1 || got.Added != 0 {
			t.Errorf("%s = %+v", kind, got)
		}
	}
}

// Every uid, custom exercise id and row id in the file is somebody else's: the file is restored
// into the caller's account and the other account does not change.
func TestRestoreNeverTouchesAnotherAccount(t *testing.T) {
	conn := testDB(t)
	a := seedExportAccount(t, conn, "a@x.com", "A", "lbs", 0)
	mustExec(t, conn, `UPDATE exercise_tracking_overrides SET tracking_type = 'time'`)
	b := restoreUser(t, conn, "b@x.com")
	before := exportBytes(t, conn, a)

	var doc map[string]any
	if err := json.Unmarshal(before, &doc); err != nil {
		t.Fatal(err)
	}
	doc["user_id"] = a
	doc["is_admin"] = true
	doc["password_hash"] = "stolen"
	doc["server_settings"] = map[string]any{"registration": "open"}
	for _, key := range []string{"settings", "weight_logs"} {
		m, ok := doc[key].(map[string]any)
		if !ok {
			m = doc[key].([]any)[0].(map[string]any)
		}
		m["user_id"] = a
		m["is_admin"] = true
		m["password_hash"] = "stolen"
	}
	file, _ := json.Marshal(doc)

	res := restore(t, conn, b, file)
	if res.Counts["workouts"].Added != 1 || res.Counts["custom_exercises"].Added != 1 {
		t.Fatalf("%+v %v", res.Counts, res.Refusals)
	}
	if !bytes.Equal(before, exportBytes(t, conn, a)) {
		t.Error("the other account changed")
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM users WHERE is_admin = 1 OR password_hash = 'stolen'`); n != 0 {
		t.Error("account fields were taken from the file")
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id
		JOIN exercises e ON e.id = we.exercise_id WHERE w.user_id = ? AND e.owner_user_id IS NOT NULL AND e.owner_user_id != ?`, b, b); n != 0 {
		t.Error("a workout points at another account's exercise")
	}
	again := restore(t, conn, b, file)
	if again.Counts["custom_exercises"].Added != 0 || again.Counts["workouts"].Added != 0 {
		t.Errorf("second = %+v", again.Counts)
	}
}

func TestRestoreMatchesExercisesByCatalogueIDThenSlugElseMakesThemTheirOwn(t *testing.T) {
	conn := testDB(t)
	byID := mustExec(t, conn, `INSERT INTO exercises (name, oedb_id, slug) VALUES ('Renamed', 'o1', 'other')`)
	bySlug := mustExec(t, conn, `INSERT INTO exercises (name, slug) VALUES ('Slugged', 's2')`)
	uid := restoreUser(t, conn, "a@x.com")
	catalogue := func() string {
		rows, err := conn.Query(`SELECT id, name, COALESCE(oedb_id,''), COALESCE(slug,''), tracking_type FROM exercises WHERE owner_user_id IS NULL ORDER BY id`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var b strings.Builder
		for rows.Next() {
			var id int
			var n, o, s, tt string
			if err := rows.Scan(&id, &n, &o, &s, &tt); err != nil {
				t.Fatal(err)
			}
			fmt.Fprintln(&b, id, n, o, s, tt)
		}
		return b.String()
	}
	before := catalogue()
	file := []byte(`{"schema_version":1,"workouts":[{"uid":"w1","name":"W","started_at":"2026-03-01T10:00:00Z","exercises":[
		{"exercise":{"id":1,"name":"A","oedb_id":"o1","slug":"nope"},"order_index":0,"sets":[{"set_number":1,"reps":5,"weight":100}]},
		{"exercise":{"id":2,"name":"B","oedb_id":"gone","slug":"s2"},"order_index":1,"sets":[]},
		{"exercise":{"id":3,"name":"Sled Drag","oedb_id":"o9","slug":"sled-drag"},"order_index":2,"sets":[{"set_number":1,"distance":40,"duration":60}]}]}]}`)
	res := restore(t, conn, uid, file)
	if res.Counts["workouts"].Added != 1 || res.CreatedExercises != 1 {
		t.Fatalf("%+v %v", res, res.Refusals)
	}
	var ids []int64
	rows, err := conn.Query(`SELECT exercise_id FROM workout_exercises ORDER BY order_index`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, id)
	}
	rows.Close()
	if len(ids) != 3 || ids[0] != byID || ids[1] != bySlug {
		t.Errorf("ids = %v", ids)
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM exercises WHERE owner_user_id = ? AND name = 'Sled Drag' AND tracking_type = 'distance_time'`, uid); n != 1 {
		t.Error("unknown exercise did not become the person's own")
	}
	if catalogue() != before {
		t.Error("the catalogue changed")
	}
}

func TestRestoreKeepsEachRowsDayAndOffset(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	mustExec(t, conn, `INSERT INTO user_settings (user_id, timezone) VALUES (?, 'Asia/Tokyo')`, uid)
	mustExec(t, conn, `INSERT INTO weight_logs (user_id, weight, logged_on) VALUES (?, 1, '2020-01-01')`, uid)
	restore(t, conn, uid, []byte(`{"schema_version":1,
		"workouts":[{"uid":"w","name":"W","started_at":"2026-03-01T02:30:00Z","tz_offset_minutes":null,"duration":61,"exercises":[]},
			{"uid":"w2","name":"W2","started_at":"2026-03-01T02:30:00Z","tz_offset_minutes":-600,"exercises":[]}],
		"food_logs":[{"uid":"f","name":"Egg","meal":"snacks","logged_at":"2026-03-01T23:00:00Z","logged_on":"2026-02-28","tz_offset_minutes":-720,"servings":1}],
		"weight_logs":[{"uid":"g","weight":180.25,"logged_at":"2026-03-02T23:00:00Z","logged_on":"2026-03-04"}]}`))
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM workouts WHERE uid = 'w' AND tz_offset_minutes IS NULL AND duration = 61`); n != 1 {
		t.Error("a missing offset was made up")
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM workouts WHERE uid = 'w2' AND tz_offset_minutes = -600`); n != 1 {
		t.Error("offset lost")
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM food_logs WHERE logged_on = '2026-02-28' AND tz_offset_minutes = -720`); n != 1 {
		t.Error("food day lost")
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM weight_logs WHERE logged_on = '2026-03-04' AND weight = 180.25`); n != 1 {
		t.Error("weigh-in day lost")
	}
}

func TestRestoreRefusesBadRowsAndKeepsTheRest(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	loadedCatalogue(t, conn)
	w := func(uid, fields, set string) string {
		if set == "" {
			set = `{"reps":1}`
		}
		return `{"uid":"` + uid + `","name":"W","started_at":"2026-03-01T10:00:00Z",` + fields + `"exercises":[{"exercise":{"name":"X"},"sets":[` + set + `]}]}`
	}
	many := strings.TrimSuffix(strings.Repeat(`{"reps":1},`, 5001), ",")
	workouts := []string{
		w("good", "", ""),
		w("huge-weight", "", `{"weight":1e12}`),
		w("inf", "", `{"weight":1e999}`),
		w("type", "", `{"reps":"ten"}`),
		w("offset", `"tz_offset_minutes":100000,`, ""),
		w("too-many", "", many),
		`{"uid":"far","name":"W","started_at":"9999-01-01T00:00:00Z","exercises":[]}`,
		`{"uid":"old","name":"W","started_at":"1001-01-01T00:00:00Z","exercises":[]}`,
		`{"uid":"noname","name":"","started_at":"2026-03-01T10:00:00Z","exercises":[]}`,
		`42`,
	}
	file := `{"schema_version":1,"workouts":[` + strings.Join(workouts, ",") + `],
		"weight_logs":[{"uid":"a","weight":-4,"logged_on":"2026-03-01","logged_at":"2026-03-01T00:00:00Z"},{"uid":"b","weight":100,"logged_on":"9999-99-99","logged_at":"2026-03-01T00:00:00Z"}],
		"food_logs":[{"uid":"c","name":"F","meal":"brunch","logged_on":"2026-03-01","logged_at":"2026-03-01T00:00:00Z"},{"uid":"d","name":"F","meal":"lunch","calories":1e30,"logged_on":"2026-03-01","logged_at":"2026-03-01T00:00:00Z"}],
		"saved_foods":[{"uid":"e","name":"F","calories":1e30}],
		"programs":[{"uid":"p","name":"P","days":[{"exercises":[{"exercise":{"name":"X"},"sets":[{"target_weight":1e12}]}]}]}]}`
	res := restore(t, conn, uid, []byte(file))
	if got := res.Counts["workouts"]; got.Added != 1 || got.Refused != len(workouts)-1 {
		t.Errorf("workouts = %+v %v", got, res.Refusals)
	}
	for kind, n := range map[string]int{"weight_logs": 2, "food_logs": 2, "saved_foods": 1, "programs": 1} {
		if got := res.Counts[kind]; got.Refused != n || got.Added != 0 {
			t.Errorf("%s = %+v", kind, got)
		}
	}
	for _, r := range res.Refusals {
		if r.Reason == "" || r.Kind == "" {
			t.Errorf("refusal without a reason: %+v", r)
		}
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM sets`); n != 1 {
		t.Errorf("sets = %d", n)
	}
}

func TestRestoreWritesNegativeNumbersAsZeroAndSaysSo(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	loadedCatalogue(t, conn)
	file := []byte(`{"schema_version":1,
		"workouts":[
			{"uid":"neg","name":"W","started_at":"2026-03-01T10:00:00Z","duration":-1,"exercises":[{"exercise":{"name":"X"},"order_index":-1,"rest_seconds":-9,
				"sets":[{"set_number":-1,"reps":-5,"weight":-20,"duration":-2,"distance":-3,"rpe":-4}]}]},
			{"uid":"fine","name":"W","started_at":"2026-03-02T10:00:00Z","exercises":[{"exercise":{"name":"X"},"sets":[{"reps":1}]}]}],
		"programs":[{"uid":"p","name":"P","days":[{"order_index":-1,"exercises":[{"exercise":{"name":"X"},"rest_seconds":-1,
			"sets":[{"target_reps":-1,"target_weight":-1,"target_duration":-1,"target_distance":-1,"suggested_weight":-1,"suggested_reps":-1}]}]}]}],
		"food_logs":[{"uid":"f","name":"F","meal":"lunch","calories":-3,"logged_on":"2026-03-01","logged_at":"2026-03-01T00:00:00Z"}],
		"saved_foods":[{"uid":"s","name":"F","protein":-1}],
		"own_foods":[{"uid":"o","name":"F","fat":-1,"used_at":"2026-03-01T00:00:00Z"}]}`)
	res := restore(t, conn, uid, file)
	for kind, want := range map[string]RestoreCount{"workouts": {Added: 2, Zeroed: 1}, "programs": {Added: 1, Zeroed: 1},
		"food_logs": {Added: 1, Zeroed: 1}, "saved_foods": {Added: 1, Zeroed: 1}, "own_foods": {Added: 1, Zeroed: 1}} {
		if got := *res.Counts[kind]; got != want {
			t.Errorf("%s = %+v, want %+v (%v)", kind, got, want, res.Refusals)
		}
	}
	for _, q := range []string{
		`SELECT COUNT(*) FROM workouts WHERE duration < 0`,
		`SELECT COUNT(*) FROM workout_exercises WHERE order_index < 0 OR rest_seconds < 0`,
		`SELECT COUNT(*) FROM sets WHERE set_number < 0 OR reps < 0 OR weight < 0 OR duration < 0 OR distance < 0 OR rpe < 0`,
		`SELECT COUNT(*) FROM program_days WHERE order_index < 0`,
		`SELECT COUNT(*) FROM program_exercises WHERE rest_seconds < 0`,
		`SELECT COUNT(*) FROM program_sets WHERE target_reps < 0 OR target_weight < 0 OR target_duration < 0 OR target_distance < 0 OR suggested_weight < 0 OR suggested_reps < 0`,
		`SELECT COUNT(*) FROM food_logs WHERE calories < 0`,
		`SELECT COUNT(*) FROM saved_foods WHERE protein < 0`,
		`SELECT COUNT(*) FROM own_foods WHERE fat < 0`,
	} {
		if n := tableCount(t, conn, q); n != 0 {
			t.Errorf("%s = %d", q, n)
		}
	}
	before := counts(t, conn, uid)
	for kind, c := range restore(t, conn, uid, file).Counts {
		if c.Added != 0 || c.Zeroed != 0 || c.Refused != 0 {
			t.Errorf("second %s = %+v", kind, c)
		}
	}
	if got := counts(t, conn, uid); !reflect.DeepEqual(before, got) {
		t.Errorf("second run changed rows: %v, was %v", got, before)
	}
}

func TestRestoreRefusesAFileItCannotRead(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	arr := func(key string, n int) string {
		return `{"schema_version":1,"` + key + `":[` + strings.TrimSuffix(strings.Repeat(`{},`, n), ",") + `]}`
	}
	for name, tc := range map[string]struct {
		file string
		want error
	}{
		"not an export":    {`{"hello":1}`, ErrRestoreNotExport},
		"newer version":    {`{"schema_version":2}`, ErrRestoreNotExport},
		"version as text":  {`{"schema_version":"1"}`, ErrRestoreNotExport},
		"other units":      {`{"schema_version":1,"units":{"weight":"kg","distance":"m","duration":"s"}}`, ErrRestoreNotExport},
		"million rows":     {arr("weight_logs", 1_000_000), ErrRestoreTooComplex},
		"too many customs": {arr("custom_exercises", 5000), ErrRestoreTooComplex},
	} {
		if _, err := NewRestoreStore(conn).Restore(uid, []byte(tc.file), restoreNow, RestoreOptions{}); !errors.Is(err, tc.want) {
			t.Errorf("%s: %v, want %v", name, err, tc.want)
		}
	}
	for name, file := range map[string]string{
		"array": `[]`, "text": `hello`, "cut off": `{"schema_version":1,"workouts":[`,
		"list is not a list": `{"schema_version":1,"workouts":{}}`, "two documents": `{"schema_version":1}{}`,
		"deep": `{"schema_version":1,"x":` + strings.Repeat("[", 1_000_000),
	} {
		if _, err := NewRestoreStore(conn).Restore(uid, []byte(file), restoreNow, RestoreOptions{}); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM weight_logs`); n != 0 {
		t.Errorf("rows written: %d", n)
	}
}

func TestRestoreIsAllOrNothing(t *testing.T) {
	file := sourceFile(t)
	conn, uid := freshServer(t)
	mustExec(t, conn, `CREATE TRIGGER boom BEFORE INSERT ON own_foods BEGIN SELECT RAISE(ABORT, 'disk full'); END`)
	before := counts(t, conn, uid)
	if _, err := NewRestoreStore(conn).Restore(uid, file, restoreNow, RestoreOptions{}); err == nil {
		t.Fatal("no error")
	}
	if got := counts(t, conn, uid); !reflect.DeepEqual(before, got) {
		t.Errorf("half a restore was kept: %v", got)
	}
}

func TestRestoreStagesNoSuggestion(t *testing.T) {
	file := sourceFile(t)
	conn, uid := freshServer(t)
	restore(t, conn, uid, file)
	// The file held one staged suggestion; restoring it made no other.
	if n := tableCount(t, conn, `SELECT COUNT(*) FROM program_sets WHERE suggested_reps IS NOT NULL`); n != 1 {
		t.Errorf("suggestions = %d", n)
	}
}

func TestExportCarriesUidsForEveryDocument(t *testing.T) {
	conn := testDB(t)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "lbs", 0)
	mustExec(t, conn, `UPDATE workouts SET program_id = (SELECT id FROM programs), program_day_id = (SELECT id FROM program_days)`)
	doc, _ := exportJSON(t, NewExportStore(conn), uid)
	if doc["made_by"] != "server" {
		t.Errorf("made_by = %v", doc["made_by"])
	}
	seen := map[string]bool{}
	for _, path := range []string{"workouts[]", "workouts[].exercises[]", "workouts[].exercises[].sets[]", "programs[]", "programs[].days[]",
		"programs[].days[].exercises[]", "programs[].days[].exercises[].sets[]", "weight_logs[]", "food_logs[]", "saved_foods[]", "own_foods[]"} {
		got := walk(doc, path)
		if len(got) == 0 {
			t.Fatalf("nothing at %s", path)
		}
		for _, row := range got {
			id, _ := row.(map[string]any)["uid"].(string)
			if len(id) != 36 || seen[id] {
				t.Errorf("%s uid = %q", path, id)
			}
			seen[id] = true
		}
	}
	w := walk(doc, "workouts[]")[0].(map[string]any)
	if w["program_uid"] != walk(doc, "programs[]")[0].(map[string]any)["uid"] || w["program_day_uid"] != walk(doc, "programs[].days[]")[0].(map[string]any)["uid"] {
		t.Errorf("program links = %v %v", w["program_uid"], w["program_day_uid"])
	}
}

func TestRestoreCanMeetAnArchivedStandInAgain(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "a@x.com")
	loadedCatalogue(t, conn)
	file := func(w, at string) []byte {
		return []byte(`{"schema_version":1,"workouts":[{"uid":"` + w + `","name":"W","started_at":"` + at + `","exercises":[{"exercise":{"name":"Yoke"},"sets":[{"reps":1}]}]}]}`)
	}
	restore(t, conn, uid, file("one", "2026-03-01T10:00:00Z"))
	mustExec(t, conn, `UPDATE exercises SET archived_at = CURRENT_TIMESTAMP`)
	res := restore(t, conn, uid, file("two", "2026-03-02T10:00:00Z"))
	if res.Counts["workouts"].Added != 1 || res.CreatedExercises != 0 {
		t.Errorf("%+v %v", res.Counts["workouts"], res.Refusals)
	}
}

// Five years of hard training: the whole file goes in at once, in a time a request can wait.
func TestRestoreALargeAccount(t *testing.T) {
	src := testDB(t)
	a := seedExportAccount(t, src, "a@x.com", "A", "lbs", 0)
	mustExec(t, src, `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 3000)
		INSERT INTO workouts (user_id, name, started_at) SELECT ?, 'W' || i, datetime('2020-01-01', '+' || i || ' hours') || ' +0000 UTC' FROM n`, a)
	mustExec(t, src, `INSERT INTO workout_exercises (workout_id, exercise_id) SELECT id, (SELECT MIN(id) FROM exercises) FROM workouts WHERE name LIKE 'W%'`)
	mustExec(t, src, `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 20)
		INSERT INTO sets (workout_exercise_id, set_number, reps, weight) SELECT we.id, n.i, 5, 100 FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id, n WHERE w.name LIKE 'W%'`)
	file := exportBytes(t, src, a)

	conn, uid := freshServer(t)
	start := time.Now()
	res := restore(t, conn, uid, file)
	t.Logf("%d bytes, 60,000 sets: restored in %v", len(file), time.Since(start))
	if len(file) > 20<<20 || res.Counts["workouts"].Added != 3001 {
		t.Fatalf("%d bytes, %+v", len(file), res.Counts["workouts"])
	}
	start = time.Now()
	res = restore(t, conn, uid, file)
	t.Logf("again in %v", time.Since(start))
	if res.Counts["workouts"].Unchanged != 3001 || res.Counts["workouts"].Added != 0 {
		t.Errorf("%+v", res.Counts["workouts"])
	}
}

// A phone keeps a first weight with the workout that lifted it, not in the program: a restore writes
// the earliest one in.
func TestRestoreWritesAPhonesFirstWeights(t *testing.T) {
	conn := testDB(t)
	uid := restoreUser(t, conn, "first@example.com")
	loadedCatalogue(t, conn)
	offer := func(at, set string, weight float64, from bool) string {
		mark := ""
		if from {
			mark = `,"from":{"exercise":"x","nth":0,"pos":0}`
		}
		return fmt.Sprintf(`{"set":"%s","at":"%s","weight":%g,"reps":6%s}`, set, at, weight, mark)
	}
	set := func(uid, extra string) string {
		return `{"uid":"` + uid + `","target_reps":8,"target_weight":0` + extra + `}`
	}
	const a, b, c = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"
	file := `{"schema_version":1,"made_by":"phone","units":{"weight":"lb","distance":"m","duration":"s"},
		"programs":[{"uid":"p","name":"P","days":[{"name":"A","exercises":[{"exercise":{"name":"X"},"sets":[` +
		set(a, "") + `,` + set(b, `,"weight_cleared":true`) + `,` + set(c, "") + `]}]}]}],
		"workouts":[{"uid":"w2","name":"W","started_at":"2026-03-02T12:00:00Z","offers":[` +
		offer("2026-03-02T12:00:00Z", a, 55, true) + `],"exercises":[]},
		{"uid":"w1","name":"W","started_at":"2026-03-01T12:00:00Z","offers":[` +
		offer("2026-03-01T12:00:00Z", a, 50, true) + `,` + offer("2026-03-01T12:00:00Z", b, 40, true) + `,` +
		offer("2026-03-01T12:00:00Z", c, 30, false) + `],"exercises":[]}]}`
	restore(t, conn, uid, []byte(file))
	var got string
	if err := conn.QueryRow(`SELECT group_concat(target_weight || '/' || weight_cleared, ' ') FROM
		(SELECT target_weight, weight_cleared FROM program_sets ORDER BY set_number, id)`).Scan(&got); err != nil {
		t.Fatal(err)
	}
	if want := "50.0/0 0.0/1 0.0/0"; got != want {
		t.Errorf("restored sets %s, want %s", got, want)
	}
}

// An export from before distance_unit, restored into a fresh account, leaves distance unpicked
// so a kg account still reads kilometres.
func TestRestoreOlderExportLeavesDistanceFollowingWeight(t *testing.T) {
	file := []byte(`{"schema_version":1,"exported_at":"2026-03-01T00:00:00Z","settings":{"weight_unit":"kg","timezone":"UTC"}}`)
	other, otherUID := freshServer(t)
	if res := restore(t, other, otherUID, file); res.Settings != SettingsApplied {
		t.Fatalf("settings = %q", res.Settings)
	}
	var weight, stored string
	if err := other.QueryRow(`SELECT weight_unit, distance_unit FROM user_settings WHERE user_id = ?`, otherUID).Scan(&weight, &stored); err != nil {
		t.Fatal(err)
	}
	if weight != "kg" || stored != "" {
		t.Fatalf("restored weight %q distance %q, want kg and empty", weight, stored)
	}
	got, err := NewUserStore(other).GetSettings(otherUID)
	if err != nil {
		t.Fatal(err)
	}
	if got.DistanceUnit != "km" {
		t.Fatalf("read distance_unit = %q, want km", got.DistanceUnit)
	}
}

// weight_hidden is in the export and a restore takes it: an account that hid weight keeps it hidden
// on a server restored from its file.
func TestRestoreCarriesWeightHidden(t *testing.T) {
	conn := testDB(t)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "kg", -300)
	mustExec(t, conn, `UPDATE user_settings SET weight_hidden = 1 WHERE user_id = ?`, uid)
	file := exportBytes(t, conn, uid)
	var doc map[string]any
	if err := json.Unmarshal(file, &doc); err != nil {
		t.Fatal(err)
	}
	if doc["settings"].(map[string]any)["weight_hidden"] != true {
		t.Fatalf("export settings weight_hidden = %v", doc["settings"].(map[string]any)["weight_hidden"])
	}

	other, otherUID := freshServer(t)
	if res := restore(t, other, otherUID, file); res.Settings != SettingsApplied {
		t.Fatalf("settings = %q", res.Settings)
	}
	var hidden int
	if err := other.QueryRow(`SELECT weight_hidden FROM user_settings WHERE user_id = ?`, otherUID).Scan(&hidden); err != nil || hidden != 1 {
		t.Fatalf("restored weight_hidden = %d (%v), want 1", hidden, err)
	}
}
