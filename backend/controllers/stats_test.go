package controllers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/db"
)

func getYearReview(t *testing.T, uid int64, query string) map[string]any {
	t.Helper()
	c, w := newContext(uid, "GET", "/api/v1/stats/year"+query, nil)
	th.GetYearReview(c)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", w.Code, w.Body.String())
	}
	return decodeResponse(t, w)["data"].(map[string]any)
}

func seedYearWorkout(t *testing.T, uid, exerciseID int64, startedAt string) {
	t.Helper()
	res, err := db.DB.Exec(`INSERT INTO workouts (user_id, name, duration, started_at, tz_offset_minutes) VALUES (?, 'w', 600, ?, 0)`, uid, startedAt)
	if err != nil {
		t.Fatal(err)
	}
	wid, _ := res.LastInsertId()
	res, err = db.DB.Exec(`INSERT INTO workout_exercises (workout_id, exercise_id) VALUES (?, ?)`, wid, exerciseID)
	if err != nil {
		t.Fatal(err)
	}
	weid, _ := res.LastInsertId()
	if _, err := db.DB.Exec(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight) VALUES (?, 1, 5, 100)`, weid); err != nil {
		t.Fatal(err)
	}
}

func TestGetYearReview_defaultYear(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	now := time.Now().UTC()
	seedYearWorkout(t, uid, ex, fmt.Sprintf("%04d-06-15 12:00:00 +0000 UTC", now.Year()))

	data := getYearReview(t, uid, "")
	sample, _ := json.Marshal(data)
	t.Logf("sample response: %s", sample)
	if int(data["year"].(float64)) != now.Year() {
		t.Errorf("year = %v, want %d", data["year"], now.Year())
	}
	if data["workouts"].(float64) != 1 || data["eligible"] != false || data["min_workouts"].(float64) != 10 {
		t.Errorf("unexpected body: %v", data)
	}
	for k, n := range map[string]int{"months": 12, "weekdays": 7, "hours": 24} {
		if got := len(data[k].([]any)); got != n {
			t.Errorf("%s len = %d, want %d", k, got, n)
		}
	}
	top := data["top_exercises"].([]any)
	if len(top) != 1 || top[0].(map[string]any)["name"] != "Test Exercise" {
		t.Errorf("top_exercises = %v", top)
	}
}

func TestGetYearReview_badYearDefaults(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	current := time.Now().UTC().Year()
	for _, q := range []string{"?year=abc", "?year=1999", "?year=0", "?year=-5", fmt.Sprintf("?year=%d", current+2), "?year=", "?year=2026.5"} {
		if got := int(getYearReview(t, uid, q)["year"].(float64)); got != current {
			t.Errorf("%s: year = %d, want %d", q, got, current)
		}
	}
	if got := int(getYearReview(t, uid, "?year=2000")["year"].(float64)); got != 2000 {
		t.Errorf("year=2000 gave %d", got)
	}
	if got := int(getYearReview(t, uid, fmt.Sprintf("?year=%d", current+1))["year"].(float64)); got != current+1 {
		t.Errorf("next year gave %d", got)
	}
}
