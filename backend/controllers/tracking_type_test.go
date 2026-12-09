package controllers

import (
	"net/http"
	"strconv"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
)

func dataOf(t *testing.T, resp map[string]any) map[string]any {
	t.Helper()
	d, ok := resp["data"].(map[string]any)
	if !ok {
		t.Fatalf("no data in %v", resp)
	}
	return d
}

func putTracking(t *testing.T, uid, id int64, body any) (int, map[string]any) {
	t.Helper()
	c, w := newContext(uid, http.MethodPut, "/api/v1/exercises/x/tracking-type", body)
	setParam(c, "id", itoa(id))
	th.SetExerciseTrackingType(c)
	return w.Code, decodeResponse(t, w)
}

func clearTracking(t *testing.T, uid, id int64) (int, map[string]any) {
	t.Helper()
	c, w := newContext(uid, http.MethodDelete, "/api/v1/exercises/x/tracking-type", nil)
	setParam(c, "id", itoa(id))
	th.ClearExerciseTrackingType(c)
	return w.Code, decodeResponse(t, w)
}

func itoa(n int64) string { return strconv.FormatInt(n, 10) }

func TestCustomExerciseCreateDefaultsTrackingTypeFromCategory(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	for name, c := range map[string]struct{ category, want string }{
		"Treadmill":   {"cardio", "distance_time"},
		"Hip Stretch": {"stretching", "time"},
		"Sled Push":   {"strength", "weight_reps"},
	} {
		code, resp := createCustom(t, uid, map[string]any{"name": name, "muscle_group": "quadriceps", "category": c.category})
		if code != http.StatusCreated {
			t.Fatalf("%s: %d %v", name, code, resp)
		}
		if got := dataOf(t, resp)["tracking_type"]; got != c.want {
			t.Errorf("%s: tracking_type = %v, want %s", name, got, c.want)
		}
	}
	code, resp := createCustom(t, uid, map[string]any{"name": "Hold", "muscle_group": "abdominals", "tracking_type": "time"})
	if code != http.StatusCreated || dataOf(t, resp)["tracking_type"] != "time" {
		t.Errorf("explicit type: %d %v", code, resp)
	}
}

func TestCustomExerciseUpdateWithoutTrackingTypeKeepsIt(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	_, resp := createCustom(t, uid, map[string]any{"name": "Hold", "muscle_group": "abdominals", "tracking_type": "time"})
	id := idOf(t, resp)

	c, w := newContext(uid, http.MethodPut, "/api/v1/exercises/x", map[string]any{"name": "Hold longer", "muscle_group": "abdominals"})
	setParam(c, "id", itoa(id))
	th.UpdateExercise(c)
	if w.Code != http.StatusOK {
		t.Fatalf("update: %d %s", w.Code, w.Body.String())
	}
	if got := dataOf(t, decodeResponse(t, w))["tracking_type"]; got != "time" {
		t.Errorf("tracking_type after a PUT without it = %v, want time", got)
	}

	c, w = newContext(uid, http.MethodPut, "/api/v1/exercises/x", map[string]any{"name": "Hold longer", "muscle_group": "abdominals", "tracking_type": "time_weight"})
	setParam(c, "id", itoa(id))
	th.UpdateExercise(c)
	if got := dataOf(t, decodeResponse(t, w))["tracking_type"]; got != "time_weight" {
		t.Errorf("tracking_type after a PUT with it = %v, want time_weight", got)
	}
}

func TestCustomExerciseRejectsUnknownTrackingType(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	code, resp := createCustom(t, uid, map[string]any{"name": "n", "muscle_group": "chest", "tracking_type": "laps"})
	params, _ := resp["params"].(map[string]any)
	if code != http.StatusUnprocessableEntity || resp["code"] != "INVALID_TAXONOMY" || params["field"] != "tracking_type" {
		t.Errorf("%d %v", code, resp)
	}
}

func TestSetTrackingTypeOverride_IsPerUser(t *testing.T) {
	setupTestDB(t)
	a := createTestUser(t)
	b := secondUser(t)
	ex := createTestExercise(t)

	code, resp := putTracking(t, a, ex, map[string]any{"tracking_type": "distance_time"})
	if code != http.StatusOK {
		t.Fatalf("set: %d %v", code, resp)
	}
	if d := dataOf(t, resp); d["tracking_type"] != "distance_time" || d["tracking_type_overridden"] != true {
		t.Errorf("a's view = %v", d)
	}
	// An upsert replaces the earlier choice.
	if _, resp = putTracking(t, a, ex, map[string]any{"tracking_type": "time"}); dataOf(t, resp)["tracking_type"] != "time" {
		t.Errorf("second put = %v", resp)
	}

	get := func(uid int64) map[string]any {
		c, w := newContext(uid, http.MethodGet, "/api/v1/exercises/x", nil)
		setParam(c, "id", itoa(ex))
		th.GetExercise(c)
		return dataOf(t, decodeResponse(t, w))
	}
	if d := get(a); d["tracking_type"] != "time" || d["tracking_type_overridden"] != true {
		t.Errorf("a reads %v", d)
	}
	if d := get(b); d["tracking_type"] != "weight_reps" || d["tracking_type_overridden"] != nil {
		t.Errorf("b reads %v, want the catalog default and no overridden flag", d)
	}

	if code, resp := putTracking(t, a, ex, map[string]any{"tracking_type": "laps"}); code != http.StatusUnprocessableEntity {
		t.Errorf("unknown type: %d %v", code, resp)
	}
	if code, _ := putTracking(t, a, 99999, map[string]any{"tracking_type": "time"}); code != http.StatusNotFound {
		t.Errorf("missing exercise: %d, want 404", code)
	}
}

func TestSetTrackingTypeOverride_RejectsCustomExercise(t *testing.T) {
	setupTestDB(t)
	a := createTestUser(t)
	b := secondUser(t)
	_, resp := createCustom(t, a, map[string]any{"name": "Mine", "muscle_group": "chest"})
	id := idOf(t, resp)

	if code, resp := putTracking(t, a, id, map[string]any{"tracking_type": "time"}); code != http.StatusBadRequest {
		t.Errorf("own custom exercise: %d %v, want 400", code, resp)
	}
	if code, resp := putTracking(t, b, id, map[string]any{"tracking_type": "time"}); code != http.StatusNotFound {
		t.Errorf("another user's custom exercise: %d %v, want 404", code, resp)
	}
}

func TestClearTrackingTypeOverride(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	putTracking(t, uid, ex, map[string]any{"tracking_type": "reps"})

	code, resp := clearTracking(t, uid, ex)
	if code != http.StatusOK {
		t.Fatalf("clear: %d %v", code, resp)
	}
	if d := dataOf(t, resp); d["tracking_type"] != "weight_reps" || d["tracking_type_overridden"] != nil {
		t.Errorf("after clear = %v", d)
	}
	if code, _ := clearTracking(t, uid, ex); code != http.StatusOK {
		t.Errorf("clearing with none set: %d, want 200", code)
	}
}

func TestWorkoutExerciseCarriesResolvedTrackingType(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	putTracking(t, uid, ex, map[string]any{"tracking_type": "time"})

	c, w := newContext(uid, http.MethodPost, "/api/v1/workouts", map[string]any{
		"name": "Hold",
		"exercises": []map[string]any{{"exercise_id": ex, "sets": []map[string]any{
			{"set_number": 1, "duration": 60},
		}}},
	})
	th.CreateWorkout(c)
	if w.Code != http.StatusCreated {
		t.Fatalf("create: %d %s", w.Code, w.Body.String())
	}
	exOf := func(data map[string]any) map[string]any {
		return data["exercises"].([]any)[0].(map[string]any)["exercise"].(map[string]any)
	}
	data := dataOf(t, decodeResponse(t, w))
	if e := exOf(data); e["tracking_type"] != "time" || e["tracking_type_overridden"] != true {
		t.Errorf("created workout's exercise = %v", e)
	}

	// Another account's override never reaches this workout's reader.
	if _, err := db.DB.Exec(`DELETE FROM exercise_tracking_overrides`); err != nil {
		t.Fatal(err)
	}
	c, w = newContext(uid, http.MethodGet, "/api/v1/workouts/x", nil)
	setParam(c, "id", itoa(int64(data["id"].(float64))))
	th.GetWorkout(c)
	if e := exOf(dataOf(t, decodeResponse(t, w))); e["tracking_type"] != "weight_reps" {
		t.Errorf("after the override is gone = %v", e)
	}
}

func TestProgramSetTargetsRoundTrip(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	c, w := newContext(uid, http.MethodPost, "/api/v1/programs", map[string]any{
		"name": "Cardio",
		"days": []map[string]any{{"exercises": []map[string]any{{"exercise_id": ex, "sets": []map[string]any{
			{"set_number": 1, "target_duration": 1500, "target_distance": 5200.5},
			{"set_number": 2, "target_reps": 5, "target_weight": 100.0},
		}}}}},
	})
	th.CreateProgram(c)
	if w.Code != http.StatusCreated {
		t.Fatalf("create: %d %s", w.Code, w.Body.String())
	}
	data := dataOf(t, decodeResponse(t, w))
	sets := func(d map[string]any) []any {
		return d["days"].([]any)[0].(map[string]any)["exercises"].([]any)[0].(map[string]any)["sets"].([]any)
	}
	check := func(label string, d map[string]any) {
		s := sets(d)
		first, second := s[0].(map[string]any), s[1].(map[string]any)
		if first["target_duration"] != 1500.0 || first["target_distance"] != 5200.5 {
			t.Errorf("%s: first set = %v", label, first)
		}
		if second["target_duration"] != 0.0 || second["target_distance"] != 0.0 || second["target_reps"] != 5.0 {
			t.Errorf("%s: second set = %v", label, second)
		}
	}
	check("create", data)

	c, w = newContext(uid, http.MethodGet, "/api/v1/programs/x", nil)
	setParam(c, "id", itoa(int64(data["id"].(float64))))
	th.GetProgram(c)
	check("get", dataOf(t, decodeResponse(t, w)))
}

func TestCreateWorkout_RejectsOutOfRangeDurationDistanceAndRPE(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	for name, set := range map[string]map[string]any{
		"duration over a day":   {"duration": 86401},
		"negative duration":     {"duration": -1},
		"distance over 1000 km": {"distance": 1000001.0},
		"negative distance":     {"distance": -5.0},
		"rpe over 10":           {"rpe": 10.5},
		"negative rpe":          {"rpe": -1.0},
	} {
		c, w := newContext(uid, http.MethodPost, "/api/v1/workouts", map[string]any{
			"name": "w", "exercises": []map[string]any{{"exercise_id": ex, "sets": []map[string]any{set}}},
		})
		th.CreateWorkout(c)
		if w.Code != http.StatusUnprocessableEntity {
			t.Errorf("%s: %d %s, want 422", name, w.Code, w.Body.String())
		}
	}
}
