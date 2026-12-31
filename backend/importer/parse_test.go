package importer

import (
	"os"
	"strings"
	"testing"
)

func load(t *testing.T, name string) *File {
	t.Helper()
	data, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	f, err := Parse(data)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return f
}

func TestSetRowsComma(t *testing.T) {
	f := load(t, "set_rows_comma.csv")
	if f.Format != FormatSetRows || f.Unit != "" || !f.NeedsDistanceUnit || f.DistanceUnit != "" {
		t.Fatalf("format %q unit %q distance %q needs %v, want set_rows and no units (headers say only Weight and Distance)", f.Format, f.Unit, f.DistanceUnit, f.NeedsDistanceUnit)
	}
	if len(f.Workouts) != 2 {
		t.Fatalf("workouts = %d", len(f.Workouts))
	}
	w := f.Workouts[0]
	if w.Title != "Push Day" || w.Duration != 3900 || w.Notes != "Heavy day" || w.Wall.Format("2006-01-02 15:04:05") != "2026-03-01 18:30:00" {
		t.Errorf("workout = %+v", w)
	}
	if len(w.Exercises) != 3 {
		t.Fatalf("exercises = %d", len(w.Exercises))
	}
	bench := w.Exercises[0]
	if bench.Notes != "Felt good" || len(bench.Sets) != 3 || bench.Sets[1].Weight != 62.5 || bench.Sets[1].RPE != 8.5 {
		t.Errorf("bench = %+v", bench)
	}
	run := f.Workouts[1]
	if run.Duration != 2700 || run.Exercises[0].Sets[0].Distance != 5 || run.Exercises[0].Sets[0].Seconds != 1500 {
		t.Errorf("run = %+v", run)
	}
	ScaleDistance(f, "km")
	if f.NeedsDistanceUnit || f.Workouts[1].Exercises[0].Sets[0].Distance != 5000 {
		t.Errorf("scaled run = %+v needs %v", f.Workouts[1].Exercises[0].Sets[0], f.NeedsDistanceUnit)
	}
	// Zero reps, weight and distance are absent, not values.
	if s := run.Exercises[1].Sets[0]; s.Reps != 0 || s.Weight != 0 || s.Seconds != 60 {
		t.Errorf("plank set = %+v", s)
	}
}

func TestSetRowsSemicolon(t *testing.T) {
	f := load(t, "set_rows_semicolon.csv")
	if f.Unit != "kg" {
		t.Fatalf("unit = %q", f.Unit)
	}
	w := f.Workouts[0]
	if w.Title != "Leg Day; heavy" || w.Duration != 3720 || w.Notes != "Quads, glutes" {
		t.Errorf("workout = %+v", w)
	}
	sets := w.Exercises[0].Sets
	if len(sets) != 4 || !sets[0].Warmup || sets[0].Weight != 40 {
		t.Fatalf("sets = %+v", sets)
	}
	if sets[1].Warmup || sets[1].Weight != 62.5 || sets[1].RPE != 7.5 {
		t.Errorf("decimal comma set = %+v", sets[1])
	}
	if sets[3].Warmup || sets[3].Weight != 50 {
		t.Errorf("drop set = %+v", sets[3])
	}
	if w.Exercises[0].Notes != "Depth ok" {
		t.Errorf("first non-empty exercise note = %q", w.Exercises[0].Notes)
	}
	if got := f.Warnings; len(got) != 1 || got[0].Code != WarnSetTypeFlattened || got[0].Count != 1 {
		t.Errorf("warnings = %+v", got)
	}
}

func TestSetRowsUnitHeader(t *testing.T) {
	f := load(t, "set_rows_unit_header.csv")
	if f.Unit != "lb" {
		t.Errorf("unit = %q", f.Unit)
	}
}

func TestTypedSetRows(t *testing.T) {
	kg, lbs := load(t, "typed_set_rows_kg.csv"), load(t, "typed_set_rows_lbs.csv")
	if kg.Format != FormatTypedSetRows || kg.Unit != "kg" || lbs.Unit != "lb" {
		t.Fatalf("formats/units: %q %q / %q", kg.Format, kg.Unit, lbs.Unit)
	}
	w := kg.Workouts[0]
	if w.Title != "Upper A" || w.Notes != "Good session" || w.Duration != 65*60 || w.Wall.Format("2006-01-02 15:04") != "2026-03-01 18:30" {
		t.Errorf("workout = %+v", w)
	}
	bench := w.Exercises[0]
	if len(bench.Sets) != 3 || !bench.Sets[0].Warmup || bench.Sets[2].Warmup || bench.Notes != "Pause reps" {
		t.Errorf("bench = %+v", bench)
	}
	if bench.Sets[1].RPE != 8 {
		t.Errorf("rpe = %v", bench.Sets[1].RPE)
	}
	got := kg.Warnings
	if len(got) != 2 || got[0] != (Warning{WarnSetTypeFlattened, 1, "failure"}) || got[1] != (Warning{WarnSetTypeFlattened, 1, "dropset"}) {
		t.Errorf("warnings = %+v, want one per type with its own count", got)
	}
	// Lat Pulldown and Seated Cable Row share superset_id 1; Face Pull's lone id is its own group.
	groups := []int{}
	for _, e := range w.Exercises {
		groups = append(groups, e.Superset)
	}
	want := []int{0, 0, 0, 1, 1, 2}
	for i := range want {
		if groups[i] != want[i] {
			t.Fatalf("groups = %v, want %v", groups, want)
		}
	}
	km := kg.Workouts[1].Exercises[0].Sets[0]
	mi := lbs.Workouts[1].Exercises[0].Sets[0]
	if km.Distance != 5000 || mi.Distance != 8046.72 || km.Seconds != 1800 {
		t.Errorf("distance km %v mi %v seconds %v", km.Distance, mi.Distance, km.Seconds)
	}
}

func TestSupersetIDReusedAfterAGapIsANewGroup(t *testing.T) {
	csv := "title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe\n" +
		"W,2026-01-01 10:00:00,,,A,5,,0,normal,1,1,0,0,\n" +
		"W,2026-01-01 10:00:00,,,B,5,,0,normal,1,1,0,0,\n" +
		"W,2026-01-01 10:00:00,,,C,,,0,normal,1,1,0,0,\n" +
		"W,2026-01-01 10:00:00,,,D,5,,0,normal,1,1,0,0,\n"
	f, err := Parse([]byte(csv))
	if err != nil {
		t.Fatal(err)
	}
	var got []int
	for _, e := range f.Workouts[0].Exercises {
		got = append(got, e.Superset)
	}
	if want := []int{1, 1, 0, 2}; len(got) != 4 || got[0] != want[0] || got[1] != want[1] || got[2] != want[2] || got[3] != want[3] {
		t.Errorf("groups = %v, want %v", got, want)
	}
}

func TestSetRowsDistanceHeaderNamesTheUnit(t *testing.T) {
	csv := "Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps,Distance (km),Seconds\n" +
		"2026-03-01 18:30:00,Run,25m,Running,1,0,0,5,1500\n"
	f, err := Parse([]byte(csv))
	if err != nil {
		t.Fatal(err)
	}
	if f.NeedsDistanceUnit || f.DistanceUnit != "km" || f.Workouts[0].Exercises[0].Sets[0].Distance != 5000 {
		t.Errorf("km header: needs %v unit %q distance %v", f.NeedsDistanceUnit, f.DistanceUnit, f.Workouts[0].Exercises[0].Sets[0].Distance)
	}
	csv = "Date,Workout Name,Duration,Exercise Name,Set Order,Weight (lb),Reps,Distance (mi),Seconds\n" +
		"2026-03-01 18:30:00,Run,25m,Running,1,0,0,1,600\n"
	f, err = Parse([]byte(csv))
	if err != nil {
		t.Fatal(err)
	}
	if f.NeedsDistanceUnit || f.DistanceUnit != "mi" || f.Workouts[0].Exercises[0].Sets[0].Distance != 1609.34 {
		t.Errorf("mi header: needs %v unit %q distance %v", f.NeedsDistanceUnit, f.DistanceUnit, f.Workouts[0].Exercises[0].Sets[0].Distance)
	}
}

func TestLyftrExport(t *testing.T) {
	f := load(t, "lyftr_export.csv")
	if f.Format != FormatSetRows || f.Unit != "kg" {
		t.Fatalf("format %q unit %q", f.Format, f.Unit)
	}
	w := f.Workouts[0]
	sets := w.Exercises[0].Sets
	if !sets[0].Warmup || sets[1].Warmup || sets[1].Distance != 100 || sets[1].Seconds != 30 || len(sets) != 3 {
		t.Errorf("sets = %+v", sets)
	}
	if w.Duration != 3900 || w.Exercises[0].Notes != "note-A" || w.Notes != "felt good A" {
		t.Errorf("workout = %+v", w)
	}
	if len(f.Warnings) != 0 {
		t.Errorf("warnings = %+v", f.Warnings)
	}
}

func TestDurations(t *testing.T) {
	for in, want := range map[string]int{
		"1h 5m": 3900, "45m": 2700, "1h": 3600, "1h 5m 30s": 3930, "01:02:00": 3720, "62:10": 3730,
		"90": 90, "": 0, "0m": 0, "2h 0m": 7200,
	} {
		got, ok := ParseDuration(in)
		if !ok || got != want {
			t.Errorf("ParseDuration(%q) = %d, %v, want %d", in, got, ok, want)
		}
	}
	for _, bad := range []string{"soon", "1x", "-5", "1:2:3:4", "h", "nan", "nan:10", "1:inf", "1e300", "1e300:00"} {
		if _, ok := ParseDuration(bad); ok {
			t.Errorf("ParseDuration(%q) should not parse", bad)
		}
	}
}

func TestDateLayouts(t *testing.T) {
	for in, want := range map[string]string{
		"2026-03-01 18:30":          "2026-03-01 18:30:00",
		"2026-03-01T18:30:00":       "2026-03-01 18:30:00",
		"1 Mar 2026, 18:30":         "2026-03-01 18:30:00",
		"1 Mar 2026, 6:30 PM":       "2026-03-01 18:30:00",
		"March 1, 2026, 6:30 PM":    "2026-03-01 18:30:00",
		"2026-03-01T18:30:00-05:00": "2026-03-01 18:30:00",
		"31.12.2025 18:30":          "2025-12-31 18:30:00",
		"31.12.2025 18:30:15":       "2025-12-31 18:30:15",
		"31.12.2025 6:30 PM":        "2025-12-31 18:30:00",
		"31.12.2025":                "2025-12-31 00:00:00",
		"1.2.2025":                  "2025-02-01 00:00:00",
	} {
		w, _, ok := parseWhen(in, "")
		if !ok || w.Format("2006-01-02 15:04:05") != want {
			t.Errorf("parseWhen(%q) = %v, %v, want %s", in, w, ok, want)
		}
	}
	if _, abs, _ := parseWhen("2026-03-01T18:30:00-05:00", ""); abs == nil {
		t.Error("an offset in the file should be kept")
	}
	if w, _, ok := parseWhen("31.13.2025", ""); ok {
		t.Errorf("parseWhen(31.13.2025) = %v, want it refused", w)
	}
}

func TestDottedDatesAreDayFirst(t *testing.T) {
	f, err := ParseWithOrder([]byte("Date;Workout Name;Exercise Name;Set Order;Weight (kg);Reps\n"+
		"03.04.2025 18:30;Push;Squat;1;62,5;5\n"+
		"03.04.2025 18:30;Push;Squat;2;65;5\n"+
		"31.12.2025 7:05;Pull;Row;1;40;8\n"), OrderMDY)
	if err != nil {
		t.Fatal(err)
	}
	if len(f.Workouts) != 2 || len(f.Warnings) != 0 || f.NeedsDateOrder || f.DateOrder != "" {
		t.Fatalf("file = %+v", f)
	}
	push, pull := f.Workouts[0], f.Workouts[1]
	if got := push.Wall.Format("2006-01-02 15:04"); got != "2025-04-03 18:30" || push.SetCount() != 2 || push.Exercises[0].Sets[0].Weight != 62.5 {
		t.Errorf("push = %s %+v", got, push)
	}
	if got := pull.Wall.Format("2006-01-02 15:04"); got != "2025-12-31 07:05" {
		t.Errorf("pull = %s", got)
	}
}

func TestRejects(t *testing.T) {
	if _, err := Parse([]byte("a,b,c\n1,2,3\n")); err != ErrUnknownFormat {
		t.Errorf("other csv = %v", err)
	}
	if _, err := Parse([]byte("")); err != ErrEmptyFile {
		t.Errorf("empty = %v", err)
	}
	head := "Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps\n"
	if _, err := Parse([]byte(head)); err != ErrEmptyFile {
		t.Errorf("header only = %v", err)
	}
	f, err := Parse([]byte("\ufeff" + head + "not a date,W,,Squat,1,5,5\n2026-01-01 10:00:00,W,,Squat,Rest Timer,,\n2026-01-01 10:00:00,W,,Squat,1,x,5\n"))
	if err != nil || len(f.Workouts) != 1 || len(f.Workouts[0].Exercises[0].Sets) != 1 {
		t.Fatalf("bom + bad rows: %v %+v", err, f)
	}
	codes := []string{}
	for _, w := range f.Warnings {
		codes = append(codes, w.Code)
	}
	if strings.Join(codes, ",") != WarnWorkoutNoDate+","+WarnUnreadableValue {
		t.Errorf("warnings = %v", codes)
	}
}

func TestKeyIgnoresTheZone(t *testing.T) {
	a := load(t, "set_rows_comma.csv").Workouts[0]
	b := load(t, "set_rows_comma.csv").Workouts[0]
	if a.Key(FormatSetRows) != b.Key(FormatSetRows) || a.Key(FormatSetRows) == a.Key(FormatTypedSetRows) {
		t.Error("key should be stable per format")
	}
	if a.Key(FormatSetRows) == load(t, "set_rows_comma.csv").Workouts[1].Key(FormatSetRows) {
		t.Error("different workouts share a key")
	}
}

func TestSetRowsFlattenedDetailIsNormalised(t *testing.T) {
	body := setRowsHead + "2026-01-01 10:00:00,W,,Squat,D,5,5\n2026-01-01 10:00:00,W,,Squat,d,5,5\n2026-01-01 10:00:00,W,,Squat,F,5,5\n2026-01-01 10:00:00,W,,Squat,x,5,5\n"
	f, err := Parse([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	want := Warnings{{WarnSetTypeFlattened, 2, "dropset"}, {WarnSetTypeFlattened, 1, "failure"}, {WarnSetTypeFlattened, 1, "other"}}
	if len(f.Warnings) != len(want) {
		t.Fatalf("warnings = %+v, want %+v", f.Warnings, want)
	}
	for i := range want {
		if f.Warnings[i] != want[i] {
			t.Errorf("warning %d = %+v, want %+v", i, f.Warnings[i], want[i])
		}
	}
}

func TestTypedSetRowsUnknownSetTypeIsOther(t *testing.T) {
	body := "title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe\n" +
		"A,\"1 Mar 2026, 18:30\",\"1 Mar 2026, 19:30\",,Squat,,,0,amrap,50,5,,,\n" +
		"A,\"1 Mar 2026, 18:30\",\"1 Mar 2026, 19:30\",,Squat,,,1,dropset,50,5,,,\n"
	f, err := Parse([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	if len(f.Warnings) != 2 || f.Warnings[0].Detail != "other" || f.Warnings[1].Detail != "dropset" {
		t.Errorf("warnings = %+v", f.Warnings)
	}
}

func TestSetTypeWarningsCountPerType(t *testing.T) {
	body := setRowsHead + "2026-01-01 10:00:00,W,,Squat,D,5,5\n2026-01-01 10:00:00,W,,Squat,D,5,5\n2026-01-01 10:00:00,W,,Squat,F,5,5\n"
	f, err := Parse([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	if len(f.Warnings) != 2 || f.Warnings[0] != (Warning{WarnSetTypeFlattened, 2, "dropset"}) || f.Warnings[1] != (Warning{WarnSetTypeFlattened, 1, "failure"}) {
		t.Errorf("warnings = %+v", f.Warnings)
	}
}
