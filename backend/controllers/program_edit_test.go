package controllers

import (
	"database/sql"
	"encoding/json"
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
	f.wantDays(c.ID, a.ID, dup, b.ID, rest.ID)
	f.ok(th.UpdateProgramDay, map[string]any{"name": "Push"}, a.ID, 0)
	f.ok(th.RemoveProgramDay, nil, dup, 0)
	f.ok(th.RemoveProgramDay, nil, dup, 0)
	f.wantDays(c.ID, a.ID, b.ID, rest.ID)
	f.ok(th.AddProgramDay, copyA, 0, 0)
	p = f.read()
	if len(p.Days) != 4 || p.Days[1].Name != "Push" || !reflect.DeepEqual(rowIDs(p.Days[1]), rowIDs(a)) {
		t.Fatalf("after rename and removal: %+v", p.Days)
	}
	f.ok(th.UpdateProgramDay, map[string]any{"is_rest_day": true}, b.ID, 0)
	if d := f.read().Days[2]; !d.IsRestDay || d.Name != "B" || len(d.Exercises) != 0 {
		t.Fatalf("rest: %+v", d)
	}
	if code, _ := f.call(th.AddProgramExercises, map[string]any{"exercises": []any{map[string]any{"exercise_id": f.ex}}}, b.ID, 0); code != 422 {
		t.Fatalf("adding to a rest day = %d", code)
	}
	f.ok(th.UpdateProgramInfo, map[string]any{"name": "  New "}, 0, 0)
	if p := f.read(); p.Name != "New" || len(p.Days) != 4 {
		t.Fatalf("rename: %+v", p)
	}
	if code, _ := f.call(th.UpdateProgramInfo, map[string]any{"name": "  "}, 0, 0); code != 422 {
		t.Fatalf("blank name = %d", code)
	}
}

func (f *programFixture) wantDays(ids ...int64) {
	f.t.Helper()
	var got []int64
	for i, d := range f.read().Days {
		got = append(got, d.ID)
		if d.OrderIndex != i {
			f.t.Fatalf("day %d has order_index %d at place %d", d.ID, d.OrderIndex, i)
		}
	}
	if !reflect.DeepEqual(got, ids) {
		f.t.Fatalf("days %v, want %v", got, ids)
	}
}

func (f *programFixture) train(at int, dayID int64) int64 {
	f.t.Helper()
	res, err := db.DB.Exec(`INSERT INTO workouts (user_id, name, started_at, program_id, program_day_id) VALUES (?, 'w', ?, ?, ?)`,
		f.uid, fmt.Sprintf("2026-01-%02d 10:00:00", at), f.p.ID, dayID)
	if err != nil {
		f.t.Fatal(err)
	}
	id, _ := res.LastInsertId()
	return id
}

func (f *programFixture) linked(workout int64) (day sql.NullInt64, dropped bool) {
	f.t.Helper()
	if err := db.DB.QueryRow(`SELECT program_day_id, program_day_dropped FROM workouts WHERE id = ?`, workout).Scan(&day, &dropped); err != nil {
		f.t.Fatal(err)
	}
	return day, dropped
}

// Undo gives back exactly what was there, and while removed or resting nothing shows it.
func TestProgramDayRemoveRestAndRestore(t *testing.T) {
	f := newProgramFixture(t)
	a, b := f.p.Days[0], f.p.Days[1]
	f.ok(th.OrderProgramExercises, map[string]any{"exercises": []any{
		map[string]any{"id": a.Exercises[0].ID, "superset_group": 1}, map[string]any{"id": a.Exercises[1].ID, "superset_group": 1}}}, a.ID, 0)
	f.suggest(a.Exercises[0].Sets[0].ID)
	w := f.train(1, a.ID)
	before := f.read()

	for _, step := range []struct {
		name string
		away func()
		back func()
	}{
		{"removed", func() { f.ok(th.RemoveProgramDay, nil, a.ID, 0) }, func() { f.ok(th.RestoreProgramDay, nil, a.ID, 0) }},
		{"rested", func() { f.ok(th.UpdateProgramDay, map[string]any{"is_rest_day": true}, a.ID, 0) },
			func() { f.ok(th.UpdateProgramDay, map[string]any{"is_rest_day": false}, a.ID, 0) }},
	} {
		step.away()
		p := f.read()
		for _, d := range p.Days {
			if d.ID == a.ID && len(d.Exercises) != 0 {
				t.Errorf("%s: its exercises still show", step.name)
			}
		}
		if len(p.DoneDayIDs) != 0 || p.Days[p.CurrentDayIndex].ID == a.ID {
			t.Errorf("%s: the round still knows the day: done %v due %d", step.name, p.DoneDayIDs, p.CurrentDayIndex)
		}
		c, rec := newContext(f.uid, http.MethodGet, "/api/v1/export?format=json", nil)
		th.ExportData(c)
		var file struct {
			Programs []struct {
				Days []struct {
					Exercises []any `json:"exercises"`
				} `json:"days"`
			} `json:"programs"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &file); err != nil || len(file.Programs) != 1 {
			t.Fatalf("export: %v %s", err, rec.Body)
		}
		exported := 0
		for _, d := range file.Programs[0].Days {
			exported += len(d.Exercises)
		}
		if exported != 2 {
			t.Errorf("%s: export holds %d exercises, want only B's and C's", step.name, exported)
		}
		if u, err := th.s.Exercise.Usage(f.uid, f.ex2, 0); err != nil || u.ProgramDays != 0 {
			t.Errorf("%s: usage counts a hidden row: %+v %v", step.name, u, err)
		}
		if day, dropped := f.linked(w); day.Int64 != a.ID || dropped {
			t.Errorf("%s: the workout lost its link", step.name)
		}
		step.back()
		step.back()
		if got := f.read(); !reflect.DeepEqual(got, before) {
			t.Errorf("%s: restore gave back\n%+v\nwant\n%+v", step.name, got, before)
		}
	}

	// The full update an older app sends leaves a resting day's exercises where they are.
	f.ok(th.UpdateProgramDay, map[string]any{"is_rest_day": true}, b.ID, 0)
	days := []models.CreateProgramDayReq{}
	for _, d := range f.read().Days {
		req := models.CreateProgramDayReq{ID: d.ID, Name: d.Name, IsRestDay: d.IsRestDay}
		days = append(days, req)
	}
	if _, err := th.s.Program.Update(f.uid, f.p.ID, models.CreateProgramRequest{Name: "P", Days: days}, ""); err != nil {
		t.Fatal(err)
	}
	f.ok(th.UpdateProgramDay, map[string]any{"is_rest_day": false}, b.ID, 0)
	if got := f.read().Days[1]; !reflect.DeepEqual(rowIDs(got), rowIDs(b)) {
		t.Errorf("full update dropped a resting day's exercises: %v", rowIDs(got))
	}
}

func TestProgramExerciseRestore(t *testing.T) {
	f := newProgramFixture(t)
	a := f.p.Days[0]
	x, y := a.Exercises[0].ID, a.Exercises[1].ID
	f.ok(th.OrderProgramExercises, map[string]any{"exercises": []any{map[string]any{"id": x, "superset_group": 1}, map[string]any{"id": y, "superset_group": 1}}}, a.ID, 0)
	f.suggest(a.Exercises[0].Sets[0].ID)
	before := f.read()

	f.ok(th.RemoveProgramExercise, nil, a.ID, x)
	if got := f.read().Days[0].Exercises; len(got) != 1 || got[0].OrderIndex != 0 || got[0].SupersetGroup != nil {
		t.Fatalf("after removal: %+v", got)
	}
	f.ok(th.RestoreProgramExercise, nil, a.ID, x)
	f.ok(th.RestoreProgramExercise, nil, a.ID, x)
	if got := f.read(); !reflect.DeepEqual(got, before) {
		t.Fatalf("restore gave back\n%+v\nwant\n%+v", got.Days[0], before.Days[0])
	}
	// The full update keeps what was removed on its own.
	f.ok(th.RemoveProgramExercise, nil, a.ID, x)
	p := f.read()
	days := []models.CreateProgramDayReq{}
	for _, d := range p.Days {
		req := models.CreateProgramDayReq{ID: d.ID, Name: d.Name, IsRestDay: d.IsRestDay}
		for _, e := range d.Exercises {
			req.Exercises = append(req.Exercises, models.CreateProgramExerciseReq{ExerciseID: e.ExerciseID})
		}
		days = append(days, req)
	}
	if _, err := th.s.Program.Update(f.uid, f.p.ID, models.CreateProgramRequest{Name: "P", Days: days}, ""); err != nil {
		t.Fatal(err)
	}
	f.ok(th.RestoreProgramExercise, nil, a.ID, x)
	if ids := rowIDs(f.read().Days[0]); len(ids) != 2 || ids[0] != x {
		t.Fatalf("full update cleared a removed exercise: %v", ids)
	}
}

func TestProgramRemovedRowsAreClearedAfterAMonth(t *testing.T) {
	f := newProgramFixture(t)
	a, b := f.p.Days[0], f.p.Days[1]
	w := f.train(1, a.ID)
	f.ok(th.RemoveProgramDay, nil, a.ID, 0)
	f.ok(th.RemoveProgramExercise, nil, b.ID, b.Exercises[0].ID)
	age := func(days int) {
		for _, table := range []string{"program_days", "program_exercises"} {
			if _, err := db.DB.Exec(`UPDATE `+table+` SET removed_at = datetime('now', ?) WHERE removed_at IS NOT NULL`, fmt.Sprintf("-%d days", days)); err != nil {
				t.Fatal(err)
			}
		}
	}
	age(29)
	f.ok(th.UpdateProgramInfo, map[string]any{"notes": "x"}, 0, 0)
	if day, _ := f.linked(w); !day.Valid {
		t.Fatal("cleared too soon")
	}
	age(31)
	f.ok(th.UpdateProgramInfo, map[string]any{"notes": "y"}, 0, 0)
	if day, dropped := f.linked(w); day.Valid || !dropped {
		t.Fatalf("a cleared day's workout: %v dropped %v", day, dropped)
	}
	if code, _ := f.call(th.RestoreProgramDay, nil, a.ID, 0); code != 404 {
		t.Fatalf("restore after clearing = %d", code)
	}
	if code, _ := f.call(th.RestoreProgramExercise, nil, b.ID, b.Exercises[0].ID); code != 404 {
		t.Fatalf("restore row after clearing = %d", code)
	}
}

func TestProgramRowCaps(t *testing.T) {
	f := newProgramFixture(t)
	a := f.p.Days[0]
	sets := make([]any, 500)
	for i := range sets {
		sets[i] = map[string]any{"target_reps": 1}
	}
	row := a.Exercises[0]
	for _, id := range []int64{row.ID, a.Exercises[1].ID, f.p.Days[1].Exercises[0].ID} {
		day := a.ID
		if id == f.p.Days[1].Exercises[0].ID {
			day = f.p.Days[1].ID
		}
		f.ok(th.UpdateProgramExercise, map[string]any{"sets": sets}, day, id)
	}
	over := func(name string, code int, resp map[string]any) {
		t.Helper()
		if code != 422 || resp["code"] != "TOO_MANY_PROGRAM_ROWS" {
			t.Errorf("%s: %d %v", name, code, resp["code"])
		}
	}
	code, resp := f.call(th.UpdateProgramExercise, map[string]any{"sets": sets}, f.p.Days[3].ID, f.p.Days[3].Exercises[0].ID)
	over("sets", code, resp)
	many := make([]any, 100)
	for i := range many {
		many[i] = map[string]any{"exercise_id": f.ex, "sets": sets[:5]}
	}
	code, resp = f.call(th.AddProgramExercises, map[string]any{"exercises": many}, a.ID, 0)
	over("exercises", code, resp)
	// Fill to just under the limit, then a copied day does not fit.
	code, resp = f.call(th.AddProgramDay, map[string]any{"copy_of": a.ID}, 0, 0)
	over("copy", code, resp)
}

// A retry of an add that arrives after the full update took the row away adds nothing.
func TestProgramFullUpdateRemembersAddedRows(t *testing.T) {
	f := newProgramFixture(t)
	a := f.p.Days[0]
	addRow := map[string]any{"exercises": []any{map[string]any{"client_id": rowClientID, "exercise_id": f.ex}}}
	addDay := map[string]any{"client_id": dayClientID, "name": "X"}
	f.ok(th.AddProgramExercises, addRow, a.ID, 0)
	f.ok(th.AddProgramDay, addDay, 0, 0)
	days := []models.CreateProgramDayReq{}
	for _, d := range f.read().Days[:4] {
		days = append(days, models.CreateProgramDayReq{ID: d.ID, Name: d.Name, IsRestDay: d.IsRestDay})
	}
	if _, err := th.s.Program.Update(f.uid, f.p.ID, models.CreateProgramRequest{Name: "P", Days: days}, ""); err != nil {
		t.Fatal(err)
	}
	f.ok(th.AddProgramExercises, addRow, a.ID, 0)
	f.ok(th.AddProgramDay, addDay, 0, 0)
	if p := f.read(); len(p.Days) != 4 || len(p.Days[0].Exercises) != 0 {
		t.Fatalf("a late retry added again: %d days, %d rows", len(p.Days), len(p.Days[0].Exercises))
	}
}

// A request from an older page names one pair; the pair it has not heard of stays its own.
func TestProgramStaleReorderDoesNotJoinSupersets(t *testing.T) {
	f := newProgramFixture(t)
	a := f.p.Days[0]
	f.ok(th.AddProgramExercises, map[string]any{"exercises": []any{map[string]any{"exercise_id": f.ex}, map[string]any{"exercise_id": f.ex2}}}, a.ID, 0)
	ids := rowIDs(f.read().Days[0])
	item := func(id int64, group any) map[string]any { return map[string]any{"id": id, "superset_group": group} }
	f.ok(th.OrderProgramExercises, map[string]any{"exercises": []any{item(ids[0], nil), item(ids[1], nil), item(ids[2], 1), item(ids[3], 1)}}, a.ID, 0)
	// The page knows the first two only, and makes them a superset under the label the others have.
	f.ok(th.OrderProgramExercises, map[string]any{"exercises": []any{item(ids[0], 1), item(ids[1], 1)}}, a.ID, 0)
	got := f.read().Days[0].Exercises
	g := func(i int) int { return *got[i].SupersetGroup }
	if g(0) != g(1) || g(2) != g(3) || g(1) == g(2) {
		t.Fatalf("groups %d %d %d %d", g(0), g(1), g(2), g(3))
	}
}

// A set named by id keeps what the request does not say.
func TestProgramSetKeepsWhatIsNotSent(t *testing.T) {
	f := newProgramFixture(t)
	a := f.p.Days[0]
	row := a.Exercises[0]
	f.suggest(row.Sets[1].ID)
	f.ok(th.UpdateProgramExercise, map[string]any{"sets": []any{
		map[string]any{"id": row.Sets[0].ID, "target_reps": 8}, map[string]any{"id": row.Sets[1].ID}}}, a.ID, row.ID)
	s := f.read().Days[0].Exercises[0].Sets
	if s[0].TargetReps != 8 || s[0].TargetWeight != 100 || s[1].TargetReps != 5 || s[1].TargetWeight != 100 || s[1].SuggestedWeight == nil {
		t.Fatalf("sets %+v", s)
	}
}

func TestProgramSwapToAnotherKindNeedsSets(t *testing.T) {
	f := newProgramFixture(t)
	a := f.p.Days[0]
	row := a.Exercises[0]
	if _, err := db.DB.Exec(`UPDATE exercises SET tracking_type = 'time' WHERE id = ?`, f.ex2); err != nil {
		t.Fatal(err)
	}
	code, resp := f.call(th.UpdateProgramExercise, map[string]any{"exercise_id": f.ex2}, a.ID, row.ID)
	if code != 422 || resp["code"] != "REQUIRED" || f.read().Days[0].Exercises[0].ExerciseID != f.ex {
		t.Fatalf("swap without sets: %d %v", code, resp)
	}
	f.ok(th.UpdateProgramExercise, map[string]any{"exercise_id": f.ex2, "sets": []any{map[string]any{"target_duration": 30}}}, a.ID, row.ID)
	if got := f.read().Days[0].Exercises[0]; got.ExerciseID != f.ex2 || len(got.Sets) != 1 || got.Sets[0].TargetDuration != 30 || got.Sets[0].TargetWeight != 0 {
		t.Fatalf("swap with sets: %+v", got)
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
	train(b)
	want("B done twice, the newest one too", b, a)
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

// The due day follows the newest workout of a day still there.
func TestProgramDueDayPassesOverARemovedDay(t *testing.T) {
	f := newProgramFixture(t)
	a, c := f.p.Days[0].ID, f.p.Days[3].ID
	f.train(1, c)
	f.train(2, a)
	f.ok(th.RemoveProgramDay, nil, a, 0)
	p := f.read()
	if got := p.Days[p.CurrentDayIndex].Name; got != "B" {
		t.Fatalf("due %q, want B, the day after C", got)
	}
}
