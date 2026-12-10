package controllers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/gin-gonic/gin"
)

type histSet struct {
	w float64
	r int
}

// seedHistoryWorkout logs one block of sets at an explicit instant, stored the way the driver
// stores a time.Time, with the offset the workout was recorded under.
func seedHistoryWorkout(t *testing.T, uid, exID int64, at time.Time, offset int, sets ...histSet) int64 {
	t.Helper()
	res, err := db.DB.Exec(`INSERT INTO workouts (user_id, name, started_at, tz_offset_minutes) VALUES (?, 'Upper', ?, ?)`, uid, at.UTC(), offset)
	if err != nil {
		t.Fatal(err)
	}
	wid, _ := res.LastInsertId()
	r, err := db.DB.Exec(`INSERT INTO workout_exercises (workout_id, exercise_id) VALUES (?, ?)`, wid, exID)
	if err != nil {
		t.Fatal(err)
	}
	weID, _ := r.LastInsertId()
	for i, s := range sets {
		if _, err := db.DB.Exec(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight) VALUES (?, ?, ?, ?)`, weID, i+1, s.r, s.w); err != nil {
			t.Fatal(err)
		}
	}
	return wid
}

func callHistory(t *testing.T, h gin.HandlerFunc, uid int64, id, query string) *httptest.ResponseRecorder {
	t.Helper()
	c, w := newContext(uid, http.MethodGet, "/api/v1/exercises/"+id+"/x"+query, nil)
	setParam(c, "id", id)
	h(c)
	return w
}

func historyDataOf(t *testing.T, w *httptest.ResponseRecorder) any {
	t.Helper()
	if w.Code != http.StatusOK {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	return decodeResponse(t, w)["data"]
}

func TestGetExerciseSummary_happyPath(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	now := time.Now()
	seedHistoryWorkout(t, uid, ex, now.AddDate(0, 0, -40), 0, histSet{100, 5})
	seedHistoryWorkout(t, uid, ex, now.AddDate(0, 0, -2), 0, histSet{110, 5}, histSet{60, 10})

	data := historyDataOf(t, callHistory(t, th.GetExerciseSummary, uid, fmt.Sprint(ex), "")).(map[string]any)
	if data["workouts"] != float64(2) || data["bodyweight"] != false {
		t.Errorf("data = %v", data)
	}
	if len(data["records"].([]any)) != 6 || len(data["recent"].([]any)) != 2 {
		t.Errorf("records/recent = %v", data)
	}
	last := data["last"].(map[string]any)
	if len(last["sets"].([]any)) != 2 || last["is_record"] != true || last["tz_offset_minutes"] != float64(0) {
		t.Errorf("last = %v", last)
	}
	counts := data["range_counts"].(map[string]any)
	if counts["30"] != float64(1) || counts["90"] != float64(2) || counts["365"] != float64(2) || counts["all"] != float64(2) {
		t.Errorf("range_counts = %v", counts)
	}
	b, _ := json.Marshal(data)
	t.Logf("summary: %s", b)
}

func TestGetExerciseSummary_emptyAndUnknown(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	for _, id := range []string{fmt.Sprint(ex), "424242"} {
		data := historyDataOf(t, callHistory(t, th.GetExerciseSummary, uid, id, "")).(map[string]any)
		recs := data["records"].([]any)
		if data["workouts"] != float64(0) || data["last"] != nil || len(recs) != 6 || recs[0].(map[string]any)["weight"] != nil {
			t.Errorf("empty summary = %v", data)
		}
		if len(data["recent"].([]any)) != 0 || len(data["record_workout_ids"].([]any)) != 0 {
			t.Errorf("empty lists = %v", data)
		}
		counts := data["range_counts"].(map[string]any)
		for _, k := range []string{"30", "90", "365", "all"} {
			if counts[k] != float64(0) {
				t.Errorf("range_counts[%s] = %v", k, counts[k])
			}
		}
	}
}

func seedOtherUsersCustom(t *testing.T) (viewer int64, exID string) {
	t.Helper()
	viewer = createTestUser(t)
	res, err := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES ('o@example.com', 'x')`)
	if err != nil {
		t.Fatal(err)
	}
	other, _ := res.LastInsertId()
	r, err := db.DB.Exec(`INSERT INTO exercises (name, muscle_group, category, owner_user_id) VALUES ('Mine', 'chest', 'strength', ?)`, other)
	if err != nil {
		t.Fatal(err)
	}
	id, _ := r.LastInsertId()
	return viewer, fmt.Sprint(id)
}

func TestExerciseHistoryEndpoints_crossUserCustomIs404AndBadIDIs400(t *testing.T) {
	setupTestDB(t)
	viewer, id := seedOtherUsersCustom(t)
	for name, h := range map[string]gin.HandlerFunc{"summary": th.GetExerciseSummary, "progress": th.GetExerciseProgress, "workouts": th.GetExerciseWorkouts} {
		if w := callHistory(t, h, viewer, id, ""); w.Code != http.StatusNotFound {
			t.Errorf("%s cross-user = %d, want 404", name, w.Code)
		}
		if w := callHistory(t, h, viewer, "bad", ""); w.Code != http.StatusBadRequest {
			t.Errorf("%s bad id = %d, want 400", name, w.Code)
		}
	}
}

func TestGetExerciseProgress_windowAndEmpty(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	now := time.Now()
	seedHistoryWorkout(t, uid, ex, now.AddDate(0, 0, -100), 0, histSet{100, 5})
	seedHistoryWorkout(t, uid, ex, now.AddDate(0, 0, -3), 0, histSet{110, 5})

	all := historyDataOf(t, callHistory(t, th.GetExerciseProgress, uid, fmt.Sprint(ex), "")).(map[string]any)
	if all["bucket"] != "workout" || len(all["points"].([]any)) != 2 {
		t.Fatalf("all = %v", all)
	}
	b, _ := json.Marshal(all)
	t.Logf("progress: %s", b)
	pt := all["points"].([]any)[1].(map[string]any)
	if pt["count"] != float64(1) || pt["est_1rm"] == nil || pt["is_record"] != true {
		t.Errorf("point = %v", pt)
	}
	month := historyDataOf(t, callHistory(t, th.GetExerciseProgress, uid, fmt.Sprint(ex), "?days=30")).(map[string]any)
	if len(month["points"].([]any)) != 1 || month["last_started_at"] == nil {
		t.Errorf("30 days = %v", month)
	}
	for _, q := range []string{"?days=0", "?days=abc", "?days=99999", "?days=-5"} {
		d := historyDataOf(t, callHistory(t, th.GetExerciseProgress, uid, fmt.Sprint(ex), q)).(map[string]any)
		if len(d["points"].([]any)) != 2 {
			t.Errorf("%s should fall back to all, got %v", q, d)
		}
	}

	empty := historyDataOf(t, callHistory(t, th.GetExerciseProgress, uid, "424242", "")).(map[string]any)
	if empty["bucket"] != "workout" || len(empty["points"].([]any)) != 0 || empty["last_started_at"] != nil {
		t.Errorf("empty = %v", empty)
	}
}

func TestGetExerciseWorkouts_pagingAndFallbacks(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	now := time.Now()
	var ids []int64
	for i := 0; i < 25; i++ {
		ids = append(ids, seedHistoryWorkout(t, uid, ex, now.AddDate(0, 0, -(30-i)), 0, histSet{100, 5}))
	}
	list := func(q string) []any {
		return historyDataOf(t, callHistory(t, th.GetExerciseWorkouts, uid, fmt.Sprint(ex), q)).([]any)
	}
	if got := list(""); len(got) != 20 || got[0].(map[string]any)["workout_id"] != float64(ids[24]) {
		t.Errorf("default page = %d", len(got))
	}
	if got := list("?offset=20&limit=10"); len(got) != 5 {
		t.Errorf("tail = %d", len(got))
	}
	if got := list("?limit=3"); len(got) != 3 {
		t.Errorf("limit 3 = %d", len(got))
	}
	for _, q := range []string{"?limit=0", "?limit=51", "?limit=x", "?offset=-1", "?offset=x"} {
		if got := list(q); len(got) != 20 && len(got) != 25 {
			t.Errorf("%s -> %d items", q, len(got))
		}
	}
	if got := list("?limit=51"); len(got) != 20 {
		t.Errorf("limit 51 should fall back to 20, got %d", len(got))
	}
	if got := list("?offset=-1"); got[0].(map[string]any)["workout_id"] != float64(ids[24]) {
		t.Errorf("negative offset should be 0")
	}
	for _, q := range []string{"?offset=2147483648", "?offset=99999999999999999999"} {
		if got := list(q); len(got) != 0 {
			t.Errorf("%s is past the end, got %d items", q, len(got))
		}
	}
	if got := historyDataOf(t, callHistory(t, th.GetExerciseWorkouts, uid, "424242", "")).([]any); got == nil || len(got) != 0 {
		t.Errorf("unknown = %#v", got)
	}
}
