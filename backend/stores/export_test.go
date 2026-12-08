package stores

import (
	"bytes"
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// seedExportAccount holds one row in every table the export covers, with values that make a
// dropped column or a wrong unit visible.
func seedExportAccount(t *testing.T, conn *sql.DB, email, tag, unit string, tzOffset int) int64 {
	t.Helper()
	uid := mustExec(t, conn, `INSERT INTO users (email, password_hash) VALUES (?, 'x')`, email)
	mustExec(t, conn, `INSERT INTO user_settings (user_id, weight_unit, timezone, display_name) VALUES (?, ?, 'America/New_York', ?)`, uid, unit, "name-"+tag)
	cat := mustExec(t, conn, `INSERT INTO exercises (name, oedb_id, slug) VALUES (?, ?, ?)`, "Catalog "+tag, "oedb-"+tag, "slug-"+tag)
	cust := mustExec(t, conn, `INSERT INTO exercises (name, owner_user_id, custom_uuid, secondary_muscles, instructions, created_at)
		VALUES (?, ?, ?, '["biceps"]', '["step one"]', '2026-01-02 03:04:05')`, "Custom "+tag, uid, "uuid-"+tag)

	w := mustExec(t, conn, `INSERT INTO workouts (user_id, name, notes, duration, started_at, tz_offset_minutes) VALUES (?, ?, ?, 3900, '2026-03-01 02:30:00', ?)`,
		uid, "Push "+tag, "felt good "+tag, tzOffset)
	we1 := mustExec(t, conn, `INSERT INTO workout_exercises (workout_id, exercise_id, order_index, notes, rest_seconds, superset_group) VALUES (?, ?, 0, ?, 120, 1)`, w, cat, "note-"+tag)
	mustExec(t, conn, `INSERT INTO sets (workout_exercise_id, set_number, reps, weight, is_warmup) VALUES (?, 1, 10, 45, 1)`, we1)
	mustExec(t, conn, `INSERT INTO sets (workout_exercise_id, set_number, reps, weight, duration, distance, rpe) VALUES (?, 2, 5, 220.462262185, 30, 100, 8.5)`, we1)
	we2 := mustExec(t, conn, `INSERT INTO workout_exercises (workout_id, exercise_id, order_index) VALUES (?, ?, 1)`, w, cust)
	mustExec(t, conn, `INSERT INTO sets (workout_exercise_id, set_number, reps, weight) VALUES (?, 1, 8, 100)`, we2)

	p := mustExec(t, conn, `INSERT INTO programs (user_id, name, notes) VALUES (?, ?, 'pn')`, uid, "Program "+tag)
	d := mustExec(t, conn, `INSERT INTO program_days (program_id, name, order_index) VALUES (?, 'Day A', 0)`, p)
	pe := mustExec(t, conn, `INSERT INTO program_exercises (program_id, exercise_id, program_day_id) VALUES (?, ?, ?)`, p, cat, d)
	mustExec(t, conn, `INSERT INTO program_sets (program_exercise_id, set_number, target_reps, target_weight, suggested_weight, suggested_reps) VALUES (?, 1, 5, 135, 140, 5)`, pe)

	mustExec(t, conn, `INSERT INTO weight_logs (user_id, weight, notes, logged_on) VALUES (?, 180.5, ?, '2026-03-01')`, uid, "wl-"+tag)
	mustExec(t, conn, `INSERT INTO food_logs (user_id, name, calories, fiber, brand, logged_on) VALUES (?, ?, 250, 3, 'br', '2026-03-01')`, uid, "food-"+tag)
	mustExec(t, conn, `INSERT INTO saved_foods (user_id, name, brand, fiber) VALUES (?, ?, 'br', 2)`, uid, "saved-"+tag)
	mustExec(t, conn, `INSERT INTO active_sessions (user_id, data) VALUES (?, '{}')`, uid)
	return uid
}

func exportJSON(t *testing.T, s *ExportStore, uid int64) (map[string]any, string) {
	t.Helper()
	var buf bytes.Buffer
	if err := s.WriteJSON(&buf, uid, ExportMeta{AppVersion: "v-test", Now: time.Date(2026, 3, 5, 12, 0, 0, 0, time.UTC)}); err != nil {
		t.Fatal(err)
	}
	var doc map[string]any
	if err := json.Unmarshal(buf.Bytes(), &doc); err != nil {
		t.Fatalf("export is not valid JSON: %v\n%s", err, buf.String())
	}
	return doc, buf.String()
}

// A table the export neither writes nor explicitly leaves out fails here, so adding a table
// cannot quietly make "export everything" untrue.
func TestExportClassifiesEveryTable(t *testing.T) {
	conn := testDB(t)
	rows, err := conn.Query(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var n string
		if err := rows.Scan(&n); err != nil {
			t.Fatal(err)
		}
		_, exported := ExportTableKeys[n]
		_, omitted := ExportOmitted[n]
		switch {
		case exported && omitted:
			t.Errorf("table %s is both exported and omitted", n)
		case !exported && !omitted:
			t.Errorf("table %s is not in ExportTableKeys or ExportOmitted: export it, or say why not", n)
		}
	}
	for n := range ExportTableKeys {
		if got := tableCount(t, conn, `SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?`, n); got != 1 {
			t.Errorf("ExportTableKeys names %s, which is not a table", n)
		}
	}
}

func tableCount(t *testing.T, conn *sql.DB, q string, args ...any) int {
	t.Helper()
	var n int
	if err := conn.QueryRow(q, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// walk follows a path like "workouts[].exercises[].sets" and returns the elements at its end.
func walk(v any, path string) []any {
	cur := []any{v}
	for _, part := range strings.Split(path, ".") {
		name, _ := strings.CutSuffix(part, "[]")
		var next []any
		for _, c := range cur {
			m, ok := c.(map[string]any)
			if !ok {
				continue
			}
			x := m[name]
			if arr, ok := x.([]any); ok {
				next = append(next, arr...)
			} else if x != nil {
				next = append(next, x)
			}
		}
		cur = next
	}
	return cur
}

func TestExportJSONHasARowForEveryTable(t *testing.T) {
	conn := testDB(t)
	s := NewExportStore(conn)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "lbs", -300)
	doc, _ := exportJSON(t, s, uid)

	if doc["schema_version"] != float64(ExportSchemaVersion) || doc["app_version"] != "v-test" || doc["exported_at"] != "2026-03-05T12:00:00Z" {
		t.Errorf("header = %v %v %v", doc["schema_version"], doc["app_version"], doc["exported_at"])
	}
	units, _ := doc["units"].(map[string]any)
	if units["weight"] != "lb" || units["distance"] != "m" || units["duration"] != "s" {
		t.Errorf("units = %v", units)
	}
	for table, path := range ExportTableKeys {
		if len(walk(doc, path)) == 0 {
			t.Errorf("table %s: nothing at %s in the export", table, path)
		}
	}
}

func TestExportJSONContent(t *testing.T) {
	conn := testDB(t)
	s := NewExportStore(conn)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "lbs", -300)
	doc, _ := exportJSON(t, s, uid)

	w := doc["workouts"].([]any)[0].(map[string]any)
	if w["started_at"] != "2026-03-01T02:30:00Z" || w["tz_offset_minutes"] != float64(-300) || w["duration"] != float64(3900) {
		t.Errorf("workout = %v", w)
	}
	ex := w["exercises"].([]any)[0].(map[string]any)
	ref := ex["exercise"].(map[string]any)
	if ref["oedb_id"] != "oedb-A" || ref["slug"] != "slug-A" || ref["name"] != "Catalog A" || ref["id"] == nil {
		t.Errorf("catalog ref = %v", ref)
	}
	if ex["superset_group"] != float64(1) || ex["rest_seconds"] != float64(120) || ex["notes"] != "note-A" {
		t.Errorf("exercise = %v", ex)
	}
	set := ex["sets"].([]any)[1].(map[string]any)
	for k, want := range map[string]any{"reps": float64(5), "duration": float64(30), "distance": float64(100), "rpe": 8.5, "is_warmup": false, "set_number": float64(2)} {
		if set[k] != want {
			t.Errorf("set %s = %v, want %v", k, set[k], want)
		}
	}
	if ex["sets"].([]any)[0].(map[string]any)["is_warmup"] != true {
		t.Error("warm-up flag lost")
	}
	custRef := w["exercises"].([]any)[1].(map[string]any)["exercise"].(map[string]any)
	if custRef["custom_uuid"] != "uuid-A" {
		t.Errorf("custom ref = %v", custRef)
	}
	ce := doc["custom_exercises"].([]any)[0].(map[string]any)
	if ce["custom_uuid"] != "uuid-A" || ce["secondary_muscles"].([]any)[0] != "biceps" || ce["instructions"].([]any)[0] != "step one" {
		t.Errorf("custom exercise = %v", ce)
	}
	ps := doc["programs"].([]any)[0].(map[string]any)["days"].([]any)[0].(map[string]any)["exercises"].([]any)[0].(map[string]any)["sets"].([]any)[0].(map[string]any)
	if ps["target_weight"] != float64(135) || ps["suggested_weight"] != float64(140) || ps["suggested_reps"] != float64(5) {
		t.Errorf("program set = %v", ps)
	}
	if doc["settings"].(map[string]any)["timezone"] != "America/New_York" {
		t.Errorf("settings = %v", doc["settings"])
	}
}

// The three tables written by column are checked against the schema, so a new column is
// exported or this fails.
func TestExportFlatTablesCarryEveryColumn(t *testing.T) {
	conn := testDB(t)
	s := NewExportStore(conn)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "lbs", 0)
	doc, _ := exportJSON(t, s, uid)
	for _, table := range []string{"weight_logs", "food_logs", "saved_foods"} {
		rows, err := conn.Query(`SELECT name FROM pragma_table_info(?)`, table)
		if err != nil {
			t.Fatal(err)
		}
		row := doc[table].([]any)[0].(map[string]any)
		for rows.Next() {
			var c string
			if err := rows.Scan(&c); err != nil {
				t.Fatal(err)
			}
			if _, ok := row[c]; !ok && c != "user_id" {
				t.Errorf("%s.%s is missing from the export", table, c)
			}
		}
		rows.Close()
		if _, ok := row["user_id"]; ok {
			t.Errorf("%s exports user_id", table)
		}
	}
}

func TestExportNeverIncludesAnotherAccount(t *testing.T) {
	conn := testDB(t)
	s := NewExportStore(conn)
	a := seedExportAccount(t, conn, "a@x.com", "AAA", "lbs", 0)
	b := seedExportAccount(t, conn, "b@x.com", "BBB", "kg", 0)

	_, jsonA := exportJSON(t, s, a)
	var csvA bytes.Buffer
	if err := s.WriteWorkoutsCSV(&csvA, a); err != nil {
		t.Fatal(err)
	}
	for name, out := range map[string]string{"json": jsonA, "csv": csvA.String()} {
		if strings.Contains(out, "BBB") || strings.Contains(out, "b@x.com") {
			t.Errorf("%s export of A contains B's data", name)
		}
		if !strings.Contains(out, "AAA") {
			t.Errorf("%s export of A lost its own data", name)
		}
	}
	_, jsonB := exportJSON(t, s, b)
	if strings.Contains(jsonB, "AAA") {
		t.Error("export of B contains A's data")
	}
}

func readCSV(t *testing.T, s *ExportStore, uid int64) [][]string {
	t.Helper()
	var buf bytes.Buffer
	if err := s.WriteWorkoutsCSV(&buf, uid); err != nil {
		t.Fatal(err)
	}
	recs, err := csv.NewReader(&buf).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	return recs
}

func TestExportCSVKilograms(t *testing.T) {
	conn := testDB(t)
	s := NewExportStore(conn)
	// 02:30 UTC at -300 minutes is the evening before, local: 2026-02-28 21:30:00. The account's
	// own zone (New York) would say the same here, so a second workout uses an offset that differs.
	uid := seedExportAccount(t, conn, "a@x.com", "A", "kg", -300)
	mustExec(t, conn, `INSERT INTO workouts (user_id, name, started_at, tz_offset_minutes, duration) VALUES (?, 'Tokyo', '2026-03-02 00:00:00', 540, 45)`, uid)
	we := mustExec(t, conn, `INSERT INTO workout_exercises (workout_id, exercise_id) SELECT (SELECT MAX(id) FROM workouts), id FROM exercises WHERE name = 'Catalog A'`)
	mustExec(t, conn, `INSERT INTO sets (workout_exercise_id, set_number, reps, weight) VALUES (?, 1, 3, 100)`, we)

	recs := readCSV(t, s, uid)
	wantHeader := "Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps,Distance (meters),Seconds,Notes,Workout Notes,RPE"
	if got := strings.Join(recs[0], ","); got != wantHeader {
		t.Fatalf("header = %q, want %q", got, wantHeader)
	}
	// Warm-up, working set, custom-exercise set, then the Tokyo workout.
	if len(recs) != 5 {
		t.Fatalf("rows = %d, want 5: %v", len(recs), recs)
	}
	warm, work, cust, tokyo := recs[1], recs[2], recs[3], recs[4]
	if warm[0] != "2026-02-28 21:30:00" || warm[1] != "Push A" || warm[2] != "1h 5m" || warm[3] != "Catalog A" || warm[4] != "W" {
		t.Errorf("warm-up row = %v", warm)
	}
	if warm[5] != "20.41" { // 45 lb
		t.Errorf("45 lb in kg = %s, want 20.41", warm[5])
	}
	if work[4] != "1" || work[5] != "100" || work[6] != "5" || work[7] != "100" || work[8] != "30" || work[9] != "note-A" || work[10] != "felt good A" || work[11] != "8.5" {
		t.Errorf("working row = %v", work)
	}
	if cust[4] != "1" || cust[11] != "" {
		t.Errorf("custom row = %v", cust)
	}
	// 00:00 UTC at +540 is 09:00 the same day in Tokyo, whatever zone the account or the reader is in.
	if tokyo[0] != "2026-03-02 09:00:00" || tokyo[2] != "1m" {
		t.Errorf("tokyo row = %v", tokyo)
	}
}

func TestExportCSVPounds(t *testing.T) {
	conn := testDB(t)
	s := NewExportStore(conn)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "lbs", -300)
	recs := readCSV(t, s, uid)
	if recs[0][5] != "Weight (lb)" {
		t.Errorf("weight header = %q", recs[0][5])
	}
	if recs[1][5] != "45" || recs[2][5] != "220.46" {
		t.Errorf("weights = %q, %q", recs[1][5], recs[2][5])
	}
}

func TestExportCSVWorkoutWithoutOffsetUsesAccountZone(t *testing.T) {
	conn := testDB(t)
	s := NewExportStore(conn)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "lbs", 0)
	mustExec(t, conn, `UPDATE workouts SET tz_offset_minutes = NULL`)
	// 02:30 UTC on 1 March is 21:30 on 28 February in New York (EST).
	if got := readCSV(t, s, uid)[1][0]; got != "2026-02-28 21:30:00" {
		t.Errorf("date = %q", got)
	}
}

func TestFormatCSVDuration(t *testing.T) {
	for in, want := range map[int]string{0: "0m", 29: "0m", 30: "1m", 2700: "45m", 3600: "1h 0m", 3900: "1h 5m", 7384: "2h 3m"} {
		if got := FormatCSVDuration(in); got != want {
			t.Errorf("FormatCSVDuration(%d) = %q, want %q", in, got, want)
		}
	}
}
