package controllers

import (
	"bytes"
	"fmt"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/stores"
)

func rtExec(t *testing.T, q string, args ...any) int64 {
	t.Helper()
	res, err := db.DB.Exec(q, args...)
	if err != nil {
		t.Fatalf("%s: %v", q, err)
	}
	id, _ := res.LastInsertId()
	return id
}

// workoutDump lists everything a workout holds, one line each, so two accounts' histories
// compare field by field. Weights are shown to a hundredth: the CSV writes kg to two places.
func workoutDump(t *testing.T, uid int64) []string {
	t.Helper()
	rows, err := db.DB.Query(`SELECT w.name, w.notes, w.duration, replace(substr(w.started_at, 1, 19), 'T', ' '), COALESCE(w.tz_offset_minutes, -1),
			COALESCE(e.name, ''), COALESCE(we.order_index, -1), COALESCE(we.notes, ''), COALESCE(we.superset_group, 0), COALESCE(e.tracking_type, ''),
			COALESCE(s.set_number, 0), COALESCE(s.reps, 0), COALESCE(s.weight, 0), COALESCE(s.duration, 0), COALESCE(s.distance, 0), COALESCE(s.rpe, 0), COALESCE(s.is_warmup, 0)
		FROM workouts w
		LEFT JOIN workout_exercises we ON we.workout_id = w.id
		LEFT JOIN exercises e ON e.id = we.exercise_id
		LEFT JOIN sets s ON s.workout_exercise_id = we.id
		WHERE w.user_id = ? ORDER BY w.started_at, w.id, we.order_index, s.set_number`, uid)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var wName, wNotes, started, eName, eNotes, tracking string
		var dur, tz, order, group, setNum, reps, sDur, warm int
		var weight, dist, rpe float64
		if err := rows.Scan(&wName, &wNotes, &dur, &started, &tz, &eName, &order, &eNotes, &group, &tracking, &setNum, &reps, &weight, &sDur, &dist, &rpe, &warm); err != nil {
			t.Fatal(err)
		}
		out = append(out, fmt.Sprintf("%q %q %d %s tz%d | %q #%d %q ss%d %s | set%d reps%d w%.2f s%d d%.2f rpe%.1f warm%d",
			wName, wNotes, dur, started, tz, eName, order, eNotes, group, tracking, setNum, reps, weight, sDur, dist, rpe, warm))
	}
	return out
}

func TestExportCSVRoundTripsThroughImport(t *testing.T) {
	setupTestDB(t)
	a := createTestUser(t)
	rtExec(t, `INSERT INTO user_settings (user_id, weight_unit, distance_unit, timezone) VALUES (?, 'kg', 'km', 'America/New_York')`, a)
	bench := rtExec(t, `INSERT INTO exercises (name, slug, muscle_group, category, equipment) VALUES ('Bench Press', 'bench-press', 'chest', 'strength', 'barbell')`)
	row := rtExec(t, `INSERT INTO exercises (name, slug, muscle_group, category, equipment) VALUES ('Cable Row', 'cable-row', 'back', 'strength', 'cable')`)
	plank := rtExec(t, `INSERT INTO exercises (name, slug, muscle_group, category, equipment, tracking_type) VALUES ('Plank', 'plank', 'abdominals', 'strength', 'other', 'time')`)
	hold := rtExec(t, `INSERT INTO exercises (name, owner_user_id, muscle_group, category, equipment, tracking_type) VALUES ('Wall Hold', ?, 'abdominals', 'strength', 'other', 'time')`, a)
	burn := rtExec(t, `INSERT INTO exercises (name, owner_user_id, muscle_group, category, equipment, tracking_type) VALUES ('=Cardio Burn', ?, 'quadriceps', 'cardio', 'other', 'distance_time')`, a)
	// The account's own choice for a catalog exercise is the effective type the file carries.
	rtExec(t, `INSERT INTO exercise_tracking_overrides (user_id, exercise_id, tracking_type) VALUES (?, ?, 'reps')`, a, row)

	w1 := rtExec(t, `INSERT INTO workouts (user_id, name, notes, duration, started_at, tz_offset_minutes) VALUES (?, '=SUM(1+1)', '+call me', 45, '2026-03-01 23:30:00', -300)`, a)
	addEx := func(w int64, ex int64, order int, notes string, group any) int64 {
		return rtExec(t, `INSERT INTO workout_exercises (workout_id, exercise_id, order_index, notes, superset_group) VALUES (?, ?, ?, ?, ?)`, w, ex, order, notes, group)
	}
	addSet := func(we int64, n, reps int, weight float64, dur int, dist, rpe float64, warm int) {
		rtExec(t, `INSERT INTO sets (workout_exercise_id, set_number, reps, weight, duration, distance, rpe, is_warmup) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			we, n, reps, weight, dur, dist, rpe, warm)
	}
	we0 := addEx(w1, bench, 0, "@tempo", 1)
	addSet(we0, 1, 10, 20*2.20462, 0, 0, 0, 1)
	addSet(we0, 2, 5, 60*2.20462, 0, 0, 8.5, 0)
	addSet(we0, 3, 5, 62.5*2.20462, 0, 0, 9, 0)
	we1 := addEx(w1, row, 1, "", 1)
	addSet(we1, 1, 12, 40*2.20462, 0, 0, 0, 0)
	we2 := addEx(w1, hold, 2, "", 2)
	addSet(we2, 1, 0, 0, 60, 0, 0, 0)
	we3 := addEx(w1, burn, 3, "'+quoted", 2)
	addSet(we3, 1, 0, 0, 1500, 5000, 0, 0)
	addEx(w1, plank, 4, "no sets yet", nil)
	// Same-name neighbours stay separate exercises: an empty one, then two with sets.
	for i := 5; i <= 6; i++ {
		addSet(addEx(w1, plank, i, "", nil), 1, 0, 0, 30+i, 0, 0, 0)
	}
	rtExec(t, `INSERT INTO workouts (user_id, name, notes, duration, started_at, tz_offset_minutes) VALUES (?, 'Rest day', '', 20, '2026-03-03 15:00:00', -300)`, a)

	var csvBuf bytes.Buffer
	if err := stores.NewExportStore(db.DB).WriteWorkoutsCSV(&csvBuf, a); err != nil {
		t.Fatal(err)
	}
	file := csvBuf.Bytes()
	for _, want := range []string{"'=SUM(1+1)", "'+call me", "'@tempo", "''+quoted", "'=Cardio Burn", "Rest day"} {
		if !strings.Contains(string(file), want) {
			t.Errorf("csv lacks %q:\n%s", want, file)
		}
	}

	b := importOtherUser(t)
	opts := map[string]any{"mapping": map[string]any{
		"Bench Press": bench, "Cable Row": row, "Plank": plank,
		"Wall Hold":    map[string]any{"new": map[string]any{"muscle_group": "abdominals", "category": "strength", "equipment": "other"}},
		"=Cardio Burn": map[string]any{"new": map[string]any{"muscle_group": "quadriceps", "category": "cardio", "equipment": "other"}},
	}}
	code, body := postImport(t, b, false, file, opts)
	if code != 200 || importDataOf(body)["imported"] != float64(2) || importDataOf(body)["created_exercises"] != float64(2) {
		t.Fatalf("import = %d %v", code, body)
	}

	got, want := workoutDump(t, b), workoutDump(t, a)
	if len(got) != len(want) {
		t.Fatalf("lines = %d, want %d\n got: %q\nwant: %q", len(got), len(want), got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("line %d\n got: %s\nwant: %s", i, got[i], want[i])
		}
	}
	// The effective type travels in the file; an existing exercise is left as it is, so the
	// account's own override does not become one on the importing side.
	if !strings.Contains(string(file), "Cable Row") || !strings.Contains(string(file), ",reps,") {
		t.Errorf("csv does not carry the overridden tracking type:\n%s", file)
	}
	if n := count(t, `SELECT COUNT(*) FROM exercise_tracking_overrides WHERE user_id = ?`, b); n != 0 {
		t.Errorf("import wrote %d tracking overrides", n)
	}
}
