package stores

import (
	"math"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
)

// Kilo weights where the app's unrounded pounds sit just above an import's four places.
var halfKilos = []float64{1.5, 5.5, 6.5, 7.5, 10.5, 30.5, 67.5, 91.5, 187.5, 337.5, 396.5, 457.5, 476.5, 562.5}

func TestImportedAndTypedKilosAreTheSameWeight(t *testing.T) {
	for _, kg := range halfKilos {
		for _, reps := range []int{1, 3, 5, 8, 10, 15} {
			f := newHistFix(t, "barbell")
			typed := kg * models.LbsPerKg
			imported := math.Round(typed*10000) / 10000
			f.workout(day(2024, 1, 1, 12), 0, []hset{{imported, reps, false}})
			second := f.workout(day(2024, 1, 2, 12), 0, []hset{{typed, reps, false}})
			if got := f.bests(second); len(got) != 0 {
				t.Errorf("%v kg x %d: the same weight is a new best %+v", kg, reps, got)
			}
			b, err := f.s.Bests(f.uid, "2024-01-03", "")
			if err != nil || b.Exercises[0].BestSet.Day != "2024-01-01" {
				t.Errorf("%v kg x %d: best moved to the later day", kg, reps)
			}
			page := f.summary()
			if reps <= 12 && page.BestSet.Weight != imported {
				t.Errorf("%v kg x %d: the page's best moved", kg, reps)
			}
		}
	}
}

// The day asked for is 2024-06-30. One set on one day, in or out of each window and count.
func TestBestsEdges(t *testing.T) {
	for _, c := range []struct {
		on                    string
		now, ago4             bool
		sets4, sets12, sets52 int
	}{
		{"2024-05-18", false, false, 0, 1, 1},
		{"2024-05-19", false, true, 0, 1, 1},
		{"2024-06-02", false, true, 0, 1, 1},
		{"2024-06-03", true, true, 1, 1, 1},
		{"2024-06-15", true, true, 1, 1, 1},
		{"2024-06-16", true, false, 1, 1, 1},
		{"2024-06-30", true, false, 1, 1, 1},
		{"2024-07-01", false, false, 0, 0, 0},
		{"2024-04-07", false, false, 0, 0, 1},
		{"2024-04-08", false, false, 0, 1, 1},
		{"2023-07-02", false, false, 0, 0, 0},
		{"2023-07-03", false, false, 0, 0, 1},
	} {
		f := newHistFix(t, "barbell")
		at, _ := time.Parse("2006-01-02 15", c.on+" 12")
		f.workout(at, 0, []hset{{100, 1, false}})
		got, err := f.s.Bests(f.uid, "2024-06-30", "")
		if err != nil {
			t.Fatal(err)
		}
		e := got.Exercises[0]
		if (e.Now != nil) != c.now || (e.Ago4 != nil) != c.ago4 || e.Sets4 != c.sets4 || e.Sets12 != c.sets12 || e.Sets52 != c.sets52 {
			t.Errorf("%s: now %v ago_4 %v sets %d %d %d", c.on, e.Now != nil, e.Ago4 != nil, e.Sets4, e.Sets12, e.Sets52)
		}
	}
}

func TestBestsCountTiesAndHeaviest(t *testing.T) {
	f := newHistFix(t, "barbell")
	// Three identical sets are three; 200 x 1 is heavier than the best, 190 x 5.
	f.workout(day(2024, 6, 10, 12), 0, []hset{{190, 5, false}, {190, 5, false}, {190, 5, false}, {200, 1, false}})
	f.workout(day(2024, 6, 11, 12), 0, []hset{{190, 5, false}})
	got, err := f.s.Bests(f.uid, "2024-06-30", "")
	e := got.Exercises[0]
	if err != nil || e.Sets4 != 5 || e.Heaviest != 200 || *e.BestSet != (BestLift{190, 5, "2024-06-10"}) || e.Bodyweight {
		t.Fatalf("%+v %+v %v", e, e.BestSet, err)
	}
	for equipment, weight := range map[string]float64{"body only": 10, "barbell": 0} {
		f := newHistFix(t, equipment)
		f.workout(day(2024, 6, 10, 12), 0, []hset{{weight, 8, false}})
		got, err := f.s.Bests(f.uid, "2024-06-30", "")
		if err != nil || !got.Exercises[0].Bodyweight || got.Exercises[0].BestSet == nil {
			t.Errorf("%s at %v: %+v %v", equipment, weight, got.Exercises, err)
		}
	}
}

func TestSummaryBestsNameTheSetAndBreakEqualStartsByID(t *testing.T) {
	f := newHistFix(t, "barbell")
	at := day(2024, 1, 1, 12)
	first := f.workout(at, 0, []hset{{100, 5, false}})
	second := f.workout(at, 0, []hset{{90, 5, false}, {110, 5, false}, {110, 5, false}})
	if got := f.bests(first); len(got) != 0 {
		t.Errorf("the first of two with one start: %+v", got)
	}
	var want int64
	if err := f.conn.QueryRow(`SELECT s.id FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
		WHERE we.workout_id = ? AND s.set_number = 2`, second).Scan(&want); err != nil {
		t.Fatal(err)
	}
	if got := f.bests(second); len(got) != 1 || got[0].SetID != want || got[0].Reps != 5 {
		t.Errorf("want set %d, got %+v", want, got)
	}
}

// Bodyweight is judged by what was known then: adding weight later starts the bests afresh and
// leaves the earlier ones.
func TestSummaryBestsWhenBodyweightGainsWeight(t *testing.T) {
	f := newHistFix(t, "dumbbell")
	f.workout(day(2024, 1, 1, 12), 0, []hset{{0, 8, false}})
	more := f.workout(day(2024, 1, 2, 12), 0, []hset{{0, 12, false}})
	loaded := f.workout(day(2024, 1, 3, 12), 0, []hset{{25, 5, false}})
	heavier := f.workout(day(2024, 1, 4, 12), 0, []hset{{30, 5, false}})
	for name, c := range map[string]struct {
		id   int64
		want int
	}{"more reps": {more, 1}, "first with weight": {loaded, 0}, "heavier": {heavier, 1}} {
		if got := f.bests(c.id); len(got) != c.want {
			t.Errorf("%s: %+v", name, got)
		}
	}
}

func TestSummaryCardioSurvivesATypeChange(t *testing.T) {
	f := newHistFix(t, "machine")
	id := f.workout(day(2024, 1, 1, 12), 0, []hset{})
	var block int64
	if err := f.conn.QueryRow(`SELECT id FROM workout_exercises WHERE workout_id = ?`, id).Scan(&block); err != nil {
		t.Fatal(err)
	}
	mustExec(t, f.conn, `INSERT INTO sets (workout_exercise_id, set_number, duration, distance) VALUES (?, 1, 600, 2000)`, block)
	for _, kind := range []string{"distance_time", "weight_reps"} {
		mustExec(t, f.conn, `UPDATE exercises SET tracking_type = ? WHERE id = ?`, kind, f.ex)
		w, err := f.s.Summary(f.uid, id, "")
		if err != nil || w.CardioSeconds != 600 || w.CardioMeters != 2000 || len(w.Exercises) != 0 {
			t.Errorf("as %s: %+v %v", kind, w, err)
		}
	}
}

type roundsFix struct {
	t   *testing.T
	s   *ProgramStore
	uid int64
	p   models.Program
	n   int
	run func(dayID any)
}

func newRoundsFix(t *testing.T, days ...string) *roundsFix {
	t.Helper()
	conn := testDB(t)
	f := &roundsFix{t: t, s: NewProgramStore(conn), uid: newUser(t, conn, "r@example.com")}
	var req []models.CreateProgramDayReq
	for _, d := range days {
		req = append(req, models.CreateProgramDayReq{Name: d})
	}
	var err error
	if f.p, err = f.s.Create(f.uid, models.CreateProgramRequest{Name: "P", Days: req}, ""); err != nil {
		t.Fatal(err)
	}
	f.run = func(dayID any) {
		f.n++
		mustExec(t, conn, `INSERT INTO workouts (user_id, name, started_at, program_id, program_day_id) VALUES (?, 'w', ?, ?, ?)`,
			f.uid, day(2024, 1, f.n, 12), f.p.ID, dayID)
	}
	return f
}

func (f *roundsFix) day(name string) int64 {
	for _, d := range f.p.Days {
		if d.Name == name {
			return d.ID
		}
	}
	f.t.Fatal("no day", name)
	return 0
}

// shape is each round as the day names, oldest first, with * on the round under way.
func (f *roundsFix) shape() string {
	f.t.Helper()
	got, err := f.s.Rounds(f.uid, f.p.ID, 52, 0)
	if err != nil {
		f.t.Fatal(err)
	}
	names := map[int64]string{}
	for _, d := range f.p.Days {
		names[d.ID] = d.Name
	}
	var out []string
	for _, r := range got.Rounds {
		text := ""
		if r.Current {
			text = "*"
		}
		for _, w := range r.Workouts {
			text += names[*w.DayID]
		}
		out = append(out, text)
	}
	return strings.Join(out, " ")
}

func (f *roundsFix) do(_ any, err error) {
	f.t.Helper()
	if err != nil {
		f.t.Fatal(err)
	}
}

func TestRoundsOfAProgramBuiltAgainOrAllResting(t *testing.T) {
	for name, undo := range map[string]func(f *roundsFix){
		"built again": func(f *roundsFix) {
			for _, n := range []string{"A", "B"} {
				f.do(f.s.RemoveDay(f.uid, f.p.ID, f.day(n), ""))
			}
			f.do(f.s.AddDay(f.uid, f.p.ID, models.AddProgramDayRequest{Name: "N"}, ""))
		},
		"all resting": func(f *roundsFix) {
			for _, n := range []string{"A", "B"} {
				f.do(f.s.UpdateDay(f.uid, f.p.ID, f.day(n), models.UpdateProgramDayRequest{IsRestDay: ptr(true)}, ""))
			}
		},
	} {
		f := newRoundsFix(t, "A", "B")
		for _, n := range []string{"A", "B", "A", "B", "A"} {
			f.run(f.day(n))
		}
		undo(f)
		if got := f.shape(); got != "A AB AB" {
			t.Errorf("%s: %q, want the rounds as they were", name, got)
		}
	}
}

func TestRoundsWithOneWorkoutDay(t *testing.T) {
	f := newRoundsFix(t, "A")
	for range 3 {
		f.run(f.day("A"))
	}
	if got := f.shape(); got != "A A A" {
		t.Errorf("one day: %q", got)
	}
	p, err := f.s.Get(f.uid, f.p.ID, "")
	if err != nil || !reflect.DeepEqual(p.DoneDayIDs, []int64{}) {
		t.Errorf("done %v %v", p.DoneDayIDs, err)
	}
}

// Two neighbours removed, one after the other: the past keeps its order, and each comes back to
// its place whichever is restored first.
func TestRemovedNeighboursKeepTheirPlaces(t *testing.T) {
	f := newRoundsFix(t, "A", "B", "C", "D")
	for _, n := range []string{"A", "B", "C", "D", "A", "B", "C", "D"} {
		f.run(f.day(n))
	}
	before := f.shape()
	f.do(f.s.RemoveDay(f.uid, f.p.ID, f.day("B"), ""))
	f.do(f.s.RemoveDay(f.uid, f.p.ID, f.day("C"), ""))
	// (The round under way shows as finished: D, the last day, was done.)
	if got := f.shape(); got != before {
		t.Errorf("rounds %q, want %q", got, before)
	}
	order := func() (out string) {
		p, err := f.s.Get(f.uid, f.p.ID, "")
		if err != nil {
			t.Fatal(err)
		}
		for _, d := range p.Days {
			out += d.Name
		}
		return out
	}
	f.do(f.s.RestoreDay(f.uid, f.p.ID, f.day("B"), ""))
	if got := order(); got != "ABD" {
		t.Errorf("B back first: %s", got)
	}
	f.do(f.s.RestoreDay(f.uid, f.p.ID, f.day("C"), ""))
	if got := order(); got != "ABCD" {
		t.Errorf("then C: %s", got)
	}
}

// The order of removal is what counts, not the order the rows were made in, even within a second.
func TestRemovedInReverseOfTheirIDs(t *testing.T) {
	f := newRoundsFix(t, "A", "B", "C", "D")
	for _, n := range []string{"C", "B"} {
		f.do(f.s.RemoveDay(f.uid, f.p.ID, f.day(n), ""))
		time.Sleep(5 * time.Millisecond)
	}
	for _, n := range []string{"A", "B", "C", "D", "A"} {
		f.run(f.day(n))
	}
	if got := f.shape(); got != "*A ABCD" {
		t.Errorf("rounds %q", got)
	}
}

func TestRemovedNeighbourExercisesKeepTheirPlaces(t *testing.T) {
	f := newRoundsFix(t, "A")
	ex := mustExec(t, f.s.db, `INSERT INTO exercises (name, muscle_group, category) VALUES ('E', 'chest', 'strength')`)
	add := models.AddProgramExercisesRequest{}
	for i := range 4 {
		add.Exercises = append(add.Exercises, models.AddProgramExerciseReq{ExerciseID: ex, Notes: strconv.Itoa(i)})
	}
	d := f.day("A")
	f.do(f.s.AddExercises(f.uid, f.p.ID, d, add, ""))
	rows := func() (out string, ids map[string]int64) {
		p, err := f.s.Get(f.uid, f.p.ID, "")
		if err != nil {
			t.Fatal(err)
		}
		ids = map[string]int64{}
		for _, e := range p.Days[0].Exercises {
			out += e.Notes
			ids[e.Notes] = e.ID
		}
		return out, ids
	}
	_, ids := rows()
	f.do(f.s.RemoveExercise(f.uid, f.p.ID, d, ids["1"], ""))
	f.do(f.s.RemoveExercise(f.uid, f.p.ID, d, ids["2"], ""))
	f.do(f.s.RestoreExercise(f.uid, f.p.ID, d, ids["1"], ""))
	if got, _ := rows(); got != "013" {
		t.Errorf("1 back first: %s", got)
	}
	f.do(f.s.RestoreExercise(f.uid, f.p.ID, d, ids["2"], ""))
	if got, _ := rows(); got != "0123" {
		t.Errorf("then 2: %s", got)
	}
}
