package controllers

import (
	"fmt"
	"net/http"
	"reflect"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/gin-gonic/gin"
)

const (
	rowClientID = "11111111-1111-4111-8111-111111111111"
	dayClientID = "22222222-2222-4222-8222-222222222222"
)

type programFixture struct {
	t            *testing.T
	uid, ex, ex2 int64
	p            models.Program
}

// newProgramFixture makes a program of three workout days (A, B, C) and a rest day, day A with
// two exercises of two sets each.
func newProgramFixture(t *testing.T) *programFixture {
	t.Helper()
	setupTestDB(t)
	f := &programFixture{t: t, uid: createTestUser(t), ex: createTestExercise(t)}
	res, err := db.DB.Exec(`INSERT INTO exercises (name, muscle_group, category) VALUES ('Other', 'back', 'strength')`)
	if err != nil {
		t.Fatal(err)
	}
	f.ex2, _ = res.LastInsertId()
	set := models.CreateProgramSetReq{TargetReps: 5, TargetWeight: 100}
	row := models.CreateProgramExerciseReq{ExerciseID: f.ex, RestSeconds: 90, Sets: []models.CreateProgramSetReq{set, set}}
	second := row
	second.ExerciseID = f.ex2
	f.p, err = th.s.Program.Create(f.uid, models.CreateProgramRequest{Name: "P", Days: []models.CreateProgramDayReq{
		{Name: "A", Exercises: []models.CreateProgramExerciseReq{row, second}},
		{Name: "B", Exercises: []models.CreateProgramExerciseReq{row}},
		{IsRestDay: true},
		{Name: "C", Exercises: []models.CreateProgramExerciseReq{row}},
	}}, "")
	if err != nil {
		t.Fatal(err)
	}
	return f
}

func (f *programFixture) call(h gin.HandlerFunc, body any, day, row int64) (int, map[string]any) {
	f.t.Helper()
	c, w := newContext(f.uid, http.MethodPost, "/", body)
	c.Params = gin.Params{{Key: "id", Value: fmt.Sprint(f.p.ID)}, {Key: "dayId", Value: fmt.Sprint(day)}, {Key: "exId", Value: fmt.Sprint(row)}}
	h(c)
	return w.Code, decodeResponse(f.t, w)
}

func (f *programFixture) ok(h gin.HandlerFunc, body any, day, row int64) {
	f.t.Helper()
	if code, resp := f.call(h, body, day, row); code != http.StatusOK {
		f.t.Fatalf("%d %v", code, resp)
	}
}

func (f *programFixture) read() models.Program {
	f.t.Helper()
	p, err := th.s.Program.Get(f.uid, f.p.ID, "")
	if err != nil {
		f.t.Fatal(err)
	}
	return p
}

func setIDs(e models.ProgramExercise) (out []int64) {
	for _, s := range e.Sets {
		out = append(out, s.ID)
	}
	return out
}

func rowIDs(d models.ProgramDay) (out []int64) {
	for _, e := range d.Exercises {
		out = append(out, e.ID)
	}
	return out
}

func (f *programFixture) suggest(setID int64) {
	f.t.Helper()
	if _, err := db.DB.Exec(`UPDATE program_sets SET suggested_weight = 110, suggested_reps = 5 WHERE id = ?`, setID); err != nil {
		f.t.Fatal(err)
	}
}

func TestProgramExercisePatchKeepsIDsAndSuggestions(t *testing.T) {
	f := newProgramFixture(t)
	a := f.p.Days[0]
	bench, other := a.Exercises[0], a.Exercises[1]
	f.suggest(bench.Sets[0].ID)
	f.suggest(bench.Sets[1].ID)

	f.ok(th.UpdateProgramExercise, map[string]any{"notes": "slow", "rest_seconds": 0}, a.ID, bench.ID)
	got := f.read().Days[0].Exercises
	if got[0].Notes != "slow" || got[0].RestSeconds != 0 || got[0].ID != bench.ID || !reflect.DeepEqual(setIDs(got[0]), setIDs(bench)) || got[0].Sets[0].SuggestedWeight == nil {
		t.Fatalf("patch of note and rest: %+v", got[0])
	}

	// One target changes, the other stays, one set is added; sent twice.
	sets := map[string]any{"sets": []any{
		map[string]any{"id": bench.Sets[0].ID, "target_reps": 5, "target_weight": 105},
		map[string]any{"id": bench.Sets[1].ID, "target_reps": 5, "target_weight": 100.000001},
		map[string]any{"target_reps": 8, "target_weight": 90},
	}}
	f.ok(th.UpdateProgramExercise, sets, a.ID, bench.ID)
	first := f.read().Days[0].Exercises[0]
	f.ok(th.UpdateProgramExercise, sets, a.ID, bench.ID)
	got = f.read().Days[0].Exercises
	if !reflect.DeepEqual(got[0], first) {
		t.Fatalf("a repeat changed something: %+v vs %+v", got[0], first)
	}
	s := got[0].Sets
	if len(s) != 3 || s[0].ID != bench.Sets[0].ID || s[1].ID != bench.Sets[1].ID || s[0].SuggestedWeight != nil || s[1].SuggestedWeight == nil {
		t.Fatalf("sets: %+v", s)
	}
	if !reflect.DeepEqual(setIDs(got[1]), setIDs(other)) {
		t.Fatalf("the other exercise's sets changed: %v", setIDs(got[1]))
	}
}

func TestProgramExerciseSwapGivesNewSets(t *testing.T) {
	f := newProgramFixture(t)
	a := f.p.Days[0]
	bench := a.Exercises[0]
	f.suggest(bench.Sets[0].ID)
	f.ok(th.UpdateProgramExercise, map[string]any{"exercise_id": f.ex2}, a.ID, bench.ID)
	got := f.read().Days[0].Exercises[0]
	if got.ID != bench.ID || got.ExerciseID != f.ex2 || len(got.Sets) != 2 || got.Sets[0].TargetWeight != 100 {
		t.Fatalf("swap: %+v", got)
	}
	if got.Sets[0].ID == bench.Sets[0].ID || got.Sets[0].SuggestedWeight != nil {
		t.Fatalf("swap kept the old exercise's set: %+v", got.Sets[0])
	}
	f.ok(th.UpdateProgramExercise, map[string]any{"exercise_id": f.ex2}, a.ID, bench.ID)
	if again := f.read().Days[0].Exercises[0]; !reflect.DeepEqual(setIDs(again), setIDs(got)) {
		t.Fatalf("a repeated swap made new sets again")
	}
}

func TestProgramExercisesAddOrderRemove(t *testing.T) {
	f := newProgramFixture(t)
	a := f.p.Days[0]
	x, y := a.Exercises[0].ID, a.Exercises[1].ID
	f.ok(th.OrderProgramExercises, map[string]any{"exercises": []any{map[string]any{"id": x, "superset_group": 1}, map[string]any{"id": y, "superset_group": 1}}}, a.ID, 0)

	add := map[string]any{"position": 1, "exercises": []any{map[string]any{"client_id": rowClientID, "exercise_id": f.ex, "sets": []any{map[string]any{"target_reps": 10}}}}}
	f.ok(th.AddProgramExercises, add, a.ID, 0)
	f.ok(th.AddProgramExercises, add, a.ID, 0)
	got := f.read().Days[0]
	if len(got.Exercises) != 3 || got.Exercises[2].ClientID != rowClientID || got.Exercises[2].RestSeconds != 90 || got.Exercises[2].SupersetGroup != nil {
		t.Fatalf("added once, after the superset it pointed into: %+v", got.Exercises)
	}
	added := got.Exercises[2].ID

	// A reorder that does not know of the new row keeps it.
	f.ok(th.OrderProgramExercises, map[string]any{"exercises": []any{map[string]any{"id": y, "superset_group": 1}, map[string]any{"id": x, "superset_group": 1}}}, a.ID, 0)
	if ids := rowIDs(f.read().Days[0]); !reflect.DeepEqual(ids, []int64{y, x, added}) {
		t.Fatalf("order %v", ids)
	}
	split := map[string]any{"exercises": []any{map[string]any{"id": y, "superset_group": 1}, map[string]any{"id": added}, map[string]any{"id": x, "superset_group": 1}}}
	if code, resp := f.call(th.OrderProgramExercises, split, a.ID, 0); code != 422 || resp["code"] != "SUPERSET_NOT_CONTIGUOUS" {
		t.Fatalf("split superset: %d %v", code, resp)
	}

	f.ok(th.RemoveProgramExercise, nil, a.ID, x)
	f.ok(th.RemoveProgramExercise, nil, a.ID, x)
	got = f.read().Days[0]
	if ids := rowIDs(got); !reflect.DeepEqual(ids, []int64{y, added}) || got.Exercises[0].SupersetGroup != nil {
		t.Fatalf("after removal: %v %+v", ids, got.Exercises[0])
	}
	// A retry of the add that arrives after its row was removed adds nothing.
	f.ok(th.RemoveProgramExercise, nil, a.ID, added)
	f.ok(th.AddProgramExercises, add, a.ID, 0)
	if ids := rowIDs(f.read().Days[0]); !reflect.DeepEqual(ids, []int64{y}) {
		t.Fatalf("a late retry brought the removed row back: %v", ids)
	}
}

func TestProgramDayEdits(t *testing.T) {
	f := newProgramFixture(t)
	a, b, rest, c := f.p.Days[0], f.p.Days[1], f.p.Days[2], f.p.Days[3]
	copyA := map[string]any{"client_id": dayClientID, "copy_of": a.ID, "position": 1}
	f.ok(th.AddProgramDay, copyA, 0, 0)
	f.ok(th.AddProgramDay, copyA, 0, 0)
	p := f.read()
	if len(p.Days) != 5 || p.Days[1].Name != "A" || len(p.Days[1].Exercises) != 2 || len(p.Days[1].Exercises[0].Sets) != 2 || p.Days[1].Exercises[0].ID == a.Exercises[0].ID {
		t.Fatalf("copy: %+v", p.Days)
	}
	dup := p.Days[1].ID
	f.ok(th.OrderProgramDays, map[string]any{"ids": []int64{c.ID, a.ID}}, 0, 0)
	p = f.read()
	var order []int64
	for i, d := range p.Days {
		order = append(order, d.ID)
		if d.OrderIndex != i {
			t.Fatalf("order_index %d at %d", d.OrderIndex, i)
		}
	}
	if !reflect.DeepEqual(order, []int64{c.ID, a.ID, dup, b.ID, rest.ID}) {
		t.Fatalf("order %v", order)
	}
	f.ok(th.UpdateProgramDay, map[string]any{"name": "Push"}, a.ID, 0)
	f.ok(th.RemoveProgramDay, nil, dup, 0)
	f.ok(th.RemoveProgramDay, nil, dup, 0)
	f.ok(th.AddProgramDay, copyA, 0, 0)
	p = f.read()
	if len(p.Days) != 4 || p.Days[1].Name != "Push" || !reflect.DeepEqual(rowIDs(p.Days[1]), rowIDs(a)) {
		t.Fatalf("after rename and removal: %+v", p.Days)
	}
	f.ok(th.UpdateProgramDay, map[string]any{"is_rest_day": true}, b.ID, 0)
	if d := f.read().Days[2]; !d.IsRestDay || len(d.Exercises) != 0 {
		t.Fatalf("rest: %+v", d)
	}
	if code, _ := f.call(th.AddProgramExercises, map[string]any{"exercises": []any{map[string]any{"exercise_id": f.ex}}}, b.ID, 0); code != 422 {
		t.Fatalf("adding to a rest day = %d", code)
	}
	f.ok(th.UpdateProgramInfo, map[string]any{"name": "New"}, 0, 0)
	if p := f.read(); p.Name != "New" || len(p.Days) != 4 {
		t.Fatalf("rename: %+v", p)
	}
	if code, _ := f.call(th.UpdateProgramInfo, map[string]any{"name": ""}, 0, 0); code != 422 {
		t.Fatalf("empty name = %d", code)
	}
}

func TestProgramDoneDays(t *testing.T) {
	f := newProgramFixture(t)
	a, b, c := f.p.Days[0].ID, f.p.Days[1].ID, f.p.Days[3].ID
	day := 0
	train := func(dayID int64) {
		day++
		if _, err := db.DB.Exec(`INSERT INTO workouts (user_id, name, started_at, program_id, program_day_id) VALUES (?, 'w', ?, ?, ?)`,
			f.uid, fmt.Sprintf("2026-01-%02d 10:00:00", day), f.p.ID, dayID); err != nil {
			t.Fatal(err)
		}
	}
	want := func(step string, ids ...int64) {
		t.Helper()
		if got := f.read().DoneDayIDs; !reflect.DeepEqual(got, append([]int64{}, ids...)) {
			t.Fatalf("%s: done %v, want %v", step, got, ids)
		}
	}
	want("nothing yet")
	train(a)
	want("A", a)
	train(a)
	want("A twice", a)
	train(b)
	want("A B", b, a)
	train(c)
	want("round finished")
	train(b)
	want("new round starting at B", b)
	train(a)
	want("then A: B was in an earlier pass", a)
	list, err := th.s.Program.List(f.uid, stores.ProgramFilter{Limit: 20}, "")
	if err != nil || !reflect.DeepEqual(list[0].DoneDayIDs, []int64{a}) {
		t.Fatalf("list: %v %v", list, err)
	}
}
