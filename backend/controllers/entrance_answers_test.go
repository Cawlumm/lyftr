package controllers

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
)

// answers seeds a program and three workouts of it, and reads each handler's answer as text.
type answers struct {
	t       *testing.T
	uid     int64
	program int64
	day     int64
	ex      int64
	ids     []int64
}

func newAnswers(t *testing.T) *answers {
	t.Helper()
	setupTestDB(t)
	a := &answers{t: t, uid: createTestUser(t), ex: createTestExercise(t)}
	exec := func(q string, args ...any) int64 {
		t.Helper()
		res, err := db.DB.Exec(q, args...)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	exec(`INSERT INTO exercise_translations (exercise_id, locale, name) VALUES (?, 'es', 'Prensa')`, a.ex)
	a.program = exec(`INSERT INTO programs (user_id, name) VALUES (?, 'P')`, a.uid)
	a.day = exec(`INSERT INTO program_days (program_id, order_index, name) VALUES (?, 0, 'A')`, a.program)
	for i, w := range []struct {
		name, at string
		weight   int
	}{{"Push one", "2026-03-01 12:00:00", 100}, {"Legs", "2026-03-02 12:00:00", 110}, {"Push two", "2026-03-03 12:00:00", 120}} {
		id := exec(`INSERT INTO workouts (user_id, name, started_at, duration, program_id, program_day_id) VALUES (?, ?, ?, ?, ?, ?)`,
			a.uid, w.name, w.at, 60+i, a.program, a.day)
		block := exec(`INSERT INTO workout_exercises (workout_id, exercise_id) VALUES (?, ?)`, id, a.ex)
		exec(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight) VALUES (?, 1, 5, ?)`, block, w.weight)
		a.ids = append(a.ids, id)
	}
	return a
}

func (a *answers) list(query string) string {
	a.t.Helper()
	code, resp := get(a.t, a.uid, th.ListWorkoutSummaries, query, "")
	if code != http.StatusOK {
		a.t.Fatalf("%s: %d %v", query, code, resp)
	}
	var names []string
	for _, w := range resp["data"].([]any) {
		names = append(names, fmt.Sprint(w.(map[string]any)["name"]))
	}
	return strings.Join(names, ",")
}

func TestSummariesAnswer(t *testing.T) {
	a := newAnswers(t)
	all := "Push two,Legs,Push one"
	last := a.ids[2]
	for query, want := range map[string]string{
		"":                              all,
		"from=2026-03-02":               "Push two,Legs",
		"to=2026-03-02":                 "Legs,Push one",
		"from=2026-03-02&to=2026-03-02": "Legs",
		"from=2026-03-03&to=2026-03-01": "",
		"q=push":                        "Push two,Push one",
		"limit=1":                       "Push two",
		"limit=1&offset=1":              "Legs",
		"limit=9999":                    all,
		"before=2026-03-02":             "Push one",
		fmt.Sprintf("before=2026-03-03&before_id=%d", last): "Legs,Push one",
		"before=2026-03-02&before_id=999":                   "Legs,Push one",
	} {
		if got := a.list(query); got != want {
			a.t.Errorf("%q: %q, want %q", query, got, want)
		}
	}
	for query, code := range map[string]string{"before=x": "INVALID_DATE", "before_id=x": "INVALID_ID"} {
		if status, resp := get(t, a.uid, th.ListWorkoutSummaries, query, ""); status != 400 || resp["code"] != code {
			t.Errorf("%s: %d %v", query, status, resp)
		}
	}
}

// A limit above the cap is the cap, not the default.
func TestEntranceLimitsStopAtTheCap(t *testing.T) {
	a := newAnswers(t)
	for i := range 60 {
		if _, err := db.DB.Exec(`INSERT INTO workouts (user_id, name, started_at, program_id, program_day_id) VALUES (?, 'x', ?, ?, ?)`,
			a.uid, fmt.Sprintf("2025-01-01 %02d:%02d:00", i/60, i%60), a.program, a.day); err != nil {
			t.Fatal(err)
		}
	}
	rounds := func(query string) int {
		_, resp := get(t, a.uid, th.GetProgramRounds, query, fmt.Sprint(a.program))
		return len(resp["data"].(map[string]any)["rounds"].([]any))
	}
	if got := rounds("limit=999"); got != 52 {
		t.Errorf("rounds %d", got)
	}
	if got := rounds(""); got != 12 {
		t.Errorf("rounds by default %d", got)
	}
	if got := rounds("limit=2&offset=62"); got != 1 {
		t.Errorf("the last page %d", got)
	}
	if got := strings.Count(a.list("limit=401"), ",") + 1; got != 63 {
		t.Errorf("summaries %d", got)
	}
	if got := strings.Count(a.list(""), ",") + 1; got != 50 {
		t.Errorf("summaries by default %d", got)
	}
}

func TestOneSummaryAnswer(t *testing.T) {
	a := newAnswers(t)
	code, resp := get(t, a.uid, th.GetWorkoutSummary, "locale=es", fmt.Sprint(a.ids[2]))
	if code != http.StatusOK {
		t.Fatal(code, resp)
	}
	w := resp["data"].(map[string]any)
	best := w["bests"].([]any)[0].(map[string]any)
	var set int64
	if err := db.DB.QueryRow(`SELECT MAX(id) FROM sets`).Scan(&set); err != nil {
		t.Fatal(err)
	}
	want := fmt.Sprint(map[string]any{"name": "Push two", "day": "2026-03-03", "duration": 62.0, "volume_lbs": 600.0})
	got := fmt.Sprint(map[string]any{"name": w["name"], "day": w["day"], "duration": w["duration"], "volume_lbs": w["volume_lbs"]})
	if got != want || w["program_day_id"] != float64(a.day) || w["program_id"] != float64(a.program) || best["name"] != "Prensa" || best["set_id"] != float64(set) {
		t.Fatalf("%v", w)
	}
}

func TestBestsAnswer(t *testing.T) {
	a := newAnswers(t)
	code, resp := get(t, a.uid, th.GetBests, "date=2026-03-03&locale=es", "")
	if code != http.StatusOK {
		t.Fatal(code, resp)
	}
	data := resp["data"].(map[string]any)
	e := data["exercises"].([]any)[0].(map[string]any)
	if data["date"] != "2026-03-03" || e["name"] != "Prensa" || e["heaviest"] != 120.0 || e["sets_4"] != 3.0 || e["best_set"].(map[string]any)["day"] != "2026-03-03" {
		t.Fatalf("%v", data)
	}
}

func TestRoundsAnswer(t *testing.T) {
	a := newAnswers(t)
	code, resp := get(t, a.uid, th.GetProgramRounds, "limit=2", fmt.Sprint(a.program))
	if code != http.StatusOK {
		t.Fatal(code, resp)
	}
	data := resp["data"].(map[string]any)
	first := data["rounds"].([]any)[0].(map[string]any)
	w := first["workouts"].([]any)[0].(map[string]any)
	if data["more"] != true || first["began"] != "2026-03-03" || first["current"] != false || w["workout_id"] != float64(a.ids[2]) || w["program_day_id"] != float64(a.day) {
		t.Fatalf("%v", data)
	}
}
