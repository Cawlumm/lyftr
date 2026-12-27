package stores

import (
	"reflect"
	"testing"

	"github.com/Cawlumm/lyftr-backend/models"
)

func lift(w float64, r int, day string) *BestLift { return &BestLift{Weight: w, Reps: r, Day: day} }

func TestBests(t *testing.T) {
	f := newHistFix(t, "barbell")
	// Day asked for: 2024-06-30.
	f.workout(day(2023, 7, 1, 12), 0, []hset{{150, 1, false}})                                     // 52 weeks before
	f.workout(day(2024, 4, 7, 12), 0, []hset{{100, 5, false}})                                     // 12 weeks before
	f.workout(day(2024, 6, 2, 12), 0, []hset{{200, 1, false}})                                     // 4 weeks before, and now
	f.workout(day(2024, 6, 20, 23), 120, []hset{{100, 8, false}, {300, 1, true}, {90, 20, false}}) // the 21st on the wall
	f.workout(day(2024, 7, 20, 12), 0, []hset{{500, 1, false}})                                    // after the day asked for
	got, err := f.s.Bests(f.uid, "2024-06-30", "")
	if err != nil || len(got.Exercises) != 1 || got.UserID != f.uid || got.Date != "2024-06-30" {
		t.Fatalf("%+v %v", got, err)
	}
	e := got.Exercises[0]
	want := ExerciseBests{
		ExerciseID: f.ex, Name: "Lift", Equipment: "barbell", Heaviest: 500,
		BestSet: lift(500, 1, "2024-07-20"),
		Now:     lift(100, 8, "2024-06-21"),
		Ago4:    lift(200, 1, "2024-06-02"), Ago12: lift(100, 5, "2024-04-07"), Ago52: lift(150, 1, "2023-07-01"),
		Sets4: 2, Sets12: 3, Sets52: 4,
	}
	// The last four weeks are 06-03 to 06-30: 200 x 1 on 06-02 is outside them.
	if !reflect.DeepEqual(e, want) {
		t.Fatalf("\n got %+v now %+v best %+v\nwant %+v", e, e.Now, e.BestSet, want)
	}
}

// The same Best set as the exercise page, set by set of the rule.
func TestBestsAgreesWithTheExercisePage(t *testing.T) {
	for _, c := range []struct {
		equipment string
		sets      []hset
	}{
		{"barbell", []hset{{100, 5, false}, {110, 2, false}, {95, 8, false}}},
		{"barbell", []hset{{100, 15, false}, {100, 20, false}, {80, 30, false}}}, // nothing estimable
		{"barbell", []hset{{0, 12, false}, {20, 15, false}}},
		{"body only", []hset{{0, 12, false}, {10, 12, false}, {20, 8, false}}},
	} {
		f := newHistFix(t, c.equipment)
		for i, s := range c.sets {
			f.workout(day(2024, 1, 1+i, 12), 0, []hset{s})
		}
		page := f.summary()
		got, err := f.s.Bests(f.uid, "2024-02-01", "")
		if err != nil {
			t.Fatal(err)
		}
		e := got.Exercises[0]
		if e.Bodyweight != page.Bodyweight || e.BestSet.Weight != page.BestSet.Weight || e.BestSet.Reps != page.BestSet.Reps {
			t.Errorf("%v: %v %+v, the page says %v %+v", c.sets, e.Bodyweight, e.BestSet, page.Bodyweight, page.BestSet)
		}
	}
}

func (f *hfix) bests(id int64) []SummaryBest {
	f.t.Helper()
	w, err := f.s.Summary(f.uid, id, "")
	if err != nil {
		f.t.Fatal(err)
	}
	return w.Bests
}

// A timed hold is a set of its exercise, not cardio: its time is in no cardio total.
func TestSummaryCardioLeavesHoldsOut(t *testing.T) {
	f := newHistFix(t, "barbell")
	id := f.workout(day(2024, 1, 1, 12), 0, []hset{})
	add := func(name, kind string, order, seconds int, meters float64) int64 {
		ex := mustExec(t, f.conn, `INSERT INTO exercises (name, muscle_group, tracking_type) VALUES (?, 'core', ?)`, name, kind)
		block := mustExec(t, f.conn, `INSERT INTO workout_exercises (workout_id, exercise_id, order_index) VALUES (?, ?, ?)`, id, ex, order)
		mustExec(t, f.conn, `INSERT INTO sets (workout_exercise_id, set_number, duration, distance) VALUES (?, 1, ?, ?)`, block, seconds, meters)
		return ex
	}
	plank := add("Plank", "time", 1, 180, 0)
	add("Run", "distance_time", 2, 600, 2000)

	w, err := f.s.Summary(f.uid, id, "")
	if err != nil || w.CardioSeconds != 600 || w.CardioMeters != 2000 || !reflect.DeepEqual(w.Exercises, []SummaryExercise{{plank, 1}}) {
		t.Fatalf("%+v %v", w, err)
	}
}

func TestSummaries(t *testing.T) {
	f := newHistFix(t, "barbell")
	first := f.workout(day(2024, 1, 1, 12), 0, []hset{{100, 5, false}})
	// Two blocks, a warm-up, on the 3rd by its own clock.
	third := f.workout(day(2024, 1, 2, 23), 120, []hset{{50, 5, true}, {105, 5, false}, {110, 5, false}}, []hset{{60, 12, false}})
	run := mustExec(t, f.conn, `INSERT INTO exercises (name, muscle_group, category, tracking_type) VALUES ('Run', 'legs', 'cardio', 'distance_time')`)
	block := mustExec(t, f.conn, `INSERT INTO workout_exercises (workout_id, exercise_id, order_index) VALUES (?, ?, 2)`, third, run)
	mustExec(t, f.conn, `INSERT INTO sets (workout_exercise_id, set_number, duration, distance) VALUES (?, 1, 600, 2000)`, block)

	list, err := f.s.Summaries(f.uid, SummaryFilter{From: "2024-01-03", To: "2024-01-03", Limit: 50}, "")
	if err != nil || len(list) != 1 {
		t.Fatalf("%+v %v", list, err)
	}
	w := list[0]
	if w.ID != third || w.Day != "2024-01-03" || w.VolumeLbs != 1795 || w.CardioSeconds != 600 || w.CardioMeters != 2000 ||
		!reflect.DeepEqual(w.Exercises, []SummaryExercise{{f.ex, 2}, {f.ex, 1}}) {
		t.Fatalf("%+v", w)
	}
	if len(w.Bests) != 1 || w.Bests[0].Weight != 110 || w.Bests[0].SetID == 0 || w.Bests[0].Name != "Lift" {
		t.Fatalf("bests %+v", w.Bests)
	}
	if list, _ := f.s.Summaries(f.uid, SummaryFilter{To: "2024-01-02", Limit: 50}, ""); len(list) != 1 || list[0].ID != first || len(list[0].Bests) != 0 {
		t.Fatalf("up to the 2nd: %+v", list)
	}
	if list, _ := f.s.Summaries(f.uid, SummaryFilter{Limit: 1, Offset: 1}, ""); len(list) != 1 || list[0].ID != first {
		t.Fatalf("second page: %+v", list)
	}

	// Judged against what came before, whatever is added, changed or deleted later.
	older := f.workout(day(2023, 12, 1, 12), 0, []hset{{200, 5, false}})
	if got := f.bests(third); len(got) != 0 {
		t.Errorf("after a heavier old workout: %+v", got)
	}
	mustExec(t, f.conn, `UPDATE sets SET weight = 80 WHERE workout_exercise_id IN (SELECT id FROM workout_exercises WHERE workout_id = ?)`, older)
	if got := f.bests(first); len(got) != 1 || got[0].Weight != 100 {
		t.Errorf("first after an older lighter one: %+v", got)
	}
	mustExec(t, f.conn, `DELETE FROM workouts WHERE id = ?`, older)
	if got := f.bests(first); len(got) != 0 {
		t.Errorf("first again: %+v", got)
	}
	// Equalling is not new.
	same := f.workout(day(2024, 2, 1, 12), 0, []hset{{110, 5, false}})
	if got := f.bests(same); len(got) != 0 {
		t.Errorf("equalled: %+v", got)
	}
}

func TestRounds(t *testing.T) {
	conn := testDB(t)
	uid := newUser(t, conn, "r@example.com")
	ex := mustExec(t, conn, `INSERT INTO exercises (name, muscle_group, category) VALUES ('E', 'chest', 'strength')`)
	s := NewProgramStore(conn)
	row := []models.CreateProgramExerciseReq{{ExerciseID: ex}}
	p, err := s.Create(uid, models.CreateProgramRequest{Name: "P", Days: []models.CreateProgramDayReq{
		{Name: "A", Exercises: row}, {Name: "B", Exercises: row}, {IsRestDay: true}, {Name: "C", Exercises: row},
	}}, "")
	if err != nil {
		t.Fatal(err)
	}
	a, b, c := p.Days[0].ID, p.Days[1].ID, p.Days[3].ID
	n := 0
	train := func(dayID any) int64 {
		n++
		return mustExec(t, conn, `INSERT INTO workouts (user_id, name, started_at, program_id, program_day_id) VALUES (?, 'w', ?, ?, ?)`,
			uid, day(2024, 1, n, 12), p.ID, dayID)
	}
	// Round 1: A B C. Round 2: A, C (B skipped). Round 3: B, B, C. Now: A.
	for _, d := range []any{a, b, c, a, c, b, b, c, a} {
		train(d)
	}
	// shape is each round as "began:days", a * on the round under way.
	shape := func(limit, offset int) (out []string, more bool) {
		t.Helper()
		got, err := s.Rounds(uid, p.ID, limit, offset)
		if err != nil {
			t.Fatal(err)
		}
		names := map[int64]string{a: "A", b: "B", c: "C"}
		for _, r := range got.Rounds {
			text := r.Began[8:] + ":"
			if r.Current {
				text = "*" + text
			}
			for _, w := range r.Workouts {
				if w.DayID == nil {
					text += "?"
				} else {
					text += names[*w.DayID]
				}
			}
			out = append(out, text)
		}
		return out, got.More
	}
	want := func(step string, rounds ...string) {
		t.Helper()
		if got, _ := shape(12, 0); !reflect.DeepEqual(got, rounds) {
			t.Fatalf("%s: %v, want %v", step, got, rounds)
		}
	}
	want("by the rule", "*09:A", "06:BBC", "04:AC", "01:ABC")
	if got, more := shape(2, 1); !reflect.DeepEqual(got, []string{"06:BBC", "04:AC"}) || !more {
		t.Fatalf("page: %v %v", got, more)
	}
	if got, more := shape(2, 2); !reflect.DeepEqual(got, []string{"04:AC", "01:ABC"}) || more {
		t.Fatalf("last page: %v %v", got, more)
	}
	current, err := s.Get(uid, p.ID, "")
	if err != nil || !reflect.DeepEqual(current.DoneDayIDs, []int64{a}) {
		t.Fatalf("the round of now differs: %v %v", current.DoneDayIDs, err)
	}

	// A day removed ends nothing and keeps its workouts where they were; restored, as before.
	if _, err := s.RemoveDay(uid, p.ID, b, ""); err != nil {
		t.Fatal(err)
	}
	want("B removed", "*09:A", "06:BBC", "04:AC", "01:ABC")
	if _, err := s.RemoveDay(uid, p.ID, c, ""); err != nil {
		t.Fatal(err)
	}
	// The only day left was the newest done: nothing of the next round is done yet.
	want("only A left", "09:A", "06:BBC", "04:AC", "01:ABC")
	for _, id := range []int64{b, c} {
		if _, err := s.RestoreDay(uid, p.ID, id, ""); err != nil {
			t.Fatal(err)
		}
	}
	want("restored", "*09:A", "06:BBC", "04:AC", "01:ABC")
	if _, err := s.UpdateDay(uid, p.ID, b, models.UpdateProgramDayRequest{IsRestDay: ptr(true)}, ""); err != nil {
		t.Fatal(err)
	}
	want("B resting", "*09:A", "06:BBC", "04:AC", "01:ABC")
	if _, err := s.UpdateDay(uid, p.ID, b, models.UpdateProgramDayRequest{IsRestDay: ptr(false)}, ""); err != nil {
		t.Fatal(err)
	}

	// A workout that names no day goes with the next older one that counts.
	train(nil)
	want("no day", "*09:A?", "06:BBC", "04:AC", "01:ABC")

	other := newUser(t, conn, "x@example.com")
	if _, err := s.Rounds(other, p.ID, 12, 0); err == nil {
		t.Fatal("another user's program")
	}
}

// In the round under way a day removed since ends nothing: it and done_day_ids agree.
func TestRounds_removedDayInTheRoundUnderWay(t *testing.T) {
	conn := testDB(t)
	uid := newUser(t, conn, "r@example.com")
	s := NewProgramStore(conn)
	p, err := s.Create(uid, models.CreateProgramRequest{Name: "P", Days: []models.CreateProgramDayReq{{Name: "A"}, {Name: "B"}, {Name: "C"}}}, "")
	if err != nil {
		t.Fatal(err)
	}
	for i, d := range []int{0, 2} {
		mustExec(t, conn, `INSERT INTO workouts (user_id, name, started_at, program_id, program_day_id) VALUES (?, 'w', ?, ?, ?)`,
			uid, day(2024, 1, i+1, 12), p.ID, p.Days[d].ID)
	}
	if _, err := s.RemoveDay(uid, p.ID, p.Days[2].ID, ""); err != nil {
		t.Fatal(err)
	}
	got, err := s.Rounds(uid, p.ID, 12, 0)
	now, _ := s.Get(uid, p.ID, "")
	if err != nil || len(got.Rounds) != 1 || !got.Rounds[0].Current || len(got.Rounds[0].Workouts) != 2 || len(now.DoneDayIDs) != 1 {
		t.Fatalf("%+v done %v %v", got, now.DoneDayIDs, err)
	}
}

func ptr[T any](v T) *T { return &v }
