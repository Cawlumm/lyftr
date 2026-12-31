package controllers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/gin-gonic/gin"
)

func fixture(t *testing.T, name string) []byte {
	t.Helper()
	b, err := os.ReadFile("../importer/testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// postImport sends file (nil omits the part) and options (nil omits the field) to the preview
// or import handler as one user.
func postImport(t *testing.T, uid int64, preview bool, file []byte, options any) (int, map[string]any) {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	if file != nil {
		fw, _ := mw.CreateFormFile("file", "export.csv")
		fw.Write(file)
	}
	if options != nil {
		raw, ok := options.(string)
		if !ok {
			b, _ := json.Marshal(options)
			raw = string(b)
		}
		mw.WriteField("options", raw)
	}
	mw.Close()
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request, _ = http.NewRequest(http.MethodPost, "/api/v1/import", &body)
	c.Request.Header.Set("Content-Type", mw.FormDataContentType())
	c.Set("user_id", uid)
	if preview {
		th.PreviewImport(c)
	} else {
		th.ImportWorkouts(c)
	}
	return w.Code, decodeResponse(t, w)
}

func seedCatalog(t *testing.T, slugs ...string) map[string]int64 {
	t.Helper()
	ids := map[string]int64{}
	for _, s := range slugs {
		res, err := db.DB.Exec(`INSERT INTO exercises (name, slug, muscle_group, category, equipment) VALUES (?, ?, 'chest', 'strength', 'barbell')`,
			strings.ReplaceAll(s, "-", " "), s)
		if err != nil {
			t.Fatal(err)
		}
		ids[s], _ = res.LastInsertId()
	}
	return ids
}

func importOtherUser(t *testing.T) int64 {
	t.Helper()
	res, err := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES ('other@example.com', 'x')`)
	if err != nil {
		t.Fatal(err)
	}
	id, _ := res.LastInsertId()
	return id
}

func count(t *testing.T, q string, args ...any) int {
	t.Helper()
	var n int
	if err := db.DB.QueryRow(q, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func importDataOf(body map[string]any) map[string]any {
	d, _ := body["data"].(map[string]any)
	return d
}

func TestImportPreview_SetRows(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ids := seedCatalog(t, "barbell-bench-press-medium-grip", "plank")

	code, body := postImport(t, uid, true, fixture(t, "set_rows_comma.csv"), nil)
	if code != 200 {
		t.Fatalf("preview = %d %v", code, body)
	}
	d := importDataOf(body)
	if d["format"] != "set_rows" || d["needs_unit"] != true || d["unit"] != "" || d["needs_distance_unit"] != true || d["distance_unit"] != "" || d["workouts"] != float64(2) || d["sets"] != float64(7) {
		t.Errorf("preview = %v", d)
	}
	if d["first_date"] != "2026-03-01" || d["last_date"] != "2026-03-03" || d["already_imported"] != float64(0) {
		t.Errorf("dates = %v", d)
	}
	exs := d["exercises"].([]any)
	if len(exs) != 5 {
		t.Fatalf("exercises = %v", exs)
	}
	bench := exs[0].(map[string]any)
	match := bench["match"].(map[string]any)
	if bench["source_name"] != "Bench Press (Barbell)" || bench["count"] != float64(3) || match["how"] != "alias" || int64(match["id"].(float64)) != ids["barbell-bench-press-medium-grip"] {
		t.Errorf("bench = %v", bench)
	}
	rick := exs[3].(map[string]any)
	if rick["match"] != nil || rick["suggestions"] == nil || rick["new_guess"] == nil {
		t.Errorf("unmatched = %v", rick)
	}
}

func TestImport_NeedsAUnit(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	seedCatalog(t, "barbell-bench-press-medium-grip", "plank")
	file := fixture(t, "set_rows_comma.csv")
	all := map[string]any{"mapping": allNew()}

	code, body := postImport(t, uid, false, file, all)
	if code != 400 || body["code"] != "IMPORT_UNIT_REQUIRED" {
		t.Errorf("no unit = %d %v", code, body)
	}
	code, body = postImport(t, uid, false, file, map[string]any{"unit": "stone", "mapping": allNew()})
	if code != 400 || body["code"] != "IMPORT_OPTIONS_INVALID" {
		t.Errorf("bad unit = %d %v", code, body)
	}
	if n := count(t, `SELECT COUNT(*) FROM workouts`); n != 0 {
		t.Errorf("workouts after refusals = %d", n)
	}
	all["unit"] = "lb"
	code, body = postImport(t, uid, false, file, all)
	if code != 400 || body["code"] != "IMPORT_DISTANCE_UNIT_REQUIRED" {
		t.Errorf("no distance unit = %d %v", code, body)
	}
	all["distance_unit"] = "km"
	if code, body = postImport(t, uid, false, file, all); code != 200 {
		t.Errorf("with unit = %d %v", code, body)
	}
}

func allNew() map[string]any {
	n := map[string]any{"new": map[string]any{"muscle_group": "chest", "category": "strength", "equipment": "barbell"}}
	return map[string]any{
		"Bench Press (Barbell)": n, "Overhead Press (Barbell)": n, "Rickshaw Zottman Thing": n,
		"Running": n, "Plank": n,
	}
}

func TestImport_UnmappedNamesRefuseTheWholeImport(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	code, body := postImport(t, uid, false, fixture(t, "set_rows_comma.csv"), map[string]any{"unit": "kg", "distance_unit": "km"})
	if code != 400 || body["code"] != "IMPORT_EXERCISES_UNMAPPED" {
		t.Fatalf("= %d %v", code, body)
	}
	if body["params"].(map[string]any)["count"] != float64(5) {
		t.Errorf("params = %v", body["params"])
	}
	if count(t, `SELECT COUNT(*) FROM workouts`) != 0 || count(t, `SELECT COUNT(*) FROM exercises WHERE owner_user_id IS NOT NULL`) != 0 {
		t.Error("something was written")
	}
}

func TestImport_SetRowsEndToEndAndReimport(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	setUserTimezone(t, uid, "America/New_York")
	ids := seedCatalog(t, "barbell-bench-press-medium-grip", "plank")
	opts := map[string]any{"unit": "kg", "distance_unit": "km", "mapping": map[string]any{
		"Overhead Press (Barbell)": ids["plank"],
		"Rickshaw Zottman Thing":   map[string]any{"new": map[string]any{"muscle_group": "biceps", "category": "strength", "equipment": "dumbbell"}},
		"Running":                  map[string]any{"new": map[string]any{"muscle_group": "quadriceps", "category": "cardio", "equipment": "other"}},
	}}
	file := fixture(t, "set_rows_comma.csv")

	code, body := postImport(t, uid, false, file, opts)
	if code != 200 {
		t.Fatalf("import = %d %v", code, body)
	}
	d := importDataOf(body)
	if d["imported"] != float64(2) || d["skipped_duplicates"] != float64(0) || d["created_exercises"] != float64(2) {
		t.Errorf("result = %v", d)
	}

	var name, startedAt string
	var offset, duration int
	if err := db.DB.QueryRow(`SELECT name, started_at, tz_offset_minutes, duration FROM workouts ORDER BY id LIMIT 1`).Scan(&name, &startedAt, &offset, &duration); err != nil {
		t.Fatal(err)
	}
	// 18:30 written in New York in March, before the clocks change: EST, five hours behind.
	if name != "Push Day" || offset != -300 || duration != 3900 || !strings.HasPrefix(startedAt, "2026-03-01T23:30:00Z") {
		t.Errorf("workout = %q %q offset %d duration %d", name, startedAt, offset, duration)
	}
	var weight, rpe float64
	var notes string
	if err := db.DB.QueryRow(`SELECT s.weight, s.rpe, we.notes FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
		WHERE s.set_number = 2 AND we.order_index = 0`).Scan(&weight, &rpe, &notes); err != nil {
		t.Fatal(err)
	}
	if math.Abs(weight-62.5*2.20462) > 0.001 || rpe != 8.5 || notes != "Felt good" {
		t.Errorf("set = weight %v rpe %v notes %q, want 62.5 kg stored in lb", weight, rpe, notes)
	}
	if n := count(t, `SELECT COUNT(*) FROM workouts WHERE import_key IS NOT NULL`); n != 2 {
		t.Errorf("import keys = %d", n)
	}
	var run, dist, secs float64
	if err := db.DB.QueryRow(`SELECT s.distance, s.duration, s.reps FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN exercises e ON e.id = we.exercise_id WHERE e.name = 'Running'`).Scan(&dist, &secs, &run); err != nil || dist != 5000 || secs != 1500 || run != 0 {
		t.Errorf("run set = %v %v %v %v", dist, secs, run, err)
	}

	code, body = postImport(t, uid, true, file, nil)
	if importDataOf(body)["already_imported"] != float64(2) {
		t.Errorf("preview after import = %d %v", code, body)
	}
	code, body = postImport(t, uid, false, file, opts)
	d = importDataOf(body)
	if code != 200 || d["imported"] != float64(0) || d["skipped_duplicates"] != float64(2) || d["created_exercises"] != float64(0) {
		t.Errorf("second import = %d %v", code, body)
	}
	if n := count(t, `SELECT COUNT(*) FROM workouts`); n != 2 {
		t.Errorf("workouts after re-import = %d", n)
	}

	// Another account holds none of it.
	other := importOtherUser(t)
	code, body = postImport(t, other, false, file, map[string]any{"unit": "kg", "distance_unit": "km", "mapping": allNew()})
	if code != 200 || importDataOf(body)["imported"] != float64(2) {
		t.Errorf("other user = %d %v", code, body)
	}
}

func TestImport_DayFollowsTheZoneAtThatInstant(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	seedCatalog(t, "barbell-deadlift", "pullups")
	opts := map[string]any{"timezone": "America/New_York"}
	code, body := postImport(t, uid, false, fixture(t, "set_rows_unit_header.csv"), opts)
	if code != 200 || importDataOf(body)["imported"] != float64(3) {
		t.Fatalf("import = %d %v", code, body)
	}
	for name, want := range map[string]struct {
		utc    string
		offset int
	}{
		"Saturday": {"2026-03-07T17:00:00Z", -300},
		"Sunday":   {"2026-03-08T16:00:00Z", -240},
	} {
		var at string
		var off int
		db.DB.QueryRow(`SELECT started_at, tz_offset_minutes FROM workouts WHERE name = ?`, name).Scan(&at, &off)
		if !strings.HasPrefix(at, want.utc) || off != want.offset {
			t.Errorf("%s = %q offset %d, want %s offset %d", name, at, off, want.utc, want.offset)
		}
	}
	// 02:30 on the night the clocks jump does not exist; it still lands on that calendar day.
	var at string
	var off int
	db.DB.QueryRow(`SELECT started_at, tz_offset_minutes FROM workouts WHERE name = 'Night owl'`).Scan(&at, &off)
	if off != -300 && off != -240 || !strings.HasPrefix(at, "2026-03-08T0") {
		t.Errorf("gap workout = %q offset %d", at, off)
	}
	if code, body := postImport(t, uid, false, fixture(t, "set_rows_unit_header.csv"), map[string]any{"timezone": "Mars/Olympus"}); code != 400 || body["code"] != "UNKNOWN_TIMEZONE" {
		t.Errorf("bad zone = %d %v", code, body)
	}
}

func TestImport_Semicolon(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ids := seedCatalog(t, "barbell-full-squat", "leg-press")
	code, body := postImport(t, uid, false, fixture(t, "set_rows_semicolon.csv"), map[string]any{
		"mapping": map[string]any{"Leg Press": ids["leg-press"]},
	})
	d := importDataOf(body)
	if code != 200 || d["imported"] != float64(1) {
		t.Fatalf("import = %d %v", code, body)
	}
	warn := d["warnings"].([]any)
	if len(warn) != 1 || warn[0].(map[string]any)["code"] != "set_type_flattened" {
		t.Errorf("warnings = %v", warn)
	}
	var warm, total int
	db.DB.QueryRow(`SELECT COALESCE(SUM(is_warmup), 0), COUNT(*) FROM sets`).Scan(&warm, &total)
	if warm != 1 || total != 5 {
		t.Errorf("warm-ups %d of %d sets", warm, total)
	}
	var w float64
	db.DB.QueryRow(`SELECT weight FROM sets WHERE rpe = 7.5`).Scan(&w)
	if math.Abs(w-62.5*2.20462) > 0.001 {
		t.Errorf("decimal-comma weight = %v", w)
	}
}

func TestImport_MappingTargetsAreChecked(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	other := importOtherUser(t)
	ids := seedCatalog(t, "barbell-full-squat")
	res, _ := db.DB.Exec(`INSERT INTO exercises (name, muscle_group, owner_user_id, custom_uuid) VALUES ('Theirs', 'chest', ?, 'u-1')`, other)
	theirs, _ := res.LastInsertId()
	file := fixture(t, "set_rows_semicolon.csv")

	for label, id := range map[string]int64{"another user's custom": theirs, "no such exercise": 9999} {
		code, body := postImport(t, uid, false, file, map[string]any{"mapping": map[string]any{"Leg Press": id}})
		if code != 400 || body["code"] != "UNKNOWN_EXERCISES" {
			t.Errorf("%s = %d %v", label, code, body)
		}
	}
	for label, v := range map[string]any{"zero": 0, "fraction": 1.5, "string": "7", "object without new": map[string]any{}} {
		code, body := postImport(t, uid, false, file, map[string]any{"mapping": map[string]any{"Leg Press": v}})
		if code != 400 || body["code"] != "IMPORT_OPTIONS_INVALID" {
			t.Errorf("%s = %d %v", label, code, body)
		}
	}
	bad := map[string]any{"new": map[string]any{"muscle_group": "wings", "category": "strength", "equipment": "barbell"}}
	code, body := postImport(t, uid, false, file, map[string]any{"mapping": map[string]any{"Leg Press": bad}})
	if code != 422 || body["code"] != "INVALID_TAXONOMY" {
		t.Errorf("bad taxonomy = %d %v", code, body)
	}
	if count(t, `SELECT COUNT(*) FROM workouts`) != 0 || count(t, `SELECT COUNT(*) FROM exercises WHERE owner_user_id = ?`, uid) != 0 {
		t.Error("a refused import wrote something")
	}
	if code, body := postImport(t, uid, false, file, map[string]any{"mapping": map[string]any{"Leg Press": ids["barbell-full-squat"]}}); code != 200 {
		t.Errorf("own mapping = %d %v", code, body)
	}
}

func TestImport_NewCustomReusesTheUsersOwnOfThatName(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	seedCatalog(t, "barbell-full-squat")
	res, _ := db.DB.Exec(`INSERT INTO exercises (name, muscle_group, owner_user_id, custom_uuid) VALUES ('Leg Press', 'quadriceps', ?, 'u-2')`, uid)
	mine, _ := res.LastInsertId()
	n := map[string]any{"new": map[string]any{"muscle_group": "chest", "category": "strength", "equipment": "barbell"}}
	code, body := postImport(t, uid, false, fixture(t, "set_rows_semicolon.csv"), map[string]any{"mapping": map[string]any{"Leg Press": n}})
	if code != 200 || importDataOf(body)["created_exercises"] != float64(0) {
		t.Fatalf("import = %d %v", code, body)
	}
	if count(t, `SELECT COUNT(*) FROM workout_exercises WHERE exercise_id = ?`, mine) != 1 || count(t, `SELECT COUNT(*) FROM exercises WHERE name = 'Leg Press'`) != 1 {
		t.Error("did not reuse the existing exercise")
	}
}

func TestImport_TypedSetRows(t *testing.T) {
	for _, tc := range []struct {
		file string
		mult float64
		km   float64
	}{{"typed_set_rows_kg.csv", 2.20462, 5000}, {"typed_set_rows_lbs.csv", 1, 8046.72}} {
		setupTestDB(t)
		uid := createTestUser(t)
		n := map[string]any{"new": map[string]any{"muscle_group": "chest", "category": "strength", "equipment": "barbell"}}
		mapping := map[string]any{}
		for _, name := range []string{"Bench Press (Barbell)", "Bicep Curl (Dumbbell)", "Triceps Pushdown (Cable)", "Lat Pulldown (Cable)", "Seated Cable Row", "Face Pull", "Running"} {
			mapping[name] = n
		}
		// The unit comes from the header, so a different one sent alongside is ignored.
		other := map[string]string{"typed_set_rows_kg.csv": "lb", "typed_set_rows_lbs.csv": "kg"}[tc.file]
		code, body := postImport(t, uid, false, fixture(t, tc.file), map[string]any{"unit": other, "mapping": mapping})
		d := importDataOf(body)
		if code != 200 || d["imported"] != float64(2) {
			t.Fatalf("%s import = %d %v", tc.file, code, body)
		}
		var w float64
		db.DB.QueryRow(`SELECT s.weight FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
			WHERE s.is_warmup = 0 AND we.order_index = 0 AND s.set_number = 2`).Scan(&w)
		if math.Abs(w-60*tc.mult) > 0.001 {
			t.Errorf("%s: weight = %v, want %v", tc.file, w, 60*tc.mult)
		}
		rows, _ := db.DB.Query(`SELECT e.name, we.superset_group FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id
			JOIN workouts w ON w.id = we.workout_id WHERE w.name = 'Upper A' ORDER BY we.order_index`)
		var got []string
		for rows.Next() {
			var n string
			var g *int
			rows.Scan(&n, &g)
			got = append(got, fmt.Sprint(n, ":", g != nil))
		}
		rows.Close()
		groups := count(t, `SELECT COUNT(*) FROM workout_exercises WHERE superset_group = 1`)
		if groups != 2 || count(t, `SELECT COUNT(*) FROM workout_exercises WHERE superset_group IS NOT NULL`) != 2 {
			t.Errorf("%s: superset rows = %d (%v)", tc.file, groups, got)
		}
		var dist float64
		db.DB.QueryRow(`SELECT distance FROM sets WHERE distance > 0`).Scan(&dist)
		if dist != tc.km {
			t.Errorf("%s: distance = %v, want %v", tc.file, dist, tc.km)
		}
		if count(t, `SELECT COUNT(*) FROM sets WHERE is_warmup = 1`) != 1 || count(t, `SELECT COUNT(*) FROM sets`) != 10 {
			t.Errorf("%s: warm-ups/sets wrong", tc.file)
		}
		var wn, en string
		db.DB.QueryRow(`SELECT w.notes, we.notes FROM workouts w JOIN workout_exercises we ON we.workout_id = w.id WHERE w.name = 'Upper A' AND we.order_index = 0`).Scan(&wn, &en)
		if wn != "Good session" || en != "Pause reps" {
			t.Errorf("%s: notes %q %q", tc.file, wn, en)
		}
	}
}

func TestImport_LyftrOwnExport(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	setUserTimezone(t, uid, "America/New_York")
	seedCatalog(t, "plank")
	res, _ := db.DB.Exec(`INSERT INTO exercises (name, muscle_group, owner_user_id, custom_uuid) VALUES ('Bench Press', 'chest', ?, 'u-3')`, uid)
	bench, _ := res.LastInsertId()
	file := fixture(t, "lyftr_export.csv")

	code, body := postImport(t, uid, true, file, nil)
	d := importDataOf(body)
	if code != 200 || d["format"] != "set_rows" || d["unit"] != "kg" || d["needs_unit"] != false {
		t.Fatalf("preview = %d %v", code, body)
	}
	if m := d["exercises"].([]any)[0].(map[string]any)["match"].(map[string]any); m["how"] != "custom" {
		t.Errorf("match = %v", m)
	}
	code, body = postImport(t, uid, false, file, nil)
	if code != 200 || importDataOf(body)["imported"] != float64(2) {
		t.Fatalf("import = %d %v", code, body)
	}
	var reps, dur int
	var dist, rpe, w float64
	var warm bool
	db.DB.QueryRow(`SELECT s.reps, s.duration, s.distance, s.rpe, s.weight, s.is_warmup FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
		WHERE we.exercise_id = ? AND s.set_number = 2`, bench).Scan(&reps, &dur, &dist, &rpe, &w, &warm)
	if reps != 5 || dur != 30 || dist != 100 || rpe != 8.5 || warm || math.Abs(w-100) > 0.01 {
		t.Errorf("set = reps %d dur %d dist %v rpe %v weight %v warm %v", reps, dur, dist, rpe, w, warm)
	}
	if count(t, `SELECT COUNT(*) FROM sets WHERE is_warmup = 1`) != 1 {
		t.Error("the W row should be the warm-up")
	}
}

func TestImport_RefusesWhatItCannotRead(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	for _, tc := range []struct {
		name string
		file []byte
		opts any
		code int
		id   string
	}{
		{"no file", nil, nil, 400, "IMPORT_FILE_MISSING"},
		{"not a workout csv", []byte("a,b\n1,2\n"), nil, 422, "IMPORT_FORMAT_UNKNOWN"},
		{"header only", []byte("Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps\n"), nil, 422, "IMPORT_FILE_EMPTY"},
		{"options not json", fixture(t, "set_rows_unit_header.csv"), "{nope", 400, "IMPORT_OPTIONS_INVALID"},
	} {
		for _, preview := range []bool{true, false} {
			if code, body := postImport(t, uid, preview, tc.file, tc.opts); code != tc.code || body["code"] != tc.id {
				t.Errorf("%s (preview %v) = %d %v", tc.name, preview, code, body)
			}
		}
	}
}

func TestImport_AWorkoutOverTheSetCapIsSkippedWithAWarning(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ids := seedCatalog(t, "plank")
	var b strings.Builder
	b.WriteString("Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps\n")
	for i := 1; i <= 501; i++ {
		fmt.Fprintf(&b, "2026-03-01 10:00:00,Huge,,Plank,%d,0,1\n", i)
	}
	b.WriteString("2026-03-02 10:00:00,Fine,,Plank,1,0,1\n")
	code, body := postImport(t, uid, false, []byte(b.String()), map[string]any{"mapping": map[string]any{"Plank": ids["plank"]}})
	d := importDataOf(body)
	if code != 200 || d["imported"] != float64(1) {
		t.Fatalf("= %d %v", code, body)
	}
	w := d["warnings"].([]any)
	if len(w) != 1 || w[0].(map[string]any)["code"] != "workout_too_large" {
		t.Errorf("warnings = %v", w)
	}
}

func TestImport_SkipsAWorkoutLoggedInTheApp(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	setUserTimezone(t, uid, "Asia/Tokyo") // not where the workout happened
	ids := seedCatalog(t, "plank")

	// Logged the normal way, with fractions of a second, in New York (-300).
	c, w := newContext(uid, http.MethodPost, "/api/v1/workouts", map[string]any{
		"name": "Push A", "started_at": "2026-03-01T23:30:00.456Z", "tz_offset_minutes": -300,
		"exercises": []map[string]any{{"exercise_id": ids["plank"], "sets": []map[string]any{{"reps": 1}}}},
	})
	th.CreateWorkout(c)
	if w.Code != 201 {
		t.Fatalf("create = %d %s", w.Code, w.Body)
	}
	// What the exporter writes for it: local time by the workout's own offset.
	file := []byte("Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps,Distance (meters),Seconds,Notes,Workout Notes,RPE\n" +
		"2026-03-01 18:30:00,Push A,0m,Plank,1,0,1,0,0,,,\n")
	opts := map[string]any{"mapping": map[string]any{"Plank": ids["plank"]}}

	code, body := postImport(t, uid, true, file, opts)
	if code != 200 || importDataOf(body)["already_imported"] != float64(1) {
		t.Errorf("preview = %d %v", code, body)
	}
	code, body = postImport(t, uid, false, file, opts)
	if code != 200 || importDataOf(body)["imported"] != float64(0) || importDataOf(body)["skipped_duplicates"] != float64(1) {
		t.Errorf("import = %d %v", code, body)
	}
	if n := count(t, `SELECT COUNT(*) FROM workouts`); n != 1 {
		t.Errorf("workouts = %d, want the one logged in the app", n)
	}
	// Same time, another name, is a different workout.
	other := bytes.Replace(file, []byte("Push A"), []byte("Push B"), 1)
	if code, body = postImport(t, uid, false, other, opts); importDataOf(body)["imported"] != float64(1) {
		t.Errorf("other name = %d %v", code, body)
	}
}

func TestImport_FileTooLargeAndTooComplex(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	// A body the route's cap cuts off answers as the file being too large.
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, _ := mw.CreateFormFile("file", "export.csv")
	fw.Write(bytes.Repeat([]byte("x"), 4096))
	mw.Close()
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request, _ = http.NewRequest(http.MethodPost, "/api/v1/import", &body)
	c.Request.Header.Set("Content-Type", mw.FormDataContentType())
	c.Request.Body = http.MaxBytesReader(w, c.Request.Body, 1024)
	c.Set("user_id", uid)
	th.ImportWorkouts(c)
	if got := decodeResponse(t, w); w.Code != 413 || got["code"] != "IMPORT_FILE_TOO_LARGE" {
		t.Errorf("capped body = %d %v", w.Code, got)
	}
	if ImportBodyLimit <= MaxImportBytes {
		t.Error("the route cap leaves no room for the form around a full-size file")
	}

	hostile := []byte("Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps\n" + strings.Repeat(",", 1<<20))
	for _, preview := range []bool{true, false} {
		if code, got := postImport(t, uid, preview, hostile, nil); code != 422 || got["code"] != "IMPORT_FILE_TOO_COMPLEX" {
			t.Errorf("hostile (preview %v) = %d %v", preview, code, got)
		}
	}
}

func TestImport_SlashDateOrder(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ids := seedCatalog(t, "plank")
	head := "Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps\n"
	ambiguous := []byte(head + "03/04/2026 10:00:00,W,,Plank,1,0,1\n")
	mapping := map[string]any{"Plank": ids["plank"]}

	code, body := postImport(t, uid, true, ambiguous, nil)
	if code != 200 || importDataOf(body)["needs_date_order"] != true {
		t.Errorf("preview = %d %v", code, body)
	}
	code, body = postImport(t, uid, false, ambiguous, map[string]any{"mapping": mapping})
	if code != 400 || body["code"] != "IMPORT_DATE_ORDER_REQUIRED" {
		t.Errorf("import without an order = %d %v", code, body)
	}
	if code, body = postImport(t, uid, false, ambiguous, map[string]any{"mapping": mapping, "date_order": "ymd"}); code != 400 || body["code"] != "IMPORT_OPTIONS_INVALID" {
		t.Errorf("bad order = %d %v", code, body)
	}
	code, body = postImport(t, uid, false, ambiguous, map[string]any{"mapping": mapping, "date_order": "dmy"})
	if code != 200 || importDataOf(body)["imported"] != float64(1) {
		t.Fatalf("import = %d %v", code, body)
	}
	var at string
	db.DB.QueryRow(`SELECT started_at FROM workouts`).Scan(&at)
	if !strings.HasPrefix(at, "2026-04-03") {
		t.Errorf("03/04/2026 read day first = %q, want 3 April", at)
	}

	// A day over 12 settles it without being asked, whatever order was sent.
	settled := []byte(head + "13/04/2026 10:00:00,W2,,Plank,1,0,1\n")
	if code, body = postImport(t, uid, true, settled, nil); importDataOf(body)["needs_date_order"] != false {
		t.Errorf("settled preview = %d %v", code, body)
	}
	mixed := []byte(head + "13/04/2026 10:00:00,W,,Plank,1,0,1\n04/13/2026 10:00:00,W,,Plank,1,0,1\n")
	if code, body = postImport(t, uid, true, mixed, nil); code != 422 || body["code"] != "IMPORT_DATE_ORDER_CONFLICT" {
		t.Errorf("mixed = %d %v", code, body)
	}
}

func TestImport_NotMultipartIsFileMissing(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	for _, ct := range []string{"application/json", "application/x-www-form-urlencoded"} {
		body := "{}"
		if ct != "application/json" {
			body = "a=b"
		}
		for _, preview := range []bool{true, false} {
			gin.SetMode(gin.TestMode)
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)
			c.Request, _ = http.NewRequest(http.MethodPost, "/api/v1/import", strings.NewReader(body))
			c.Request.Header.Set("Content-Type", ct)
			c.Set("user_id", uid)
			if preview {
				th.PreviewImport(c)
			} else {
				th.ImportWorkouts(c)
			}
			if got := decodeResponse(t, w); w.Code != 400 || got["code"] != "IMPORT_FILE_MISSING" {
				t.Errorf("%s (preview %v) = %d %v", ct, preview, w.Code, got)
			}
		}
	}
}

func TestImport_MultipartWithoutFileIsFileMissing(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	for _, preview := range []bool{true, false} {
		if code, body := postImport(t, uid, preview, nil, nil); code != 400 || body["code"] != "IMPORT_FILE_MISSING" {
			t.Errorf("preview %v = %d %v", preview, code, body)
		}
	}
}

func monthsOf(t *testing.T, d map[string]any) [][2]any {
	t.Helper()
	raw, ok := d["months"].([]any)
	if !ok {
		t.Fatalf("months missing or not a list: %v", d["months"])
	}
	out := make([][2]any, 0, len(raw))
	for _, r := range raw {
		m := r.(map[string]any)
		out = append(out, [2]any{m["month"], m["workouts"]})
	}
	return out
}

func TestImportPreview_MonthsSingleMonthFile(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	_, body := postImport(t, uid, true, fixture(t, "set_rows_comma.csv"), nil)
	d := importDataOf(body)
	got := monthsOf(t, d)
	if len(got) != 1 || got[0][0] != "2026-03" || got[0][1] != float64(2) {
		t.Errorf("months = %v", got)
	}
}

func TestImportPreview_MonthsZeroFillAcrossAYearAndSumToWorkouts(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	csv := "Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps\n" +
		"2025-11-30 18:00:00,A,1h,Squat,1,100,5\n" +
		"2025-11-12 18:00:00,B,1h,Squat,1,100,5\n" +
		"2026-02-02 18:00:00,C,1h,Squat,1,100,5\n"
	code, body := postImport(t, uid, true, []byte(csv), nil)
	if code != 200 {
		t.Fatalf("preview = %d %v", code, body)
	}
	d := importDataOf(body)
	got := monthsOf(t, d)
	want := [][2]any{{"2025-11", float64(2)}, {"2025-12", float64(0)}, {"2026-01", float64(0)}, {"2026-02", float64(1)}}
	if len(got) != len(want) {
		t.Fatalf("months = %v", got)
	}
	sum := 0.0
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("months[%d] = %v, want %v", i, got[i], want[i])
		}
		sum += got[i][1].(float64)
	}
	if sum != d["workouts"].(float64) {
		t.Errorf("months sum to %v, workouts = %v", sum, d["workouts"])
	}
}

func TestMonthSeries_EmptyIsAnEmptyList(t *testing.T) {
	got := monthSeries(map[string]int{}, time.Time{}, time.Time{})
	b, _ := json.Marshal(got)
	if string(b) != "[]" {
		t.Errorf("empty = %s", b)
	}
}

func TestMonthSeries_CapsALongSpan(t *testing.T) {
	first := time.Date(1900, 1, 5, 0, 0, 0, 0, time.UTC)
	last := time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)
	counts := map[string]int{"1900-01": 1, "2026-01": 2, "2026-03": 1}
	b, _ := json.Marshal(monthSeries(counts, first, last))
	if string(b) != "[]" {
		t.Errorf("1900..2026 = %s, want []", b)
	}
	got := monthSeries(counts, time.Date(2006, 4, 1, 0, 0, 0, 0, time.UTC), last)
	if len(got) != maxSeriesMonths {
		t.Errorf("exactly the cap: %d months, want %d", len(got), maxSeriesMonths)
	}
}

func TestImport_ADateOutOfRangeIsSkippedWithAWarningInPreviewAndImport(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ids := seedCatalog(t, "plank")
	file := []byte("Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps\n" +
		"1900-01-01 10:00:00,Old,,Plank,1,0,1\n" +
		"2099-01-01 10:00:00,Future,,Plank,1,0,1\n" +
		"2026-03-02 10:00:00,Fine,,Plank,1,0,1\n")
	opts := map[string]any{"mapping": map[string]any{"Plank": ids["plank"]}}
	for _, preview := range []bool{true, false} {
		code, body := postImport(t, uid, preview, file, opts)
		d := importDataOf(body)
		if code != 200 {
			t.Fatalf("preview %v = %d %v", preview, code, body)
		}
		w := d["warnings"].([]any)
		if len(w) != 1 || w[0].(map[string]any)["code"] != "workout_date_out_of_range" ||
			w[0].(map[string]any)["count"] != float64(2) || w[0].(map[string]any)["detail"] != "1900-01-01 10:00:00" {
			t.Errorf("preview %v warnings = %v", preview, w)
		}
		if !preview && d["imported"] != float64(1) {
			t.Errorf("imported = %v", d["imported"])
		}
	}
}

func TestImport_LeavesClientIDNull(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	setUserTimezone(t, uid, "America/New_York")
	seedCatalog(t, "barbell-bench-press-medium-grip", "plank")
	opts := map[string]any{"unit": "kg", "distance_unit": "km", "mapping": allNew()}
	if code, body := postImport(t, uid, false, fixture(t, "set_rows_comma.csv"), opts); code != 200 {
		t.Fatalf("import = %d %v", code, body)
	}
	if n := count(t, `SELECT COUNT(*) FROM workouts`); n < 2 {
		t.Fatalf("workouts = %d, want the file's", n)
	}
	if n := count(t, `SELECT COUNT(*) FROM workouts WHERE client_id IS NOT NULL`); n != 0 {
		t.Errorf("imported workouts holding a client_id = %d, want 0", n)
	}
}

func TestImport_UnnamedDistanceUsesTheChosenUnit(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	opts := map[string]any{"unit": "lb", "distance_unit": "mi", "mapping": allNew()}
	if code, body := postImport(t, uid, false, fixture(t, "set_rows_comma.csv"), opts); code != 200 {
		t.Fatalf("import = %d %v", code, body)
	}
	var dist float64
	if err := db.DB.QueryRow(`SELECT s.distance FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN exercises e ON e.id = we.exercise_id WHERE e.name = 'Running'`).Scan(&dist); err != nil {
		t.Fatal(err)
	}
	if dist != 8046.72 { // 5 miles
		t.Errorf("run distance = %v, want 8046.72 m", dist)
	}
}

func TestImport_AllZeroDistanceAsksNothing(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	file := []byte("Date,Workout Name,Exercise Name,Weight,Reps,Distance\n2026-03-01 18:30:00,Push,Bench Press (Barbell),60,10,0\n")
	code, body := postImport(t, uid, true, file, nil)
	d := importDataOf(body)
	if code != 200 || d["needs_distance_unit"] != false {
		t.Fatalf("preview = %d %v", code, body)
	}
	code, body = postImport(t, uid, false, file, map[string]any{"unit": "kg", "mapping": allNew()})
	if code != 200 {
		t.Fatalf("import = %d %v", code, body)
	}
}

func TestImport_NamedDistanceHeaderIgnoresTheQuestion(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	code, body := postImport(t, uid, true, fixture(t, "lyftr_export.csv"), nil)
	d := importDataOf(body)
	if code != 200 || d["needs_distance_unit"] != false || d["distance_unit"] != "m" {
		t.Fatalf("preview = %d %v", code, body)
	}
}
