package controllers

// What the server refuses, for the phone to refuse alike (packages/shared/src/phone/limits.ts).
// Each case's body goes to the real handler on a fresh database; the answer is the status and code
// it gave, or null when it took the body.

import (
	"encoding/json"
	"fmt"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/sharedcases"
	"github.com/gin-gonic/gin"
)

// spread writes out the short forms of a case, as limits.test.ts does: {"$repeat": n, "of": v} in a
// list is v n times, and {"$text": s, "times": n} is s n times over. "$i" in a repeated string is
// its number from 1.
func spread(v any, i int) any {
	switch x := v.(type) {
	case string:
		if x == "$i" {
			return i
		}
		return x
	case map[string]any:
		if s, ok := x["$text"].(string); ok {
			out := ""
			for range int(x["times"].(float64)) {
				out += s
			}
			return out
		}
		out := map[string]any{}
		for k, v := range x {
			out[k] = spread(v, i)
		}
		return out
	case []any:
		out := []any{}
		for _, v := range x {
			if m, ok := v.(map[string]any); ok && m["$repeat"] != nil {
				for n := range int(m["$repeat"].(float64)) {
					out = append(out, spread(m["of"], n+1))
				}
				continue
			}
			out = append(out, spread(v, i))
		}
		return out
	}
	return v
}

func TestSharedCases_limits(t *testing.T) {
	type input struct {
		Kind   string         `json:"kind"`
		Update bool           `json:"update"`
		Sets   int            `json:"sets"`
		Others []any          `json:"others"`
		Body   map[string]any `json:"body"`
	}
	type answer struct {
		Status int            `json:"status"`
		Code   string         `json:"code"`
		Params map[string]any `json:"params,omitempty"`
	}
	// One database for all of them, and a new person each: building the schema a case costs seconds
	// in all. Rows of earlier cases stay, so an id that must be unknown is far past them.
	setupTestDB(t)
	exec := func(query string, args ...any) int64 {
		t.Helper()
		res, err := db.DB.Exec(query, args...)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	for _, id := range []int64{1, 2} {
		exec(`INSERT INTO exercises (id, name, muscle_group, category) VALUES (?, ?, 'chest', 'strength')`, id, fmt.Sprint("Lift ", id))
	}
	people := 0
	sharedcases.Run(t, "limits", func(t *testing.T, in input) *answer {
		people++
		uid := exec(`INSERT INTO users (email, password_hash) VALUES (?, 'x')`, fmt.Sprintf("limits%d@example.com", people))
		for _, name := range spread(in.Others, 0).([]any) {
			exec(`INSERT INTO exercises (name, owner_user_id) VALUES (?, ?)`, fmt.Sprint(name), uid)
		}

		body := spread(in.Body, 0)
		var handle gin.HandlerFunc
		var params gin.Params
		param := func(key string, v int64) { params = append(params, gin.Param{Key: key, Value: fmt.Sprint(v)}) }
		// A workout with one block and in.Sets sets, for the requests that change one.
		workout := func() (wid, block, set int64) {
			wid = exec(`INSERT INTO workouts (user_id, name) VALUES (?, 'w')`, uid)
			block = exec(`INSERT INTO workout_exercises (workout_id, exercise_id) VALUES (?, 1)`, wid)
			set = exec(`INSERT INTO sets (workout_exercise_id, set_number) VALUES (?, 1)`, block)
			for n := 1; n < in.Sets; n++ {
				exec(`INSERT INTO sets (workout_exercise_id, set_number) VALUES (?, ?)`, block, n+1)
			}
			return wid, block, set
		}
		pick := func(create, update gin.HandlerFunc, row func() int64) {
			if handle = create; in.Update {
				handle = update
				param("id", row())
			}
		}
		switch in.Kind {
		case "workout":
			pick(th.CreateWorkout, th.UpdateWorkout, func() int64 { id, _, _ := workout(); return id })
		case "workoutInfo":
			wid, _, _ := workout()
			handle = th.UpdateWorkoutInfo
			param("id", wid)
		case "workoutSet":
			wid, _, set := workout()
			handle = th.UpdateWorkoutSet
			param("id", wid)
			param("setId", set)
		case "addedSet":
			wid, block, _ := workout()
			handle = th.AddWorkoutSet
			param("id", wid)
			param("exId", block)
		case "program":
			pick(th.CreateProgram, th.UpdateProgram, func() int64 { return exec(`INSERT INTO programs (user_id, name) VALUES (?, 'p')`, uid) })
		case "dayOrder", "dayAdd", "exercisesAdd", "exerciseUpdate", "exerciseOrder":
			pid := exec(`INSERT INTO programs (user_id, name) VALUES (?, 'p')`, uid)
			day := exec(`INSERT INTO program_days (program_id, order_index) VALUES (?, 0)`, pid)
			row := exec(`INSERT INTO program_exercises (program_id, program_day_id, exercise_id) VALUES (?, ?, 1)`, pid, day)
			param("id", pid)
			if in.Kind != "dayOrder" && in.Kind != "dayAdd" {
				param("dayId", day)
			}
			if in.Kind == "exerciseUpdate" {
				param("exId", row)
			}
			handle = map[string]gin.HandlerFunc{
				"dayOrder": th.OrderProgramDays, "dayAdd": th.AddProgramDay, "exercisesAdd": th.AddProgramExercises,
				"exerciseUpdate": th.UpdateProgramExercise, "exerciseOrder": th.OrderProgramExercises,
			}[in.Kind]
		case "weight":
			pick(th.LogWeight, th.UpdateWeightLog, func() int64 {
				return exec(`INSERT INTO weight_logs (user_id, weight, logged_on) VALUES (?, 180, '2026-01-01')`, uid)
			})
		case "food":
			pick(th.LogFood, th.UpdateFoodLog, func() int64 {
				return exec(`INSERT INTO food_logs (user_id, name, meal, logged_on) VALUES (?, 'f', 'lunch', '2026-01-01')`, uid)
			})
		case "savedFood":
			handle = th.CreateSavedFood
		case "exercise":
			pick(th.CreateExercise, th.UpdateExercise, func() int64 {
				return exec(`INSERT INTO exercises (name, muscle_group, owner_user_id) VALUES ('The one edited', 'chest', ?)`, uid)
			})
		case "settings":
			handle = th.UpdateSettings
		case "starter":
			// Refusals only: two made-up lifts fill no plan.
			handle = th.CreateStarterProgram
		default:
			t.Fatalf("kind %q", in.Kind)
		}

		c, w := newContext(uid, "POST", "/", body)
		c.Params = params
		handle(c)
		if w.Code < 300 {
			return nil
		}
		var got answer
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		got.Status = w.Code
		return &got
	})
}
