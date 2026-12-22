package controllers

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/db"
)

func lastSets(t *testing.T, uid int64) []map[string]any {
	t.Helper()
	c, w := newContext(uid, http.MethodGet, "/api/v1/exercises/last-sets", nil)
	th.GetLastSets(c)
	var out []map[string]any
	data := historyDataOf(t, w).(map[string]any)
	if int64(data["user_id"].(float64)) != uid {
		t.Fatalf("whose answer: %v", data["user_id"])
	}
	for _, e := range data["exercises"].([]any) {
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
	bench, squat := namedExercise(t, "Bench last"), namedExercise(t, "Squat last")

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

	all := lastSets(t, uid)
	if len(all) != 2 {
		t.Fatalf("want bench and squat, got %v", all)
	}
	first := all[0]
	if int64(first["exercise_id"].(float64)) != bench || int64(first["workout_id"].(float64)) != newest ||
		repsOf(first) != "100x8 105x6 " || first["started_at"] != "2026-03-03T23:30:00Z" || first["tz_offset_minutes"].(float64) != 120 {
		t.Fatalf("bench: %v", first)
	}

	if got := lastSets(t, other); len(got) != 1 || repsOf(got[0]) != "999x1 " {
		t.Fatalf("other user: %v", got)
	}
}

// By when the workout was, not when it was typed in; the same start twice goes to the later row.
func TestGetLastSets_backdatedAndSameStart(t *testing.T) {
	setupTestDB(t)
	uid, bench := createTestUser(t), namedExercise(t, "Bench order")
	day := time.Date(2026, 3, 10, 8, 0, 0, 0, time.UTC)
	seedHistoryWorkout(t, uid, bench, day, 0, histSet{100, 5})
	seedHistoryWorkout(t, uid, bench, day.AddDate(0, 0, -5), 0, histSet{60, 5})
	if got := repsOf(lastSets(t, uid)[0]); got != "100x5 " {
		t.Fatalf("backdated: %s", got)
	}
	seedHistoryWorkout(t, uid, bench, day, 0, histSet{110, 5})
	if got := repsOf(lastSets(t, uid)[0]); got != "110x5 " {
		t.Fatalf("same start: %s", got)
	}
}

// Two blocks of one exercise follow each other in the order done, which is not the order stored.
func TestGetLastSets_twoBlocks(t *testing.T) {
	setupTestDB(t)
	uid, bench := createTestUser(t), namedExercise(t, "Bench blocks")
	wid := seedHistoryWorkout(t, uid, bench, time.Date(2026, 3, 10, 8, 0, 0, 0, time.UTC), 0, histSet{80, 5})
	if _, err := db.DB.Exec(`UPDATE workout_exercises SET order_index = 2 WHERE workout_id = ?`, wid); err != nil {
		t.Fatal(err)
	}
	res, err := db.DB.Exec(`INSERT INTO workout_exercises (workout_id, exercise_id, order_index) VALUES (?, ?, 0)`, wid, bench)
	if err != nil {
		t.Fatal(err)
	}
	block, _ := res.LastInsertId()
	if _, err := db.DB.Exec(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight) VALUES (?, 1, 5, 70)`, block); err != nil {
		t.Fatal(err)
	}
	if got := repsOf(lastSets(t, uid)[0]); got != "70x5 80x5 " {
		t.Fatalf("blocks: %s", got)
	}
}
