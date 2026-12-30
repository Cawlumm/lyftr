package controllers

import (
	"fmt"
	"net/http"
	"net/url"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
)

func TestListPrograms_empty(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	c, w := newContext(uid, http.MethodGet, "/api/v1/programs", nil)
	th.ListPrograms(c)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	resp := decodeResponse(t, w)
	data, ok := resp["data"].([]any)
	if !ok {
		t.Fatalf("expected data array, got %T", resp["data"])
	}
	if len(data) != 0 {
		t.Fatalf("expected empty list, got %d items", len(data))
	}
}

func TestCreateProgram_success(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	body := map[string]any{
		"name":  "PPL Program",
		"notes": "Push Pull Legs 6 days",
		"days": []map[string]any{
			{
				"is_rest_day": false,
				"exercises": []map[string]any{
					{
						"exercise_id": exID,
						"notes":       "Focus on form",
						"sets": []map[string]any{
							{"set_number": 1, "target_reps": 5, "target_weight": 100.0},
							{"set_number": 2, "target_reps": 5, "target_weight": 100.0},
							{"set_number": 3, "target_reps": 5, "target_weight": 100.0},
						},
					},
				},
			},
		},
	}

	c, w := newContext(uid, http.MethodPost, "/api/v1/programs", body)
	th.CreateProgram(c)

	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", w.Code, w.Body.String())
	}
	resp := decodeResponse(t, w)
	data := resp["data"].(map[string]any)
	if data["name"] != "PPL Program" {
		t.Errorf("expected name 'PPL Program', got %v", data["name"])
	}
	days, ok := data["days"].([]any)
	if !ok || len(days) != 1 {
		t.Fatalf("days field missing or wrong shape: %T = %v", data["days"], data["days"])
	}
	day0 := days[0].(map[string]any)
	exercises, ok := day0["exercises"].([]any)
	if !ok {
		t.Fatalf("exercises field missing or wrong type: %T = %v", day0["exercises"], day0["exercises"])
	}
	if len(exercises) != 1 {
		t.Fatalf("expected 1 exercise, got %d", len(exercises))
	}
	ex0 := exercises[0].(map[string]any)
	sets, ok := ex0["sets"].([]any)
	if !ok {
		t.Fatalf("sets field missing or wrong type: %T = %v", ex0["sets"], ex0["sets"])
	}
	if len(sets) != 3 {
		t.Errorf("expected 3 sets, got %d", len(sets))
	}
}

func TestCreateProgram_missingName(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	body := map[string]any{
		"name": "",
		"days": []map[string]any{},
	}
	c, w := newContext(uid, http.MethodPost, "/api/v1/programs", body)
	th.CreateProgram(c)

	if w.Code == http.StatusCreated {
		t.Fatal("expected error for empty name, got 201")
	}
}

func TestGetProgram_ownershipEnforced(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	res, _ := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES (?, ?)`, "prog_other@example.com", "x")
	otherUID, _ := res.LastInsertId()

	res2, _ := db.DB.Exec(`INSERT INTO programs (user_id, name) VALUES (?, ?)`, otherUID, "Private Program")
	pid, _ := res2.LastInsertId()

	c, w := newContext(uid, http.MethodGet, "/api/v1/programs/"+fmt.Sprint(pid), nil)
	setParam(c, "id", fmt.Sprint(pid))
	th.GetProgram(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for cross-user access, got %d", w.Code)
	}
}

func TestDeleteProgram_ownershipEnforced(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	res, _ := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES (?, ?)`, "prog_other2@example.com", "x")
	otherUID, _ := res.LastInsertId()

	res2, _ := db.DB.Exec(`INSERT INTO programs (user_id, name) VALUES (?, ?)`, otherUID, "Protected Program")
	pid, _ := res2.LastInsertId()

	c, w := newContext(uid, http.MethodDelete, "/api/v1/programs/"+fmt.Sprint(pid), nil)
	setParam(c, "id", fmt.Sprint(pid))
	th.DeleteProgram(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for cross-user delete, got %d", w.Code)
	}

	var count int
	db.DB.QueryRow(`SELECT COUNT(*) FROM programs WHERE id = ?`, pid).Scan(&count)
	if count != 1 {
		t.Fatal("program was deleted by wrong user")
	}
}

func TestUpdateProgram_replacesExercises(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	// Create second exercise
	res, _ := db.DB.Exec(`INSERT INTO exercises (name, muscle_group, category) VALUES (?, ?, ?)`, "Test Exercise 2", "back", "strength")
	exID2, _ := res.LastInsertId()

	// Create program with 1 day, 1 exercise
	progRes, _ := db.DB.Exec(`INSERT INTO programs (user_id, name) VALUES (?, ?)`, uid, "Original")
	pid, _ := progRes.LastInsertId()
	dayRes, _ := db.DB.Exec(`INSERT INTO program_days (program_id, order_index, is_rest_day, name) VALUES (?, 0, 0, '')`, pid)
	dayID, _ := dayRes.LastInsertId()
	exRes, _ := db.DB.Exec(`INSERT INTO program_exercises (program_id, program_day_id, exercise_id, order_index) VALUES (?, ?, ?, 0)`, pid, dayID, exID)
	peid, _ := exRes.LastInsertId()
	db.DB.Exec(`INSERT INTO program_sets (program_exercise_id, set_number, target_reps) VALUES (?, 1, 5)`, peid)

	// Update with different exercise
	body := map[string]any{
		"name":  "Updated Program",
		"notes": "",
		"days": []map[string]any{
			{
				"is_rest_day": false,
				"exercises": []map[string]any{
					{
						"exercise_id": exID2,
						"notes":       "",
						"sets":        []map[string]any{{"set_number": 1, "target_reps": 8, "target_weight": 60.0}},
					},
				},
			},
		},
	}

	c, w := newContext(uid, http.MethodPut, "/api/v1/programs/"+fmt.Sprint(pid), body)
	setParam(c, "id", fmt.Sprint(pid))
	th.UpdateProgram(c)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	// Old exercise should be gone
	var count int
	db.DB.QueryRow(`SELECT COUNT(*) FROM program_exercises WHERE program_id = ? AND exercise_id = ?`, pid, exID).Scan(&count)
	if count != 0 {
		t.Error("old exercise not removed after update")
	}

	// New exercise should exist
	db.DB.QueryRow(`SELECT COUNT(*) FROM program_exercises WHERE program_id = ? AND exercise_id = ?`, pid, exID2).Scan(&count)
	if count != 1 {
		t.Error("new exercise not found after update")
	}
}

func TestCreateProgram_setNumberNormalized(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	// Send set_number: 0 — backend should normalize to 1
	body := map[string]any{
		"name": "Norm Test",
		"days": []map[string]any{
			{
				"is_rest_day": false,
				"exercises": []map[string]any{
					{
						"exercise_id": exID,
						"sets":        []map[string]any{{"set_number": 0, "target_reps": 10, "target_weight": 50.0}},
					},
				},
			},
		},
	}

	c, w := newContext(uid, http.MethodPost, "/api/v1/programs", body)
	th.CreateProgram(c)

	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", w.Code, w.Body.String())
	}

	resp := decodeResponse(t, w)
	data := resp["data"].(map[string]any)
	days := data["days"].([]any)
	exercises := days[0].(map[string]any)["exercises"].([]any)
	sets := exercises[0].(map[string]any)["sets"].([]any)
	setNum := sets[0].(map[string]any)["set_number"].(float64)
	if setNum != 1 {
		t.Errorf("expected set_number 1 after normalization, got %v", setNum)
	}
}

func TestListPrograms_filtersBySearchQuery(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	other := otherUser(t)

	db.DB.Exec(`INSERT INTO programs (user_id, name) VALUES (?, ?)`, uid, "Push Day")
	db.DB.Exec(`INSERT INTO programs (user_id, name) VALUES (?, ?)`, uid, "Leg Day")
	// Same matching name under another user — must NOT leak across users.
	db.DB.Exec(`INSERT INTO programs (user_id, name) VALUES (?, ?)`, other, "Push Day (theirs)")

	c, w := newContext(uid, http.MethodGet, "/api/v1/programs?q=push", nil)
	c.Request.URL.RawQuery = "q=push" // case-insensitive LIKE on name, scoped by user
	th.ListPrograms(c)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	data := decodeResponse(t, w)["data"].([]any)
	if len(data) != 1 {
		t.Fatalf("expected 1 match for q=push (case-insensitive, excludes 'Leg Day' and the other user's), got %d", len(data))
	}
	if name := data[0].(map[string]any)["name"]; name != "Push Day" {
		t.Errorf("expected 'Push Day', got %v", name)
	}
}

// The search folds every alphabet and takes % and _ literally: a name with a capital
// outside English is found by its lowercase spelling, and a wildcard matches only itself.
func TestListPrograms_filtersBySearchQuery_foldsEveryAlphabetAndEscapesWildcards(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	for _, name := range []string{"Última rutina", "Жим лёжа", "100% Plan", "1000 Plan", "Day_1", "DayX1"} {
		if _, err := db.DB.Exec(`INSERT INTO programs (user_id, name) VALUES (?, ?)`, uid, name); err != nil {
			t.Fatalf("seed %q: %v", name, err)
		}
	}

	names := func(q string) []string {
		c, w := newContext(uid, http.MethodGet, "/api/v1/programs", nil)
		c.Request.URL.RawQuery = "q=" + url.QueryEscape(q)
		th.ListPrograms(c)
		if w.Code != http.StatusOK {
			t.Fatalf("q=%q: status %d: %s", q, w.Code, w.Body.String())
		}
		var got []string
		for _, row := range decodeResponse(t, w)["data"].([]any) {
			got = append(got, row.(map[string]any)["name"].(string))
		}
		return got
	}

	for q, want := range map[string]string{
		"Última": "Última rutina",
		"última": "Última rutina",
		"жим":    "Жим лёжа",
		"ЖИМ":    "Жим лёжа",
		"100%":   "100% Plan",
		"%":      "100% Plan",
		"Day_1":  "Day_1",
		"_":      "Day_1",
	} {
		if got := names(q); len(got) != 1 || got[0] != want {
			t.Errorf("q=%q = %v, want only %q", q, got, want)
		}
	}
}

// The list carries the how-to of the day that is due and no other; one program read on its own has all.
func TestListPrograms_instructionsForTheDueDayOnly(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)
	if _, err := db.DB.Exec(`UPDATE exercises SET instructions = '["Stand tall."]' WHERE id = ?`, exID); err != nil {
		t.Fatal(err)
	}
	day := func(name string) map[string]any {
		return map[string]any{"name": name, "exercises": []map[string]any{{"exercise_id": exID, "sets": []map[string]any{{"set_number": 1, "target_reps": 8}}}}}
	}
	c, w := newContext(uid, http.MethodPost, "/api/v1/programs", map[string]any{
		"name": "P", "days": []map[string]any{{"name": "Rest", "is_rest_day": true}, day("A"), day("B")},
	})
	th.CreateProgram(c)
	created := decodeResponse(t, w)["data"].(map[string]any)
	id := fmt.Sprint(created["id"])

	steps := func(program any) []int {
		var n []int
		for _, d := range program.(map[string]any)["days"].([]any) {
			for _, e := range d.(map[string]any)["exercises"].([]any) {
				// Never null: older apps read a list.
				n = append(n, len(e.(map[string]any)["exercise"].(map[string]any)["instructions"].([]any)))
			}
		}
		return n
	}
	list := func() []int {
		c, w := newContext(uid, http.MethodGet, "/api/v1/programs", nil)
		th.ListPrograms(c)
		return steps(decodeResponse(t, w)["data"].([]any)[0])
	}
	if got := list(); fmt.Sprint(got) != "[1 0]" {
		t.Errorf("list, A due: steps per exercise = %v, want [1 0]", got)
	}
	dayA := created["days"].([]any)[1].(map[string]any)["id"]
	c, w = newContext(uid, http.MethodPost, "/api/v1/workouts", map[string]any{
		"name": "A", "program_id": created["id"], "program_day_id": dayA,
		"exercises": []map[string]any{{"exercise_id": exID, "sets": []map[string]any{{"set_number": 1, "reps": 8}}}},
	})
	th.CreateWorkout(c)
	if w.Code != http.StatusCreated {
		t.Fatalf("workout: %d %s", w.Code, w.Body.String())
	}
	if got := list(); fmt.Sprint(got) != "[0 1]" {
		t.Errorf("list, B due: steps per exercise = %v, want [0 1]", got)
	}
	c, w = newContext(uid, http.MethodGet, "/api/v1/programs/"+id, nil)
	setParam(c, "id", id)
	th.GetProgram(c)
	if got := steps(decodeResponse(t, w)["data"]); fmt.Sprint(got) != "[1 1]" {
		t.Errorf("get: steps per exercise = %v, want [1 1]", got)
	}
}
