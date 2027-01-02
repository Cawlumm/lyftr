package stores_test

// Makes the inputs of the plan cases: series of requests picked from what the server holds at each
// step, and a few written out for the corners chance would not reach. The same seed gives the same
// series.

import (
	"encoding/json"
	"fmt"
	"maps"
	"math/rand"
	"slices"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/stores"
)

type gen struct {
	*world
	rng     *rand.Rand
	workout int // workouts made so far, deleted ones too
}

type obj = map[string]any

func (g *gen) chance(percent int) bool { return g.rng.Intn(100) < percent }

func pickOne[T any](g *gen, list []T) T { return list[g.rng.Intn(len(list))] }

func (g *gen) column(query string, args ...any) []int64 {
	rows, err := g.db.Query(query, args...)
	if err != nil {
		g.t.Fatal(err)
	}
	defer rows.Close()
	out := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			g.t.Fatal(err)
		}
		out = append(out, id)
	}
	return out
}

// some is one of the ids, or now and then one that is not there.
func (g *gen) some(ids []int64) int64 {
	if len(ids) == 0 || g.chance(4) {
		return 999
	}
	return pickOne(g, ids)
}

func (g *gen) clientID() string {
	return fmt.Sprintf("00000000-0000-4000-8000-%012d", 1+g.rng.Intn(6))
}

func (g *gen) sets(exercise int) []obj {
	out := []obj{}
	for range g.rng.Intn(3) {
		set := obj{}
		switch exercise {
		case 6:
			set["target_duration"] = 30
		case 5:
			set["target_reps"] = 8 + g.rng.Intn(3)
		default:
			set["target_reps"] = 5 + g.rng.Intn(4)
			set["target_weight"] = float64(20+g.rng.Intn(4)) * 2.5
		}
		out = append(out, set)
	}
	return out
}

func (g *gen) exercise() obj {
	id := 1 + g.rng.Intn(6)
	return obj{"exercise_id": id, "rest_seconds": pickOne(g, []int{60, 90}), "sets": g.sets(id)}
}

func (g *gen) day(name string) obj {
	if g.chance(20) {
		return obj{"name": name, "is_rest_day": true}
	}
	list := []obj{}
	for range g.rng.Intn(4) {
		list = append(list, g.exercise())
	}
	if len(list) > 1 && g.chance(50) {
		list[0]["superset_group"], list[1]["superset_group"] = 7, 7
	}
	return obj{"name": name, "exercises": list}
}

func (g *gen) create() seriesStep {
	days := []obj{}
	for i := range pickOne(g, []int{1, 2, 3, 3, 4}) {
		days = append(days, g.day(string(rune('A'+i))))
	}
	return seriesStep{Op: "create", Request: json.RawMessage(text(obj{"name": fmt.Sprintf("Plan %d", len(g.programs)+1), "days": days}))}
}

// replace is the whole program saved again, with days moved, dropped, added and turned to rest.
func (g *gen) replace(pid int64) seriesStep {
	p := g.program(pid)
	legacy := g.chance(10)
	days := []obj{}
	for _, d := range p.Days {
		if g.chance(20) {
			continue
		}
		list := []obj{}
		for _, ex := range d.Exercises {
			sets := []obj{}
			for _, s := range ex.Sets {
				sets = append(sets, obj{"target_reps": s.TargetReps, "target_weight": s.TargetWeight, "target_duration": s.TargetDuration})
			}
			list = append(list, obj{"exercise_id": ex.ExerciseID, "rest_seconds": ex.RestSeconds, "superset_group": ex.SupersetGroup, "sets": sets})
		}
		day := obj{"name": d.Name, "is_rest_day": d.IsRestDay != g.chance(20), "exercises": list}
		if !legacy {
			day["id"] = d.ID
		}
		days = append(days, day)
	}
	if g.chance(30) {
		days = append(days, g.day("New"))
	}
	if len(days) > 1 && g.chance(30) && !legacy {
		days[0], days[1] = days[1], days[0]
	}
	body := obj{"name": p.Name, "notes": "saved", "days": days}
	if !legacy {
		body["day_ids_known"] = true
	}
	return seriesStep{Op: "replace", Program: pid, Request: json.RawMessage(text(body))}
}

func (g *gen) edit(pid int64) seriesStep {
	p := g.program(pid)
	live := []int64{}
	for _, d := range p.Days {
		live = append(live, d.ID)
	}
	gone := g.column(`SELECT id FROM program_days WHERE program_id = ? AND removed_at IS NOT NULL ORDER BY id`, pid)
	day := g.some(live)
	kind := pickOne(g, []string{"updateInfo", "orderDays", "addDay", "addDay", "updateDay", "updateDay", "removeDay", "removeDay",
		"restoreDay", "restoreDay", "addExercises", "addExercises", "addExercises", "updateExercise", "updateExercise", "updateExercise",
		"removeExercise", "removeExercise", "restoreExercise", "restoreExercise", "orderExercises", "orderExercises"})
	// A change to an exercise needs a day that has one, or the series is mostly refusals.
	removed := map[bool]string{true: "NOT NULL", false: "NULL"}[kind == "restoreExercise"]
	if strings.HasSuffix(kind, "Exercise") || kind == "orderExercises" {
		held := g.column(`SELECT DISTINCT pe.program_day_id FROM program_exercises pe JOIN program_days pd ON pd.id = pe.program_day_id
			WHERE pe.program_id = ? AND pd.removed_at IS NULL AND pe.removed_at IS `+removed+` ORDER BY 1`, pid)
		if len(held) > 0 && g.chance(90) {
			day = pickOne(g, held)
		}
	}
	rows := g.column(`SELECT id FROM program_exercises WHERE program_day_id = ? AND removed_at IS NULL ORDER BY order_index, id`, day)
	goneRows := g.column(`SELECT id FROM program_exercises WHERE program_day_id = ? AND removed_at IS NOT NULL ORDER BY id`, day)
	e := &seriesEdit{Type: kind}
	e.DayID = day
	switch e.Type {
	case "updateInfo":
		name := pickOne(g, []string{" Renamed ", "  ", "Other"})
		e.DayID = 0
		if g.chance(60) {
			e.Name = &name
		}
		if e.Name == nil || g.chance(40) {
			notes := pickOne(g, []string{"", "note"})
			e.Notes = &notes
		}
	case "orderDays":
		e.DayID = 0
		for _, i := range g.rng.Perm(len(live))[:g.rng.Intn(len(live)+1)] {
			e.IDs = append(e.IDs, live[i])
		}
		e.IDs = append(e.IDs, 999)
	case "addDay":
		e.DayID = 0
		data := obj{}
		if g.chance(60) {
			data["client_id"] = g.clientID()
		}
		if g.chance(50) {
			data["position"] = g.rng.Intn(4)
		}
		if g.chance(40) {
			data["copy_of"] = g.some(g.column(`SELECT id FROM program_days WHERE removed_at IS NULL ORDER BY id`))
		}
		if g.chance(60) {
			data["name"] = "Added"
		}
		if g.chance(20) {
			data["is_rest_day"] = true
		}
		e.Data = json.RawMessage(text(data))
	case "updateDay":
		if g.chance(30) {
			name := "Named"
			e.Name = &name
		}
		if e.Name == nil || g.chance(50) {
			rest := g.chance(50)
			e.IsRestDay = &rest
		}
	case "restoreDay":
		e.DayID = g.some(append(gone, live...))
		if len(gone) > 0 && g.chance(80) {
			e.DayID = pickOne(g, gone)
		}
	case "addExercises":
		list := []obj{}
		for range 1 + g.rng.Intn(2) {
			ex := g.exercise()
			if g.chance(60) {
				ex["client_id"] = g.clientID()
			}
			if g.chance(30) {
				delete(ex, "rest_seconds")
			}
			list = append(list, ex)
		}
		data := obj{"exercises": list}
		if g.chance(50) {
			data["position"] = g.rng.Intn(3)
		}
		e.Data = json.RawMessage(text(data))
	case "updateExercise":
		e.RowID = g.some(rows)
		data := obj{}
		if g.chance(30) {
			data["exercise_id"] = 1 + g.rng.Intn(6)
		}
		if g.chance(20) {
			data["notes"] = "slow"
		}
		if g.chance(20) {
			data["rest_seconds"] = 120
		}
		if g.chance(60) {
			sets := []obj{}
			for _, d := range p.Days {
				for _, ex := range d.Exercises {
					if ex.ID != e.RowID {
						continue
					}
					for _, s := range ex.Sets {
						set := obj{}
						if g.chance(70) {
							set["id"] = s.ID
						}
						if g.chance(50) {
							set["target_reps"] = s.TargetReps + g.rng.Intn(2)
						}
						if g.chance(50) {
							// The far decimals of a unit round trip, or a real change.
							set["target_weight"] = s.TargetWeight + pickOne(g, []float64{0, 0.004, 2.5})
						}
						if !g.chance(15) {
							sets = append(sets, set)
						}
					}
				}
			}
			if g.chance(30) {
				sets = append(sets, obj{"target_reps": 6, "target_weight": 40})
			}
			if len(sets) > 1 && g.chance(30) {
				sets[0], sets[1] = sets[1], sets[0]
			}
			data["sets"] = sets
		}
		e.Data = json.RawMessage(text(data))
	case "removeExercise":
		e.RowID = g.some(rows)
	case "restoreExercise":
		e.RowID = g.some(append(goneRows, rows...))
		if len(goneRows) > 0 && g.chance(80) {
			e.RowID = pickOne(g, goneRows)
		}
	case "orderExercises":
		list := []obj{}
		for _, i := range g.rng.Perm(len(rows)) {
			if g.chance(85) {
				list = append(list, obj{"id": rows[i], "superset_group": nil})
			}
		}
		if len(list) > 1 && g.chance(70) {
			at := g.rng.Intn(len(list) - 1)
			list[at]["superset_group"], list[at+1]["superset_group"] = 1, 1
			if g.chance(10) {
				list[len(list)-1]["superset_group"] = 1
			}
		}
		e.Exercises = json.RawMessage(text(list))
	}
	return seriesStep{Op: "edit", Program: pid, Edit: e}
}

// Few instants, so that ties and neighbours a millisecond apart happen, with offsets on both sides
// of midnight.
func (g *gen) moment() (string, int) {
	at := fmt.Sprintf("2026-03-%02dT%s", 1+g.rng.Intn(6), pickOne(g, []string{"00:30:00Z", "12:00:00Z", "12:00:00.001Z", "23:30:00Z"}))
	return at, pickOne(g, []int{-720, -300, 0, 60, 840})
}

func (g *gen) log(sets bool) seriesStep {
	at, offset := g.moment()
	body := obj{"name": "W", "started_at": at, "tz_offset_minutes": offset}
	if len(g.programs) > 0 && !g.chance(5) {
		pid := pickOne(g, g.programs)
		p := g.program(pid)
		body["program_id"] = pid
		if g.chance(3) {
			body["program_id"] = 999
		}
		days := g.column(`SELECT id FROM program_days ORDER BY id`)
		switch {
		case g.chance(12):
		case g.chance(20) && len(days) > 0: // any day: removed, resting, another program's
			body["program_day_id"] = pickOne(g, days)
		case len(p.Days) > 0:
			d := p.Days[p.CurrentDayIndex]
			if g.chance(45) {
				d = pickOne(g, p.Days)
			}
			body["program_day_id"] = d.ID
		}
		if sets {
			list := []obj{}
			for _, d := range p.Days {
				if d.ID != body["program_day_id"] && !g.chance(15) {
					continue
				}
				for _, ex := range d.Exercises {
					logged := []obj{}
					for _, s := range ex.Sets {
						weight := s.TargetWeight + pickOne(g, []float64{-2.5, 0, 0, 2.5, 5})
						if s.TargetWeight == 0 {
							weight = pickOne(g, []float64{0, 0, 45})
						}
						set := obj{"weight": max(weight, 0), "reps": max(s.TargetReps+g.rng.Intn(4)-1, 0), "program_set_id": s.ID}
						if g.chance(8) {
							set["is_warmup"] = true
						}
						logged = append(logged, set)
					}
					// A set of the person's own, which counts for what is a best and no more.
					if g.chance(25) {
						logged = append(logged, obj{"weight": 45 + 5*g.rng.Intn(5), "reps": 5})
					}
					if len(logged) > 0 {
						list = append(list, obj{"exercise_id": ex.ExerciseID, "sets": logged})
					}
				}
			}
			body["exercises"] = list
		}
	}
	return seriesStep{Op: "workout", Request: json.RawMessage(text(body))}
}

// next picks a step by the rule's weights.
func (g *gen) next(weights map[string]int, loggedSets bool) seriesStep {
	if len(g.programs) == 0 {
		return g.create()
	}
	total := 0
	ops := []string{"create", "replace", "delete_program", "edit", "workout", "move", "delete_workout", "resolve", "wait"}
	for _, op := range ops {
		total += weights[op]
	}
	n := g.rng.Intn(total)
	op := ""
	for _, o := range ops {
		if n -= weights[o]; n < 0 {
			op = o
			break
		}
	}
	pid := pickOne(g, g.programs)
	workouts := g.column(`SELECT id FROM workouts ORDER BY id`)
	switch op {
	case "create":
		return g.create()
	case "replace":
		return g.replace(pid)
	case "delete_program":
		return seriesStep{Op: op, Program: pid}
	case "workout":
		return g.log(loggedSets)
	case "move":
		if len(workouts) > 0 {
			at, offset := g.moment()
			return seriesStep{Op: op, Workout: pickOne(g, workouts), Request: json.RawMessage(text(obj{"started_at": at, "tz_offset_minutes": offset}))}
		}
		return g.log(loggedSets)
	case "delete_workout":
		if len(workouts) > 0 {
			return seriesStep{Op: op, Workout: pickOne(g, workouts)}
		}
		return g.log(loggedSets)
	case "resolve":
		waiting := g.column(`SELECT ps.id FROM program_sets ps JOIN program_exercises pe ON pe.id = ps.program_exercise_id
			WHERE pe.program_id = ? AND ps.suggested_reps IS NOT NULL ORDER BY ps.id`, pid)
		s := seriesStep{Op: op, Program: pid, Accept: []int64{}, Dismiss: []int64{}}
		for _, id := range waiting {
			switch g.rng.Intn(3) {
			case 0:
				s.Accept = append(s.Accept, id)
			case 1:
				s.Dismiss = append(s.Dismiss, id)
			}
		}
		if g.chance(20) {
			s.Accept = append(s.Accept, 999)
		}
		return s
	case "wait":
		return seriesStep{Op: op, Days: pickOne(g, []int{11, 32})} // never 30 together
	}
	return g.edit(pid)
}

type genRule struct {
	rule          string
	series, steps int
	weights       map[string]int
	loggedSets    bool
	written       map[string][]string
}

func TestPhoneSeriesGenerate(t *testing.T) {
	if !*stores.GenCases {
		t.Skip("run with -gen-cases")
	}
	rules := []genRule{
		{"nextDay", 14, 22, map[string]int{"workout": 60, "edit": 22, "replace": 6, "move": 5, "delete_workout": 5, "create": 3, "delete_program": 1, "wait": 2}, false, writtenCovers},
		{"programRounds", 8, 22, map[string]int{"workout": 68, "edit": 18, "replace": 6, "move": 4, "delete_workout": 4}, false, withCovers(writtenRounds)},
		{"programChange", 22, 16, map[string]int{"edit": 62, "replace": 8, "create": 4, "workout": 16, "wait": 5, "delete_program": 1, "resolve": 2}, true, writtenChanges},
		{"suggestedTargets", 10, 16, map[string]int{"workout": 45, "resolve": 20, "edit": 25, "replace": 3, "create": 3, "wait": 1}, true, writtenSuggestions},
		{"workoutLink", 6, 16, map[string]int{"workout": 60, "edit": 25, "replace": 6, "create": 6, "delete_program": 4, "wait": 3}, false, writtenLinks},
	}
	for ri, r := range rules {
		var cases []stores.NamedCase
		run := func(name string, next func(g *gen, i int) (seriesStep, bool)) {
			t.Run(r.rule+"/"+name, func(t *testing.T) {
				g := &gen{world: newWorld(t, seriesExercises), rng: rand.New(rand.NewSource(int64(1000*ri + len(cases) + 1)))}
				in := seriesInput{Exercises: seriesExercises}
				answers := []string{}
				var last string
				for i := 0; ; i++ {
					s, more := next(g, i)
					if !more {
						break
					}
					raw := text(s)
					in.Steps = append(in.Steps, raw)
					answers = append(answers, g.play(r.rule, raw, &last))
				}
				cases = append(cases, stores.NamedCase{Name: name, Input: in, Answer: answers})
			})
		}
		for _, name := range sortedKeys(r.written) {
			steps := r.written[name]
			run(name, func(_ *gen, i int) (seriesStep, bool) {
				var s seriesStep
				if i >= len(steps) {
					return s, false
				}
				if err := json.Unmarshal([]byte(steps[i]), &s); err != nil {
					t.Fatalf("%s: %s: %v", name, steps[i], err)
				}
				return s, true
			})
		}
		for n := range r.series {
			run(fmt.Sprintf("series %d", n+1), func(g *gen, i int) (seriesStep, bool) {
				if i >= r.steps {
					return seriesStep{}, false
				}
				return g.next(r.weights, r.loggedSets), true
			})
		}
		stores.WriteCaseFile(t, r.rule, cases)
	}
}

func sortedKeys(m map[string][]string) []string {
	out := []string{}
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}

// ---- the written series. Numbers are given out in order: days, exercises and sets from 1. ----

func createStep(days string) string {
	return `{"op":"create","request":{"name":"P","days":[` + days + `]}}`
}

func editStep(edit string) string { return `{"op":"edit","program":1,"edit":` + edit + `}` }

func logStep(day int, hour int, exercises string) string {
	return fmt.Sprintf(`{"op":"workout","request":{"name":"W","started_at":"2026-04-01T%02d:00:00Z","tz_offset_minutes":0,"program_id":1,"program_day_id":%d,"exercises":[%s]}}`, hour, day, exercises)
}

// coverStep logs a workout that stood for several days.
func coverStep(day int, hour int, covered string) string {
	return fmt.Sprintf(`{"op":"workout","request":{"name":"W","started_at":"2026-04-01T%02d:00:00Z","tz_offset_minutes":0,"program_id":1,"program_day_id":%d,"covered_day_ids":[%s],"exercises":[]}}`, hour, day, covered)
}

const fourDays = threeDays + `,{"name":"D"}`

func rows(n int) string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf(`{"exercise_id":%d,"rest_seconds":90,"sets":[{"target_reps":5,"target_weight":100}]}`, 1+i%4)
	}
	return `{"name":"A","exercises":[` + strings.Join(out, ",") + `]}`
}

const threeDays = `{"name":"A"},{"name":"B"},{"name":"C"}`

// sets is a list of n sets as JSON.
func sets(n int) string { return `[` + strings.Repeat(`{},`, n-1) + `{}]` }

func ofSets(n int) string { return `{"exercise_id":1,"sets":` + sets(n) + `}` }

var writtenCovers = map[string][]string{
	"one workout for several days": {createStep(fourDays), coverStep(2, 1, "1,2"), coverStep(4, 2, "3,4"), logStep(1, 3, "")},
	"a workout for days of two rounds": {createStep(fourDays), logStep(1, 1, ""), logStep(2, 2, ""), logStep(3, 3, ""),
		coverStep(1, 4, "4,1"), coverStep(3, 5, "2,3")},
	"covers of a program that changed": {createStep(fourDays), coverStep(3, 1, "1,2,3,99,3"),
		editStep(`{"type":"removeDay","dayId":2}`), editStep(`{"type":"updateDay","dayId":3,"is_rest_day":true}`), logStep(4, 2, "")},
	"one workout day that covers itself": {createStep(`{"name":"A"}`), coverStep(1, 1, "1"), coverStep(1, 2, "1")},
}

func withCovers(cases map[string][]string) map[string][]string {
	out := maps.Clone(cases)
	maps.Copy(out, writtenCovers)
	return out
}

var writtenRounds = map[string][]string{
	"a workout without an offset is counted as UTC": {createStep(threeDays),
		`{"op":"workout","request":{"name":"W","started_at":"2026-04-02T00:30:00Z","tz_offset_minutes":840,"program_id":1,"program_day_id":1}}`,
		`{"op":"workout","request":{"name":"W","started_at":"2026-04-03T23:30:00Z","tz_offset_minutes":840,"program_id":1,"program_day_id":2}}`,
		`{"op":"no_offset","workout":1}`, `{"op":"no_offset","workout":2}`},
	"one workout day": {createStep(`{"name":"A"},{"name":"R","is_rest_day":true}`),
		logStep(1, 1, ""), logStep(1, 2, ""), logStep(1, 3, "")},
	"a day rests in the round under way and after": {createStep(threeDays),
		logStep(1, 1, ""), logStep(2, 2, ""), logStep(3, 3, ""), logStep(1, 4, ""), logStep(2, 5, ""),
		editStep(`{"type":"updateDay","dayId":2,"is_rest_day":true}`), logStep(3, 6, ""),
		editStep(`{"type":"updateDay","dayId":2,"is_rest_day":false}`)},
	"a removed day keeps its place": {createStep(threeDays),
		logStep(1, 1, ""), logStep(2, 2, ""), logStep(3, 3, ""), logStep(1, 4, ""), logStep(2, 5, ""),
		editStep(`{"type":"removeDay","dayId":2}`), logStep(3, 6, ""), editStep(`{"type":"removeDay","dayId":1}`)},
	"built again": {createStep(threeDays), logStep(1, 1, ""), logStep(2, 2, ""),
		editStep(`{"type":"removeDay","dayId":1}`), editStep(`{"type":"removeDay","dayId":2}`), editStep(`{"type":"removeDay","dayId":3}`),
		editStep(`{"type":"addDay","data":{"name":"New"}}`), logStep(4, 3, "")},
	"all resting": {createStep(threeDays), logStep(1, 1, ""), logStep(2, 2, ""),
		editStep(`{"type":"updateDay","dayId":1,"is_rest_day":true}`), editStep(`{"type":"updateDay","dayId":2,"is_rest_day":true}`),
		editStep(`{"type":"updateDay","dayId":3,"is_rest_day":true}`)},
	"workouts without a day": {createStep(threeDays), logStep(0, 1, ""), logStep(1, 2, ""), logStep(0, 3, ""), logStep(2, 4, ""),
		logStep(0, 5, ""), logStep(1, 6, ""), logStep(0, 7, "")},
}

var writtenChanges = map[string][]string{
	"distances and set numbers": {createStep(`{"name":"A","exercises":[{"exercise_id":1,"sets":[{"set_number":3,"target_reps":5,"target_distance":500},{"set_number":1,"target_reps":8,"target_duration":40}]}]}`),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"exercise_id":2}}`),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":[{"id":3,"target_distance":1000},{"id":4}]}}`),
		editStep(`{"type":"addDay","data":{"copy_of":1}}`),
		`{"op":"replace","program":1,"request":{"name":"P","day_ids_known":true,"days":[{"id":1,"name":"A","exercises":[{"exercise_id":1,"sets":[{"set_number":2,"target_distance":250},{"set_number":1,"target_distance":750}]}]}]}}`,
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[{"exercise_id":3,"sets":[{"target_distance":100}]}]}}`)},
	"the same id twice": {createStep(rows(3) + `,{"name":"B"},{"name":"C"}`),
		editStep(`{"type":"orderDays","ids":[2,2,999,1,2]}`),
		editStep(`{"type":"orderExercises","dayId":1,"exercises":[{"id":2,"superset_group":1},{"id":2,"superset_group":null},{"id":1,"superset_group":1}]}`),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":[{"id":1,"target_reps":9},{"id":1,"target_reps":7},{"id":1}]}}`),
		`{"op":"replace","program":1,"request":{"name":"P","day_ids_known":true,"days":[{"id":2,"name":"B"},{"id":2,"name":"B again"},{"id":999,"name":"Unknown"},{"id":1,"name":"A"}]}}`},
	"a copy takes notes and no suggestions": {createStep(`{"name":"A","exercises":[{"exercise_id":1,"notes":"keep","sets":[{"target_reps":5,"target_weight":100}]}]}`),
		logStep(1, 1, logged(`{"weight":110,"reps":5,"program_set_id":1}`)),
		editStep(`{"type":"addDay","data":{"copy_of":1}}`)},
	"rows of a rest day do not count": {
		createStep(`{"name":"A","exercises":[` + ofSets(499) + `,` + ofSets(499) + `]},{"name":"B","exercises":[` + ofSets(495) + `,` + ofSets(495) + `]}`),
		editStep(`{"type":"updateDay","dayId":2,"is_rest_day":true}`),
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[` + ofSets(499) + `]}}`),
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[` + ofSets(496) + `]}}`),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":` + sets(500) + `}}`),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":2,"data":{"sets":` + sets(500) + `}}`),
		editStep(`{"type":"updateDay","dayId":2,"is_rest_day":false}`)},
	"ids gone with a day stay gone, in every program": {createStep(`{"name":"A"},{"name":"B"}`), createStep(`{"name":"Q"}`),
		editStep(`{"type":"addExercises","dayId":2,"data":{"exercises":[{"client_id":"00000000-0000-4000-8000-000000000001","exercise_id":1}]}}`),
		editStep(`{"type":"addDay","data":{"client_id":"00000000-0000-4000-8000-000000000002","name":"C"}}`),
		editStep(`{"type":"addExercises","dayId":4,"data":{"exercises":[{"client_id":"00000000-0000-4000-8000-000000000003","exercise_id":1}]}}`),
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[{"client_id":"00000000-0000-4000-8000-000000000004","exercise_id":1}]}}`),
		editStep(`{"type":"removeDay","dayId":4}`), `{"op":"wait","days":32}`, editStep(`{"type":"updateInfo","notes":"purged"}`),
		`{"op":"replace","program":1,"request":{"name":"P","day_ids_known":true,"days":[{"id":1,"name":"A"}]}}`,
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[{"client_id":"00000000-0000-4000-8000-000000000001","exercise_id":1},{"client_id":"00000000-0000-4000-8000-000000000003","exercise_id":2}]}}`),
		editStep(`{"type":"addDay","data":{"client_id":"00000000-0000-4000-8000-000000000002","name":"C"}}`),
		// Replaced inside a day that was kept.
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[{"client_id":"00000000-0000-4000-8000-000000000004","exercise_id":1}]}}`),
		`{"op":"edit","program":2,"edit":{"type":"addExercises","dayId":3,"data":{"exercises":[{"client_id":"00000000-0000-4000-8000-000000000001","exercise_id":1},{"client_id":"00000000-0000-4000-8000-000000000003","exercise_id":2}]}}}`,
		`{"op":"edit","program":2,"edit":{"type":"addDay","data":{"client_id":"00000000-0000-4000-8000-000000000002"}}}`},
	"days come back out of turn": {createStep(`{"name":"A"},{"name":"B"},{"name":"C"},{"name":"D"}`),
		editStep(`{"type":"removeDay","dayId":2}`), editStep(`{"type":"removeDay","dayId":1}`), editStep(`{"type":"removeDay","dayId":3}`),
		editStep(`{"type":"restoreDay","dayId":1}`), editStep(`{"type":"restoreDay","dayId":3}`), editStep(`{"type":"restoreDay","dayId":2}`)},
	"exercises come back out of turn": {createStep(rows(4)),
		editStep(`{"type":"removeExercise","dayId":1,"rowId":2}`), editStep(`{"type":"removeExercise","dayId":1,"rowId":1}`),
		editStep(`{"type":"removeExercise","dayId":1,"rowId":3}`), editStep(`{"type":"restoreExercise","dayId":1,"rowId":1}`),
		editStep(`{"type":"restoreExercise","dayId":1,"rowId":3}`), editStep(`{"type":"restoreExercise","dayId":1,"rowId":2}`)},
	"a superset of three takes its middle back": {createStep(rows(4)),
		editStep(`{"type":"orderExercises","dayId":1,"exercises":[{"id":1,"superset_group":1},{"id":2,"superset_group":1},{"id":3,"superset_group":1},{"id":4,"superset_group":null}]}`),
		editStep(`{"type":"removeExercise","dayId":1,"rowId":2}`), editStep(`{"type":"restoreExercise","dayId":1,"rowId":2}`)},
	"a restored exercise between two linked since": {createStep(rows(4)),
		editStep(`{"type":"removeExercise","dayId":1,"rowId":2}`),
		editStep(`{"type":"orderExercises","dayId":1,"exercises":[{"id":1,"superset_group":1},{"id":3,"superset_group":1},{"id":4,"superset_group":null}]}`),
		editStep(`{"type":"restoreExercise","dayId":1,"rowId":2}`), editStep(`{"type":"removeExercise","dayId":1,"rowId":4}`)},
	"a superset that would break another stays apart": {createStep(rows(4)),
		editStep(`{"type":"orderExercises","dayId":1,"exercises":[{"id":1,"superset_group":1},{"id":2,"superset_group":1},{"id":3,"superset_group":null},{"id":4,"superset_group":null}]}`),
		editStep(`{"type":"removeExercise","dayId":1,"rowId":2}`),
		editStep(`{"type":"orderExercises","dayId":1,"exercises":[{"id":3,"superset_group":2},{"id":1,"superset_group":2},{"id":4,"superset_group":null}]}`),
		editStep(`{"type":"restoreExercise","dayId":1,"rowId":2}`)},
	"an order that would split a superset": {createStep(rows(4)),
		editStep(`{"type":"orderExercises","dayId":1,"exercises":[{"id":1,"superset_group":1},{"id":2,"superset_group":null},{"id":3,"superset_group":1}]}`),
		editStep(`{"type":"orderDays","ids":[1]}`)},
	"a superset whose members have been parted": {createStep(rows(4)),
		editStep(`{"type":"orderExercises","dayId":1,"exercises":[{"id":1,"superset_group":1},{"id":2,"superset_group":1},{"id":3,"superset_group":null},{"id":4,"superset_group":null}]}`),
		editStep(`{"type":"removeExercise","dayId":1,"rowId":2}`),
		editStep(`{"type":"orderExercises","dayId":1,"exercises":[{"id":3,"superset_group":null},{"id":4,"superset_group":null},{"id":1,"superset_group":null}]}`),
		editStep(`{"type":"restoreExercise","dayId":1,"rowId":2}`)},
	"a suggestion through the far decimals": {createStep(rows(1)),
		logStep(1, 1, logged(`{"weight":110,"reps":5,"program_set_id":1}`)),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":[{"id":1,"target_weight":100.004}]}}`),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":[{"id":1,"target_weight":102.5}]}}`)},
	"an order that does not know a superset": {createStep(rows(4)),
		editStep(`{"type":"orderExercises","dayId":1,"exercises":[{"id":1,"superset_group":null},{"id":2,"superset_group":null},{"id":3,"superset_group":1},{"id":4,"superset_group":1}]}`),
		editStep(`{"type":"orderExercises","dayId":1,"exercises":[{"id":2,"superset_group":1},{"id":1,"superset_group":1}]}`),
		editStep(`{"type":"addExercises","dayId":1,"data":{"position":1,"exercises":[{"exercise_id":6}]}}`),
		editStep(`{"type":"addExercises","dayId":1,"data":{"position":3,"exercises":[{"exercise_id":5}]}}`)},
	"thirty days of undo": {createStep(rows(2) + `,` + rows(1)),
		logStep(2, 1, ""), logStep(1, 2, ""),
		editStep(`{"type":"removeDay","dayId":2}`),
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[{"client_id":"00000000-0000-4000-8000-000000000001","exercise_id":5}]}}`),
		editStep(`{"type":"removeExercise","dayId":1,"rowId":4}`),
		`{"op":"wait","days":29}`, editStep(`{"type":"updateInfo","notes":"still there"}`),
		`{"op":"wait","days":2}`, editStep(`{"type":"restoreDay","dayId":2}`), editStep(`{"type":"updateInfo","notes":"cleared"}`),
		editStep(`{"type":"restoreDay","dayId":2}`), editStep(`{"type":"restoreExercise","dayId":1,"rowId":4}`),
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[{"client_id":"00000000-0000-4000-8000-000000000001","exercise_id":5}]}}`)},
	"a retried day": {createStep(`{"name":"A"}`),
		editStep(`{"type":"addDay","data":{"client_id":"00000000-0000-4000-8000-000000000001","name":"B"}}`),
		editStep(`{"type":"addDay","data":{"client_id":"00000000-0000-4000-8000-000000000001","name":"B"}}`),
		editStep(`{"type":"removeDay","dayId":2}`),
		editStep(`{"type":"addDay","data":{"client_id":"00000000-0000-4000-8000-000000000001","name":"B"}}`),
		`{"op":"wait","days":31}`,
		editStep(`{"type":"addDay","data":{"client_id":"00000000-0000-4000-8000-000000000001","name":"B"}}`)},
	"copies": {createStep(rows(2) + `,{"name":"R","is_rest_day":true}`),
		`{"op":"create","request":{"name":"Q","days":[` + rows(1) + `]}}`,
		editStep(`{"type":"addDay","data":{"copy_of":3}}`), editStep(`{"type":"addDay","data":{"copy_of":2,"position":0}}`),
		editStep(`{"type":"addDay","data":{"copy_of":1,"name":"Again","is_rest_day":true}}`),
		editStep(`{"type":"removeDay","dayId":1}`), editStep(`{"type":"addDay","data":{"copy_of":1}}`)},
	"saved whole": {createStep(rows(2) + `,` + rows(1) + `,{"name":"C"}`), logStep(1, 1, ""), logStep(2, 2, ""), logStep(3, 3, ""),
		editStep(`{"type":"removeDay","dayId":3}`),
		`{"op":"replace","program":1,"request":{"name":"P","day_ids_known":true,"days":[{"id":2,"name":"A","is_rest_day":true},{"name":"New"}]}}`,
		`{"op":"replace","program":1,"request":{"name":"P","day_ids_known":true,"days":[{"id":2,"name":"Still resting","is_rest_day":true,"exercises":[{"exercise_id":1}]}]}}`,
		editStep(`{"type":"updateDay","dayId":2,"is_rest_day":false}`), editStep(`{"type":"restoreDay","dayId":3}`),
		`{"op":"replace","program":1,"request":{"name":"P","day_ids_known":true,"days":[{"name":"Only new"}]}}`},
	"saved by an app without day ids": {createStep(threeDays), logStep(2, 1, ""),
		`{"op":"replace","program":1,"request":{"name":"P","days":[{"name":"A"},{"name":"B renamed"}]}}`},
	"a swap asks for the same things": {createStep(rows(1)),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"exercise_id":6}}`),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"exercise_id":2}}`),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"exercise_id":6,"sets":[{"id":2,"target_duration":30}]}}`)},
	"a program's limit": {
		createStep(`{"name":"A","exercises":[` + strings.Repeat(`{"exercise_id":1,"sets":[`+strings.Repeat(`{},`, 497)+`{}]},`, 3) +
			`{"exercise_id":1,"sets":[` + strings.Repeat(`{},`, 497) + `{}]}]}`),
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[{"exercise_id":2,"sets":[{},{},{}]}]}}`),
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[{"exercise_id":2,"sets":[{},{}]}]}}`),
		editStep(`{"type":"addDay","data":{}}`)},
	"a rest day takes no exercises": {createStep(`{"name":"R","is_rest_day":true}`),
		editStep(`{"type":"addExercises","dayId":1,"data":{"exercises":[{"exercise_id":1}]}}`)},
}

func logged(sets string) string { return `{"exercise_id":1,"sets":[` + sets + `]}` }

var writtenSuggestions = map[string][]string{
	"a warm-up is no best": {createStep(rows(1)),
		logStep(1, 1, logged(`{"weight":300,"reps":5,"is_warmup":true}`)),
		logStep(1, 2, logged(`{"weight":150,"reps":5,"program_set_id":1}`))},
	"a better suggestion that is no best loses the mark": {createStep(rows(1)),
		logStep(1, 1, logged(`{"weight":110,"reps":5,"program_set_id":1}`)),
		logStep(1, 2, logged(`{"weight":200,"reps":5}`)),
		logStep(1, 3, logged(`{"weight":120,"reps":5,"program_set_id":1}`))},
	"a changed target clears the suggestion": {createStep(`{"name":"A","exercises":[{"exercise_id":1,"sets":[{"target_reps":5,"target_weight":100,"target_duration":30,"target_distance":50}]}]}`),
		logStep(1, 1, logged(`{"weight":110,"reps":5,"program_set_id":1}`)),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":[{"id":1,"target_duration":45}]}}`),
		logStep(1, 2, logged(`{"weight":110,"reps":5,"program_set_id":1}`)),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":[{"id":1,"target_distance":60}]}}`),
		logStep(1, 3, logged(`{"weight":110,"reps":5,"program_set_id":1}`)),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":[{"id":1,"target_weight":100.3}]}}`)},
	"a best without weight": {createStep(`{"name":"A","exercises":[{"exercise_id":5,"sets":[{"target_reps":8}]}]}`),
		logStep(1, 1, `{"exercise_id":5,"sets":[{"weight":0,"reps":15}]}`),
		logStep(1, 2, `{"exercise_id":5,"sets":[{"weight":0,"reps":10,"program_set_id":1}]}`),
		`{"op":"resolve","program":1,"accept":[1],"dismiss":[]}`,
		logStep(1, 3, `{"exercise_id":5,"sets":[{"weight":0,"reps":10,"program_set_id":1}]}`),
		logStep(1, 4, `{"exercise_id":5,"sets":[{"weight":0,"reps":11,"program_set_id":1}]}`)},
	"a first weight is written in once": {createStep(`{"name":"A","exercises":[{"exercise_id":1,"sets":[{"target_reps":5}]},{"exercise_id":1,"sets":[{"target_reps":8},{}]},{"exercise_id":5,"sets":[{"target_reps":8}]}]}`),
		logStep(1, 1, `{"exercise_id":1,"sets":[{"weight":50,"reps":4,"program_set_id":1}]},{"exercise_id":1,"sets":[{"weight":40,"reps":8,"program_set_id":2},{"weight":30,"reps":6,"program_set_id":3}]},{"exercise_id":5,"sets":[{"weight":0,"reps":8,"program_set_id":4}]}`),
		logStep(1, 2, logged(`{"weight":45,"reps":5,"program_set_id":1}`)),
		logStep(1, 3, logged(`{"weight":60,"reps":5,"program_set_id":1}`))},
	"a weight comes after reps were beaten without one": {createStep(`{"name":"A","exercises":[{"exercise_id":1,"sets":[{"target_reps":5}]}]}`),
		logStep(1, 1, logged(`{"weight":0,"reps":12,"program_set_id":1}`)),
		logStep(1, 2, logged(`{"weight":20,"reps":6,"program_set_id":1}`))},
	"a first weight goes with its workout": {createStep(`{"name":"A","exercises":[{"exercise_id":1,"sets":[{"target_reps":8}]}]}`),
		logStep(1, 1, logged(`{"weight":500,"reps":8,"program_set_id":1}`)),
		logStep(1, 2, logged(`{"weight":55,"reps":8,"program_set_id":1}`)),
		`{"op":"delete_workout","workout":1}`,
		`{"op":"delete_workout","workout":2}`,
		logStep(1, 3, logged(`{"weight":60,"reps":8,"program_set_id":1}`))},
	"a weight taken away by hand is not asked about": {createStep(`{"name":"A","exercises":[{"exercise_id":1,"sets":[{"target_reps":8}]}]}`),
		logStep(1, 1, logged(`{"weight":50,"reps":8,"program_set_id":1}`)),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":[{"id":1,"target_weight":0}]}}`),
		logStep(1, 2, logged(`{"weight":55,"reps":8,"program_set_id":1}`)),
		`{"op":"delete_workout","workout":1}`},
	"an increase taken stays when its first workout goes": {createStep(`{"name":"A","exercises":[{"exercise_id":1,"sets":[{"target_reps":8}]}]}`),
		logStep(1, 1, logged(`{"weight":50,"reps":8,"program_set_id":1}`)),
		logStep(1, 2, logged(`{"weight":55,"reps":8,"program_set_id":1}`)),
		`{"op":"resolve","program":1,"accept":[1],"dismiss":[]}`,
		`{"op":"delete_workout","workout":1}`},
	"a suggestion only goes up": {createStep(rows(1)),
		logStep(1, 1, logged(`{"weight":110,"reps":5,"program_set_id":1}`)),
		logStep(1, 2, logged(`{"weight":105,"reps":9,"program_set_id":1}`)),
		logStep(1, 3, logged(`{"weight":110,"reps":6,"program_set_id":1}`)),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":[{"id":1,"target_weight":100.004}]}}`),
		editStep(`{"type":"updateExercise","dayId":1,"rowId":1,"data":{"sets":[{"id":1,"target_reps":8}]}}`)},
	"a best is judged against the workouts before": {createStep(rows(1)),
		logStep(1, 1, logged(`{"weight":200,"reps":5}`)),
		logStep(1, 2, logged(`{"weight":150,"reps":5,"program_set_id":1}`)),
		`{"op":"resolve","program":1,"accept":[1],"dismiss":[]}`,
		logStep(1, 3, logged(`{"weight":200,"reps":6,"program_set_id":1}`)),
		`{"op":"resolve","program":1,"accept":[],"dismiss":[1]}`,
		logStep(1, 4, logged(`{"weight":250,"reps":1,"is_warmup":true},{"weight":200,"reps":6,"program_set_id":1}`))},
	"a removed day is answered for": {createStep(rows(1) + `,` + rows(1)),
		logStep(1, 1, logged(`{"weight":110,"reps":5,"program_set_id":1}`)),
		editStep(`{"type":"removeDay","dayId":1}`),
		`{"op":"resolve","program":1,"accept":[1],"dismiss":[]}`,
		editStep(`{"type":"restoreDay","dayId":1}`)},
	"sets out of sight": {createStep(rows(2)),
		logStep(1, 1, logged(`{"weight":110,"reps":5,"program_set_id":1}`)),
		editStep(`{"type":"removeExercise","dayId":1,"rowId":1}`),
		logStep(1, 2, logged(`{"weight":120,"reps":5,"program_set_id":1}`)),
		`{"op":"resolve","program":1,"accept":[1],"dismiss":[]}`,
		editStep(`{"type":"restoreExercise","dayId":1,"rowId":1}`),
		editStep(`{"type":"updateDay","dayId":1,"is_rest_day":true}`),
		logStep(1, 3, logged(`{"weight":120,"reps":5,"program_set_id":1}`)),
		editStep(`{"type":"updateDay","dayId":1,"is_rest_day":false}`)},
}

var writtenLinks = map[string][]string{
	"what a workout keeps": {createStep(`{"name":"A"},{"name":"R","is_rest_day":true},{"name":"C"}`),
		`{"op":"create","request":{"name":"Q","days":[{"name":"Q1"}]}}`,
		logStep(1, 1, ""), logStep(2, 2, ""), logStep(4, 3, ""), logStep(99, 4, ""),
		`{"op":"workout","request":{"name":"W","program_day_id":1,"started_at":"2026-04-02T00:00:00Z"}}`,
		`{"op":"workout","request":{"name":"W","program_id":99,"program_day_id":1,"started_at":"2026-04-02T01:00:00Z"}}`,
		editStep(`{"type":"removeDay","dayId":3}`), logStep(3, 5, ""),
		`{"op":"delete_program","program":1}`},
}
