package stores_test

import (
	"encoding/json"
	"fmt"
	"testing"

	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/stores"
)

func (w *world) must(method, path, body string) json.RawMessage {
	w.t.Helper()
	var in any
	if body != "" {
		in = json.RawMessage(body)
	}
	var out json.RawMessage
	if refused := w.call(method, path, in, &out); refused != "" {
		w.t.Fatalf("%s %s: %s", method, path, refused)
	}
	return out
}

// A plan with no weights takes the first ones lifted, and the workout that wrote one owns it. The
// requests go through the handlers; phone_series_test.go has the harness.

func firstWeightPlan(t *testing.T) (*world, func() string, func(weight float64) int64) {
	t.Helper()
	w := newWorld(t, seriesExercises)
	w.must("POST", "/programs", `{"name":"P","days":[{"name":"A","exercises":[{"exercise_id":1,"sets":[{"target_reps":8}]}]}]}`)
	handlers := controllers.NewHandler(stores.New(w.db))
	w.router.PUT("/workouts/:id", handlers.UpdateWorkout)
	w.router.PATCH("/workouts/:id/sets/:setId", handlers.UpdateWorkoutSet)
	read := func() string {
		var out string
		if err := w.db.QueryRow(`SELECT target_reps || 'x' || target_weight || COALESCE('~' || suggested_weight, '') FROM program_sets`).Scan(&out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	days := 0
	log := func(weight float64) int64 {
		days++
		var made struct {
			ID int64 `json:"id"`
		}
		body := w.must("POST", "/workouts", fmt.Sprintf(`{"name":"W","program_id":1,"program_day_id":1,"started_at":"2026-05-%02dT12:00:00Z",
			"exercises":[{"exercise_id":1,"sets":[{"set_number":1,"reps":8,"weight":%g,"program_set_id":1}]}]}`, days, weight))
		if err := json.Unmarshal(body, &made); err != nil {
			t.Fatal(err)
		}
		return made.ID
	}
	return w, read, log
}

func (w *world) correct(workout int64, weight float64) {
	w.must("PUT", fmt.Sprintf("/workouts/%d", workout), fmt.Sprintf(
		`{"name":"W","exercises":[{"exercise_id":1,"sets":[{"set_number":1,"reps":8,"weight":%g}]}]}`, weight))
}

func is(t *testing.T, got, want, after string) {
	t.Helper()
	if got != want {
		t.Errorf("after %s the set is %s, want %s", after, got, want)
	}
}

func TestFirstWeightBelongsToItsWorkout(t *testing.T) {
	w, read, log := firstWeightPlan(t)
	typo := log(500)
	is(t, read(), "8x500.0", "a typo")
	next := log(55)
	w.correct(typo, 50)
	is(t, read(), "8x50.0", "correcting the workout")
	var set int64
	if err := w.db.QueryRow(`SELECT s.id FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id WHERE we.workout_id = ?`, typo).Scan(&set); err != nil {
		t.Fatal(err)
	}
	w.must("PATCH", fmt.Sprintf("/workouts/%d/sets/%d", typo, set), `{"weight":45}`)
	is(t, read(), "8x45.0", "correcting one set")
	w.must("DELETE", fmt.Sprintf("/workouts/%d", typo), "")
	is(t, read(), "8x55.0", "deleting it")
	w.must("DELETE", fmt.Sprintf("/workouts/%d", next), "")
	is(t, read(), "8x0.0", "deleting the last")
	log(60)
	is(t, read(), "8x60.0", "lifting again")
}

func TestFirstWeightTypedOverOrTakenIsThePersons(t *testing.T) {
	w, read, log := firstWeightPlan(t)
	first := log(50)
	w.must("PATCH", "/programs/1/days/1/exercises/1", `{"sets":[{"id":1,"target_reps":8,"target_weight":40}]}`)
	w.correct(first, 90)
	is(t, read(), "8x40.0", "typing over it")

	w, read, log = firstWeightPlan(t)
	first = log(50)
	log(55)
	is(t, read(), "8x50.0~55.0", "a beat")
	w.must("POST", "/programs/1/suggestions/resolve", `{"accept":[1]}`)
	w.must("DELETE", fmt.Sprintf("/workouts/%d", first), "")
	is(t, read(), "8x55.0", "taking the increase")
}

func TestFirstWeightClearedByHandIsNotAskedAbout(t *testing.T) {
	w, read, log := firstWeightPlan(t)
	first := log(50)
	w.must("PATCH", "/programs/1/days/1/exercises/1", `{"sets":[{"id":1,"target_reps":8,"target_weight":0}]}`)
	w.correct(first, 52)
	is(t, read(), "8x0.0", "clearing it and correcting the workout")
	log(55)
	is(t, read(), "8x0.0", "lifting it again")
}
