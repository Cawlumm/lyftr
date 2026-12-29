package stores

import (
	"github.com/Cawlumm/lyftr-backend/importer"
	"reflect"
	"strings"
	"testing"
)

// jsonFields lists the JSON keys a struct writes.
func jsonFields(v any) map[string]bool {
	out := map[string]bool{}
	rt := reflect.TypeOf(v)
	for i := 0; i < rt.NumField(); i++ {
		name, _, _ := strings.Cut(rt.Field(i).Tag.Get("json"), ",")
		if name != "" && name != "-" {
			out[name] = true
		}
	}
	return out
}

// Every column of a table written through a struct is either a field of that struct or named
// here with the reason it is left out. A column added to a table fails this until someone
// decides which: the same rule ExportClassifiesEveryTable holds for tables.
func TestExportCoversEveryColumnOfTheStructTables(t *testing.T) {
	const parentKey = "the key that nests it under its parent in the file"
	const catalogOnly = "describes the shared catalog row; a custom exercise has none of it"
	cases := []struct {
		table   string
		fields  any
		omitted map[string]string
	}{
		{"user_settings", ExportSettings{}, map[string]string{"user_id": "the caller's own id"}},
		{"workouts", ExportWorkout{}, map[string]string{
			"user_id":    "the caller's own id",
			"import_key": "server-side duplicate detection for the importer",
			"client_id":  "server-side duplicate detection for a retried save",
			"old_uid":    "bookkeeping for a restore",
		}},
		{"workout_exercises", ExportWorkoutExercise{}, map[string]string{"id": "server row id", "workout_id": parentKey, "exercise_id": "written as the exercise ref"}},
		{"sets", ExportSet{}, map[string]string{"id": "server row id", "workout_exercise_id": parentKey, "client_id": "server-side duplicate detection for a retried add"}},
		{"programs", ExportProgram{}, map[string]string{
			"user_id":   "the caller's own id",
			"client_id": "server-side duplicate detection for a retried starter plan",
			"old_uid":   "bookkeeping for a restore",
		}},
		{"program_days", ExportProgramDay{}, map[string]string{"program_id": parentKey, "client_id": "server-side duplicate detection for a retried add",
			"removed_at": "removed rows are left out of the file"}},
		{"program_exercises", ExportProgramExercise{}, map[string]string{
			"id": "server row id", "program_id": parentKey, "program_day_id": parentKey, "exercise_id": "written as the exercise ref",
			"client_id":  "server-side duplicate detection for a retried add",
			"removed_at": "removed rows are left out of the file", "removed_with": "bookkeeping for a restore",
		}},
		{"program_sets", ExportProgramSet{}, map[string]string{"id": "server row id", "program_exercise_id": parentKey,
			"first_weight": "which workouts say the weight; the weight itself is exported", "first_reps": "with first_weight"}},
		{"exercise_tracking_overrides", ExportTrackingOverride{}, map[string]string{
			"user_id": "the caller's own id", "exercise_id": "written as the exercise ref",
		}},
		{"exercises", ExportCustomExercise{}, map[string]string{
			"owner_user_id": "the caller's own id", "oedb_id": catalogOnly, "slug": catalogOnly, "image_url": catalogOnly, "image_url_end": catalogOnly, "video_url": catalogOnly,
			"upstream_missing_at": catalogOnly, "photo_id": "an uploaded picture, not row data",
		}},
	}
	conn := testDB(t)
	for _, tc := range cases {
		fields := jsonFields(tc.fields)
		rows, err := conn.Query(`SELECT name FROM pragma_table_info(?)`, tc.table)
		if err != nil {
			t.Fatal(err)
		}
		cols := map[string]bool{}
		for rows.Next() {
			var c string
			if err := rows.Scan(&c); err != nil {
				t.Fatal(err)
			}
			cols[c] = true
			_, omitted := tc.omitted[c]
			switch {
			case fields[c] && omitted:
				t.Errorf("%s.%s is exported and also listed as omitted", tc.table, c)
			case !fields[c] && !omitted:
				t.Errorf("%s.%s is neither exported nor in the omitted list for its table: export it, or say why not", tc.table, c)
			}
		}
		rows.Close()
		if len(cols) == 0 {
			t.Fatalf("table %s has no columns", tc.table)
		}
		for c := range tc.omitted {
			if !cols[c] {
				t.Errorf("%s lists omitted column %s, which is not a column", tc.table, c)
			}
		}
	}
}

func TestCSVTextCellGuardsFormulasAndIsReversible(t *testing.T) {
	for in, want := range map[string]string{
		"=1+1": "'=1+1", "+1": "'+1", "-1": "'-1", "@x": "'@x", "\tx": "'\tx", "\rx": "'\rx",
		"'=x": "''=x", "''-x": "'''-x", "'''@x": "''''@x", "''=x": "'''=x", "'-": "''-", "plain": "plain", "": "", "'plain": "'plain", "a=b": "a=b",
	} {
		got := CSVTextCell(in)
		if got != want {
			t.Errorf("CSVTextCell(%q) = %q, want %q", in, got, want)
		}
		if back := importer.UnescapeText(got); back != in {
			t.Errorf("round trip of %q gave %q", in, back)
		}
	}
}

func TestExportProgramSetsCarryTheirDurationAndDistanceTargets(t *testing.T) {
	conn := testDB(t)
	s := NewExportStore(conn)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "lbs", 0)
	mustExec(t, conn, `UPDATE program_sets SET target_duration = 90, target_distance = 1500.5`)
	doc, _ := exportJSON(t, s, uid)
	set := walk(doc, "programs[].days[].exercises[].sets")[0].(map[string]any)
	if set["target_duration"] != float64(90) || set["target_distance"] != 1500.5 {
		t.Errorf("program set = %v", set)
	}
}

func TestExportCSVKeepsAnEmptyExerciseAndAnEmptyWorkout(t *testing.T) {
	conn := testDB(t)
	s := NewExportStore(conn)
	uid := seedExportAccount(t, conn, "a@x.com", "A", "lbs", 0)
	cat := mustExec(t, conn, `INSERT INTO exercises (name) VALUES ('Lonely')`)
	var first int64
	if err := conn.QueryRow(`SELECT id FROM workouts WHERE user_id = ?`, uid).Scan(&first); err != nil {
		t.Fatal(err)
	}
	mustExec(t, conn, `INSERT INTO workout_exercises (workout_id, exercise_id, order_index) VALUES (?, ?, 2)`, first, cat)
	mustExec(t, conn, `INSERT INTO workouts (user_id, name, duration, started_at, tz_offset_minutes) VALUES (?, 'Empty', 20, '2026-03-02 10:00:00', 0)`, uid)
	recs := readCSV(t, s, uid)
	if recs[0][len(recs[0])-1] != "UTC Offset" || recs[0][12] != "Superset" || recs[0][13] != "Tracking Type" {
		t.Fatalf("header = %v", recs[0])
	}
	var lonely, empty []string
	for _, r := range recs[1:] {
		switch {
		case r[3] == "Lonely":
			lonely = r
		case r[1] == "Empty":
			empty = r
		}
	}
	if lonely == nil || lonely[4] != "" || lonely[14] != "3900" || lonely[15] != "+00:00" {
		t.Errorf("exercise with no sets = %v", lonely)
	}
	if empty == nil || empty[3] != "" || empty[2] != "0m" || empty[14] != "20" {
		t.Errorf("workout with no exercises = %v", empty)
	}
}
