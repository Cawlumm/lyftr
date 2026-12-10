package controllers

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
)

const testWorkoutClientID = "0b8f0c1e-6d0a-4a39-9d57-2f1c3b5a7e90"

func clientIDBody(exID int64, clientID string) map[string]any {
	body := map[string]any{
		"name":     "Push Day",
		"duration": 1800,
		"exercises": []map[string]any{{
			"exercise_id": exID,
			"sets":        []map[string]any{{"set_number": 1, "reps": 8, "weight": 100.0}},
		}},
	}
	if clientID != "" {
		body["client_id"] = clientID
	}
	return body
}

func saveWorkout(t *testing.T, uid int64, body map[string]any) (int, map[string]any) {
	t.Helper()
	c, w := newContext(uid, http.MethodPost, "/api/v1/workouts", body)
	th.CreateWorkout(c)
	return w.Code, decodeResponse(t, w)
}

func TestCreateWorkout_ClientIDReplayReturnsSameWorkout(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	code, first := saveWorkout(t, uid, clientIDBody(exID, testWorkoutClientID))
	if code != http.StatusCreated {
		t.Fatalf("first save = %d %v", code, first)
	}
	code, again := saveWorkout(t, uid, clientIDBody(exID, testWorkoutClientID))
	if code != http.StatusOK {
		t.Fatalf("replay = %d %v, want 200", code, again)
	}
	a, b := first["data"].(map[string]any), again["data"].(map[string]any)
	if a["id"] != b["id"] {
		t.Errorf("replay id = %v, first id = %v", b["id"], a["id"])
	}
	if exs, _ := b["exercises"].([]any); len(exs) != 1 {
		t.Errorf("replay exercises = %v, want the saved workout's one", b["exercises"])
	}
	if n := count(t, `SELECT COUNT(*) FROM workouts`); n != 1 {
		t.Errorf("workouts = %d, want 1", n)
	}
}

func TestCreateWorkout_ClientIDReplayStagesProgressionOnce(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)
	pid, ids := seedProgram(t, uid, exID, []ptTarget{{5, 100}})
	body := map[string]any{
		"name":       "Push A",
		"program_id": pid,
		"client_id":  testWorkoutClientID,
		"exercises": []map[string]any{{
			"exercise_id": exID,
			"sets":        []map[string]any{{"set_number": 1, "reps": 5, "weight": 105.0, "program_set_id": ids[0]}},
		}},
	}
	code, first := saveWorkout(t, uid, body)
	if code != http.StatusCreated {
		t.Fatalf("first save = %d %v", code, first)
	}
	if first["data"].(map[string]any)["progression"] == nil {
		t.Fatalf("first save staged nothing: %v", first)
	}
	r, wt, pr, ok := getSuggestion(t, ids[0])
	if !ok {
		t.Fatal("no suggestion after the first save")
	}

	code, again := saveWorkout(t, uid, body)
	if code != http.StatusOK {
		t.Fatalf("replay = %d %v", code, again)
	}
	if again["data"].(map[string]any)["progression"] != nil {
		t.Errorf("replay reported progression: %v", again["data"])
	}
	if r2, wt2, pr2, ok2 := getSuggestion(t, ids[0]); !ok2 || r2 != r || wt2 != wt || pr2 != pr {
		t.Errorf("suggestion after replay = %d x %.1f pr=%v, was %d x %.1f pr=%v", r2, wt2, pr2, r, wt, pr)
	}
}

func TestCreateWorkout_ClientIDScopedPerUser(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	other := insertUser(t, "other@example.com")
	exID := createTestExercise(t)

	_, first := saveWorkout(t, uid, clientIDBody(exID, testWorkoutClientID))
	code, theirs := saveWorkout(t, other, clientIDBody(exID, testWorkoutClientID))
	if code != http.StatusCreated {
		t.Fatalf("other user's save = %d %v, want 201", code, theirs)
	}
	if first["data"].(map[string]any)["id"] == theirs["data"].(map[string]any)["id"] {
		t.Error("another user's save came back as the first user's workout")
	}
}

func TestCreateWorkout_InvalidClientID(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	for _, bad := range []string{"nope", "0B8F0C1E-6D0A-4A39-9D57-2F1C3B5A7E90", testWorkoutClientID + "0"} {
		code, resp := saveWorkout(t, uid, clientIDBody(exID, bad))
		if code != http.StatusUnprocessableEntity || resp["code"] != "INVALID_CLIENT_ID" {
			t.Errorf("%q: %d %v", bad, code, resp)
		}
	}
	if n := count(t, `SELECT COUNT(*) FROM workouts`); n != 0 {
		t.Errorf("workouts = %d, want none", n)
	}
}

func TestCreateWorkout_NoClientIDStoresNull(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	for i := 0; i < 2; i++ {
		if code, resp := saveWorkout(t, uid, clientIDBody(exID, "")); code != http.StatusCreated {
			t.Fatalf("save %d = %d %v", i, code, resp)
		}
	}
	if n := count(t, `SELECT COUNT(*) FROM workouts WHERE client_id IS NULL`); n != 2 {
		t.Errorf("workouts with NULL client_id = %d, want 2", n)
	}
}

func TestCreateWorkout_ReplayAfterExerciseDeleted(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	other := insertUser(t, "other@example.com")
	res, err := db.DB.Exec(`INSERT INTO exercises (name, muscle_group, category, owner_user_id) VALUES ('Mine', 'chest', 'strength', ?)`, uid)
	if err != nil {
		t.Fatal(err)
	}
	exID, _ := res.LastInsertId()

	code, first := saveWorkout(t, uid, clientIDBody(exID, testWorkoutClientID))
	if code != http.StatusCreated {
		t.Fatalf("first save = %d %v", code, first)
	}
	// The exercise stops being usable by this user (the foreign key forbids deleting a used
	// row, so ownership moving away is the closest a database can get to "gone").
	if _, err := db.DB.Exec(`UPDATE exercises SET owner_user_id = ? WHERE id = ?`, other, exID); err != nil {
		t.Fatal(err)
	}
	if code, resp := saveWorkout(t, uid, clientIDBody(exID, "")); code != http.StatusBadRequest && code != http.StatusUnprocessableEntity {
		t.Fatalf("a new save with that exercise = %d %v, want a refusal", code, resp)
	}
	code, again := saveWorkout(t, uid, clientIDBody(exID, testWorkoutClientID))
	if code != http.StatusOK || again["data"].(map[string]any)["id"] != first["data"].(map[string]any)["id"] {
		t.Errorf("replay = %d %v, want the saved workout", code, again)
	}
}

func deleteWorkout(t *testing.T, uid int64, id any) int {
	t.Helper()
	c, w := newContext(uid, http.MethodDelete, "/api/v1/workouts/"+fmt.Sprint(id), nil)
	setParam(c, "id", fmt.Sprint(id))
	th.DeleteWorkout(c)
	return w.Code
}

// A phone that lost the first save's answer retries after the workout was deleted (on the web,
// say). The retry must not bring it back, and the phone is told it is gone, not refused.
func TestCreateWorkout_RetryAfterDeleteIsGone(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	code, first := saveWorkout(t, uid, clientIDBody(exID, testWorkoutClientID))
	if code != http.StatusCreated {
		t.Fatalf("first save = %d %v", code, first)
	}
	if code := deleteWorkout(t, uid, first["data"].(map[string]any)["id"]); code != http.StatusOK {
		t.Fatalf("delete = %d", code)
	}
	code, again := saveWorkout(t, uid, clientIDBody(exID, testWorkoutClientID))
	if code != http.StatusGone || again["code"] != "WORKOUT_DELETED" {
		t.Fatalf("retry after delete = %d %v, want 410 WORKOUT_DELETED", code, again)
	}
	if n := count(t, `SELECT COUNT(*) FROM workouts`); n != 0 {
		t.Errorf("workouts = %d, want 0: the retry re-created a deleted workout", n)
	}
}

func TestDeleteWorkout_RemembersOnlyItsOwnUsersClientID(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	other := insertUser(t, "other@example.com")
	exID := createTestExercise(t)

	_, first := saveWorkout(t, uid, clientIDBody(exID, testWorkoutClientID))
	deleteWorkout(t, uid, first["data"].(map[string]any)["id"])
	if code, body := saveWorkout(t, other, clientIDBody(exID, testWorkoutClientID)); code != http.StatusCreated {
		t.Errorf("another user's save with the same client_id = %d %v, want 201", code, body)
	}
	_, plain := saveWorkout(t, uid, clientIDBody(exID, ""))
	deleteWorkout(t, uid, plain["data"].(map[string]any)["id"])
	if n := count(t, `SELECT COUNT(*) FROM deleted_workout_client_ids`); n != 1 {
		t.Errorf("remembered ids = %d, want 1: a workout saved without a client_id leaves nothing", n)
	}
}
