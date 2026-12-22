package controllers

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/db"
)

func lastSets(t *testing.T, uid int64, query string) []map[string]any {
	t.Helper()
	c, w := newContext(uid, http.MethodGet, "/api/v1/exercises/last-sets"+query, nil)
	th.GetLastSets(c)
	var out []map[string]any
	for _, e := range historyDataOf(t, w).([]any) {
		out = append(out, e.(map[string]any))
	}
	return out
}

func repsOf(e map[string]any) string {
	out := ""
	for _, s := range e["sets"].([]any) {
		m := s.(map[string]any)
		out += fmt.Sprintf("%vx%v ", m["weight"], m["reps"])
	}
	return out
}

func TestGetLastSets_newestWorkoutPerExerciseWorkingSetsOnly(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	res, err := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES ('other@lyftr.local', 'x')`)
	if err != nil {
		t.Fatal(err)
	}
	other, _ := res.LastInsertId()
	bench, squat, unused := namedExercise(t, "Bench last"), namedExercise(t, "Squat last"), namedExercise(t, "Curl last")

	day := time.Date(2026, 3, 1, 23, 30, 0, 0, time.UTC)
	seedHistoryWorkout(t, uid, bench, day, 0, histSet{90, 5})
	newest := seedHistoryWorkout(t, uid, bench, day.AddDate(0, 0, 2), 120, histSet{100, 8}, histSet{105, 6})
	seedHistoryWorkout(t, uid, squat, day.AddDate(0, 0, 1), 0, histSet{140, 3})
	// A later workout with only a warm-up of the bench is not its last time.
	warm := seedHistoryWorkout(t, uid, bench, day.AddDate(0, 0, 3), 0, histSet{20, 10})
	if _, err := db.DB.Exec(`UPDATE sets SET is_warmup = 1 WHERE workout_exercise_id IN (SELECT id FROM workout_exercises WHERE workout_id = ?)`, warm); err != nil {
		t.Fatal(err)
	}
	// Another account's later workout never shows.
	seedHistoryWorkout(t, other, bench, day.AddDate(0, 0, 9), 0, histSet{999, 1})

	all := lastSets(t, uid, "")
	if len(all) != 2 {
		t.Fatalf("want bench and squat, got %v", all)
	}
	first := all[0]
	if int64(first["exercise_id"].(float64)) != bench || int64(first["workout_id"].(float64)) != newest ||
		repsOf(first) != "100x8 105x6 " || first["started_at"] != "2026-03-03T23:30:00Z" || first["tz_offset_minutes"].(float64) != 120 {
		t.Fatalf("bench: %v", first)
	}

	one := lastSets(t, uid, fmt.Sprintf("?ids=%d,%d", squat, unused))
	if len(one) != 1 || repsOf(one[0]) != "140x3 " {
		t.Fatalf("by ids: %v", one)
	}
	if none := lastSets(t, uid, "?ids="); len(none) != 0 {
		t.Fatalf("empty ids: %v", none)
	}
	if got := lastSets(t, other, fmt.Sprintf("?ids=%d,%d", bench, squat)); len(got) != 1 || repsOf(got[0]) != "999x1 " {
		t.Fatalf("other user: %v", got)
	}
}

func TestGetLastSets_badIDIs400(t *testing.T) {
	setupTestDB(t)
	c, w := newContext(createTestUser(t), http.MethodGet, "/api/v1/exercises/last-sets?ids=1,x", nil)
	th.GetLastSets(c)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("status %d", w.Code)
	}
}
