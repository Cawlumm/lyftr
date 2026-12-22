package controllers

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/gin-gonic/gin"
)

func callWorkout(t *testing.T, uid int64, h gin.HandlerFunc, wid, block, set int64, body any) (int, map[string]any) {
	t.Helper()
	c, w := newContext(uid, http.MethodPost, "/", body)
	c.Params = gin.Params{{Key: "id", Value: fmt.Sprint(wid)}, {Key: "exId", Value: fmt.Sprint(block)}, {Key: "setId", Value: fmt.Sprint(set)}}
	h(c)
	return w.Code, decodeResponse(t, w)
}

func reps(data any) (out string) {
	for _, s := range data.(map[string]any)["sets"].([]any) {
		m := s.(map[string]any)
		n, _ := m["reps"].(float64)
		w, _ := m["weight"].(float64)
		out += fmt.Sprintf("%v:%vx%v ", m["set_number"], n, w)
	}
	return out
}

func TestWorkoutSetEdits(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	code, resp := postWorkout(t, uid, []any{nil}, ex)
	if code != http.StatusCreated {
		t.Fatal(code, resp)
	}
	made := resp["data"].(map[string]any)
	wid := int64(made["id"].(float64))
	row := made["exercises"].([]any)[0].(map[string]any)
	block := int64(row["id"].(float64))
	first := int64(row["sets"].([]any)[0].(map[string]any)["id"].(float64))

	ok := func(h gin.HandlerFunc, set int64, body any) any {
		t.Helper()
		code, resp := callWorkout(t, uid, h, wid, block, set, body)
		if code != http.StatusOK {
			t.Fatalf("%d %v", code, resp)
		}
		return resp["data"]
	}
	if got := reps(ok(th.UpdateWorkoutSet, first, map[string]any{"reps": 8})); got != "1:8x100 " {
		t.Errorf("one field changed: %q", got)
	}
	add := map[string]any{"client_id": rowClientID, "set_number": 1, "reps": 3, "weight": 50}
	ok(th.AddWorkoutSet, 0, add)
	data := ok(th.AddWorkoutSet, 0, add)
	if got := reps(data); got != "1:3x50 2:8x100 " {
		t.Errorf("added once, first: %q", got)
	}
	added := int64(data.(map[string]any)["sets"].([]any)[0].(map[string]any)["id"].(float64))
	ok(th.RemoveWorkoutSet, added, nil)
	ok(th.RemoveWorkoutSet, added, nil)
	if got := reps(ok(th.AddWorkoutSet, 0, add)); got != "1:8x100 " {
		t.Errorf("a late retry brought a removed set back: %q", got)
	}
	if code, resp := callWorkout(t, uid, th.UpdateWorkoutSet, wid, block, added, map[string]any{"reps": 1}); code != 404 || resp["code"] != "ENTRY_NOT_FOUND" {
		t.Errorf("removed set: %d %v", code, resp)
	}
	if got := reps(ok(th.RemoveWorkoutSet, first, nil)); got != "" {
		t.Errorf("last set: %q", got)
	}
	if got := reps(ok(th.AddWorkoutSet, 0, map[string]any{"reps": 5})); got != "1:5x0 " {
		t.Errorf("the emptied exercise takes a set: %q", got)
	}
	last, err := th.s.Workout.LastSets(uid)
	if err != nil || len(last) != 1 || last[0].Sets[0].Reps != 5 {
		t.Errorf("last time %v %v", last, err)
	}
}

func TestWorkoutInfoEdit(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	_, resp := postWorkout(t, uid, []any{nil}, createTestExercise(t))
	wid := int64(resp["data"].(map[string]any)["id"].(float64))
	before, _ := th.s.Workout.Get(uid, wid, "")

	code, resp := callWorkout(t, uid, th.UpdateWorkoutInfo, wid, 0, 0, map[string]any{"notes": "good", "duration": 600})
	if code != http.StatusOK {
		t.Fatal(code, resp)
	}
	got, _ := th.s.Workout.Get(uid, wid, "")
	if got.Name != before.Name || got.Notes != "good" || got.Duration != 600 || !got.StartedAt.Equal(before.StartedAt) || got.Exercises[0].Sets[0].ID != before.Exercises[0].Sets[0].ID {
		t.Fatalf("note and length: %+v", got)
	}
	code, resp = callWorkout(t, uid, th.UpdateWorkoutInfo, wid, 0, 0, map[string]any{"started_at": "2026-03-01T23:00:00+02:00", "tz_offset_minutes": 120})
	got, _ = th.s.Workout.Get(uid, wid, "")
	if code != http.StatusOK || got.StartedAt.UTC().Hour() != 21 || *got.TZOffsetMinutes != 120 || got.Notes != "good" {
		t.Fatalf("moved: %d %+v", code, got)
	}
}

func TestWorkoutInfoNameAndOffset(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	_, resp := postWorkout(t, uid, []any{nil}, createTestExercise(t))
	wid := int64(resp["data"].(map[string]any)["id"].(float64))
	before, _ := th.s.Workout.Get(uid, wid, "")

	code, resp := callWorkout(t, uid, th.UpdateWorkoutInfo, wid, 0, 0, map[string]any{"name": "   "})
	if code != 422 || resp["code"] != "REQUIRED" {
		t.Errorf("blank name: %d %v", code, resp)
	}
	code, resp = callWorkout(t, uid, th.UpdateWorkoutInfo, wid, 0, 0, map[string]any{"name": " Pull ", "tz_offset_minutes": 600})
	got, _ := th.s.Workout.Get(uid, wid, "")
	if code != http.StatusOK || got.Name != "Pull" || *got.TZOffsetMinutes != *before.TZOffsetMinutes {
		t.Errorf("trimmed name, lone offset: %d %q %d %v", code, got.Name, *got.TZOffsetMinutes, resp)
	}
}
