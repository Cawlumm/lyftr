package stores

import (
	"database/sql"
	"encoding/json"
	"testing"
	"time"
)

type yrSet struct {
	weight float64
	reps   int
	warmup bool
}

func yrExercise(t *testing.T, conn *sql.DB, name, muscle string) int64 {
	t.Helper()
	res, err := conn.Exec(`INSERT INTO exercises (name, muscle_group, category) VALUES (?, ?, 'strength')`, name, muscle)
	if err != nil {
		t.Fatal(err)
	}
	id, _ := res.LastInsertId()
	return id
}

// yrWorkout stores started_at in Go's String() form, the shape the driver really writes.
func yrWorkout(t *testing.T, conn *sql.DB, uid int64, startedUTC string, offset, duration int) int64 {
	t.Helper()
	ts, err := time.Parse("2006-01-02 15:04:05", startedUTC)
	if err != nil {
		t.Fatal(err)
	}
	res, err := conn.Exec(`INSERT INTO workouts (user_id, name, duration, started_at, tz_offset_minutes) VALUES (?, 'w', ?, ?, ?)`,
		uid, duration, ts.UTC().String(), offset)
	if err != nil {
		t.Fatal(err)
	}
	id, _ := res.LastInsertId()
	return id
}

func yrBlock(t *testing.T, conn *sql.DB, workoutID, exerciseID int64, sets ...yrSet) {
	t.Helper()
	res, err := conn.Exec(`INSERT INTO workout_exercises (workout_id, exercise_id) VALUES (?, ?)`, workoutID, exerciseID)
	if err != nil {
		t.Fatal(err)
	}
	weID, _ := res.LastInsertId()
	for i, s := range sets {
		w := 0
		if s.warmup {
			w = 1
		}
		if _, err := conn.Exec(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight, is_warmup) VALUES (?, ?, ?, ?, ?)`,
			weID, i+1, s.reps, s.weight, w); err != nil {
			t.Fatal(err)
		}
	}
}

func yrSetup(t *testing.T) (*WorkoutStore, *sql.DB, int64) {
	t.Helper()
	conn := testDB(t)
	return NewWorkoutStore(conn), conn, newUser(t, conn, "yr@example.com")
}

func yrGet(t *testing.T, s *WorkoutStore, uid int64, year int) YearReview {
	t.Helper()
	r, err := s.YearReview(uid, year, "en")
	if err != nil {
		t.Fatalf("YearReview: %v", err)
	}
	return r
}

func TestYearReview_window_localDay(t *testing.T) {
	s, conn, uid := yrSetup(t)
	// 2026-12-31 23:30 UTC at +120 is 2027-01-01 01:30 local: belongs to 2027, a Friday, hour 1.
	yrWorkout(t, conn, uid, "2026-12-31 23:30:00", 120, 600)
	// 2027-01-01 01:00 UTC at -240 is 2026-12-31 21:00 local: belongs to 2026, a Thursday, hour 21.
	yrWorkout(t, conn, uid, "2027-01-01 01:00:00", -240, 300)

	r26, r27 := yrGet(t, s, uid, 2026), yrGet(t, s, uid, 2027)
	if r26.Workouts != 1 || r27.Workouts != 1 {
		t.Fatalf("workouts 2026=%d 2027=%d, want 1 and 1", r26.Workouts, r27.Workouts)
	}
	if r26.DurationSeconds != 300 || r27.DurationSeconds != 600 {
		t.Errorf("durations = %d, %d", r26.DurationSeconds, r27.DurationSeconds)
	}
	if r26.Hours[21] != 1 || r26.Weekdays[3] != 1 || r26.Months[11].Workouts != 1 {
		t.Errorf("2026 hour/weekday/month wrong: %v %v %v", r26.Hours, r26.Weekdays, r26.Months[11])
	}
	if r27.Hours[1] != 1 || r27.Weekdays[4] != 1 || r27.Months[0].Workouts != 1 || r27.Weeks[0] != 1 {
		t.Errorf("2027 hour/weekday/month/week wrong: %v %v %v %v", r27.Hours, r27.Weekdays, r27.Months[0], r27.Weeks[0])
	}
}

func TestYearReview_warmupsExcluded(t *testing.T) {
	s, conn, uid := yrSetup(t)
	ex := yrExercise(t, conn, "Bench", "chest")
	w := yrWorkout(t, conn, uid, "2026-03-02 12:00:00", 0, 100)
	yrBlock(t, conn, w, ex,
		yrSet{weight: 100, reps: 5, warmup: true},
		yrSet{weight: 135, reps: 5},
		yrSet{weight: 135, reps: 0},
		yrSet{weight: 0, reps: 10},
	)
	r := yrGet(t, s, uid, 2026)
	if r.Sets != 2 || r.Reps != 15 || r.VolumeLbs != 675 {
		t.Errorf("sets/reps/volume = %d/%d/%v, want 2/15/675", r.Sets, r.Reps, r.VolumeLbs)
	}
	if r.Months[2].VolumeLbs != 675 {
		t.Errorf("march volume = %v", r.Months[2].VolumeLbs)
	}
	if len(r.Muscles) != 1 || r.Muscles[0].Muscle != "chest" || r.Muscles[0].Sets != 2 {
		t.Errorf("muscles = %+v", r.Muscles)
	}
}

func TestYearReview_weeksAndStreak(t *testing.T) {
	cases := []struct {
		year, weeks int
		monday      string
	}{
		{2024, 53, "2024-01-01"}, // leap year starting on a Monday
		{2023, 53, "2022-12-26"}, // starts on a Sunday
		{2026, 53, "2025-12-29"}, // starts on a Thursday
		{2021, 53, "2020-12-28"}, // starts on a Friday
		{2025, 53, "2024-12-30"}, // starts on a Wednesday
		{2022, 53, "2021-12-27"}, // starts on a Saturday
	}
	for _, c := range cases {
		mon, n := yearWeeks(c.year)
		if mon.Format("2006-01-02") != c.monday || n != c.weeks {
			t.Errorf("yearWeeks(%d) = %s, %d; want %s, %d", c.year, mon.Format("2006-01-02"), n, c.monday, c.weeks)
		}
	}
	if _, n := yearWeeks(2012); n != 54 { // leap year starting on a Sunday: Dec 31 is a Monday, one week past 53
		t.Errorf("yearWeeks(2012) weeks = %d, want 54", n)
	}

	s, conn, uid := yrSetup(t)
	// 2024: Monday Jan 1 is week 0; Dec 30 (Mon) is week 52; Dec 31 (Tue) the same week.
	for _, d := range []string{"2024-01-01", "2024-01-08", "2024-01-15", "2024-01-29", "2024-12-31"} {
		yrWorkout(t, conn, uid, d+" 12:00:00", 0, 60)
	}
	yrWorkout(t, conn, uid, "2024-01-02 12:00:00", 0, 60)
	r := yrGet(t, s, uid, 2024)
	if len(r.Weeks) != 53 {
		t.Fatalf("weeks len = %d", len(r.Weeks))
	}
	if r.Weeks[0] != 2 || r.Weeks[1] != 1 || r.Weeks[2] != 1 || r.Weeks[3] != 0 || r.Weeks[4] != 1 || r.Weeks[52] != 1 {
		t.Errorf("weeks = %v", r.Weeks)
	}
	if r.BestWeekStreak != 3 || r.ActiveWeeks != 5 {
		t.Errorf("streak/active = %d/%d, want 3/5", r.BestWeekStreak, r.ActiveWeeks)
	}
	if r.Eligible || r.MinWorkouts != 10 {
		t.Errorf("eligible=%v min=%d", r.Eligible, r.MinWorkouts)
	}

	// Sunday start: Jan 1 2023 is the last day of week 0.
	yrWorkout(t, conn, uid, "2023-01-01 12:00:00", 0, 60)
	yrWorkout(t, conn, uid, "2023-01-02 12:00:00", 0, 60)
	r = yrGet(t, s, uid, 2023)
	if r.Weeks[0] != 1 || r.Weeks[1] != 1 || r.Weekdays[6] != 1 || r.Weekdays[0] != 1 {
		t.Errorf("2023 weeks=%v weekdays=%v", r.Weeks[:3], r.Weekdays)
	}
}

func TestYearReview_recordsEvents(t *testing.T) {
	s, conn, uid := yrSetup(t)
	squat := yrExercise(t, conn, "Squat", "quadriceps")
	bench := yrExercise(t, conn, "Bench", "chest")
	row := yrExercise(t, conn, "Row", "lats")
	fresh := yrExercise(t, conn, "Fresh", "biceps")

	// Before the year: squat 225, bench 100, row 100.
	prior := yrWorkout(t, conn, uid, "2025-06-01 12:00:00", 0, 60)
	yrBlock(t, conn, prior, squat, yrSet{weight: 225, reps: 3})
	yrBlock(t, conn, prior, bench, yrSet{weight: 100, reps: 3})
	yrBlock(t, conn, prior, row, yrSet{weight: 100, reps: 3})

	w1 := yrWorkout(t, conn, uid, "2026-01-05 12:00:00", 0, 60)
	yrBlock(t, conn, w1, squat, yrSet{weight: 245, reps: 3}) // PR
	yrBlock(t, conn, w1, bench, yrSet{weight: 100, reps: 5}) // ties, not a PR
	yrBlock(t, conn, w1, fresh, yrSet{weight: 30, reps: 8})  // baseline
	w2 := yrWorkout(t, conn, uid, "2026-02-05 12:00:00", 0, 60)
	yrBlock(t, conn, w2, squat, yrSet{weight: 275, reps: 1})             // PR
	yrBlock(t, conn, w2, bench, yrSet{weight: 110, reps: 1})             // PR
	yrBlock(t, conn, w2, fresh, yrSet{weight: 35, reps: 8})              // PR vs in-year baseline
	yrBlock(t, conn, w2, row, yrSet{weight: 500, reps: 1, warmup: true}) // warm-up ignored
	w3 := yrWorkout(t, conn, uid, "2026-03-05 12:00:00", 0, 60)
	yrBlock(t, conn, w3, squat, yrSet{weight: 265, reps: 3}) // below running best
	yrBlock(t, conn, w3, row, yrSet{weight: 140, reps: 3})   // PR

	r := yrGet(t, s, uid, 2026)
	if r.Records.Count != 5 {
		t.Errorf("count = %d, want 5 (squat x2, bench, fresh, row)", r.Records.Count)
	}
	if len(r.Records.Top) != 3 {
		t.Fatalf("top = %+v", r.Records.Top)
	}
	want := []struct {
		name         string
		before, best float64
	}{{"Squat", 225, 275}, {"Row", 100, 140}, {"Bench", 100, 110}}
	for i, w := range want {
		g := r.Records.Top[i]
		if g.Name != w.name || g.BeforeLbs != w.before || g.BestLbs != w.best || g.GainLbs != w.best-w.before {
			t.Errorf("top[%d] = %+v, want %+v", i, g, w)
		}
	}
	for _, g := range r.Records.Top {
		if g.ExerciseID == fresh {
			t.Errorf("exercise without pre-year history listed in top")
		}
	}
}

func TestYearReview_topExercisesCountsWorkoutsOnce(t *testing.T) {
	s, conn, uid := yrSetup(t)
	bench := yrExercise(t, conn, "Bench", "chest")
	w := yrWorkout(t, conn, uid, "2026-04-01 12:00:00", 0, 60)
	yrBlock(t, conn, w, bench, yrSet{weight: 100, reps: 5})
	yrBlock(t, conn, w, bench, yrSet{weight: 100, reps: 5})
	r := yrGet(t, s, uid, 2026)
	if len(r.TopExercises) != 1 || r.TopExercises[0].Workouts != 1 || r.TopExercises[0].Sets != 2 {
		t.Errorf("top = %+v, want 1 workout, 2 sets", r.TopExercises)
	}
}

func TestYearReview_topFiveAndLocalizedNames(t *testing.T) {
	s, conn, uid := yrSetup(t)
	var ids []int64
	for i := 0; i < 7; i++ {
		ids = append(ids, yrExercise(t, conn, string(rune('A'+i)), "chest"))
	}
	if _, err := conn.Exec(`INSERT INTO exercise_translations (exercise_id, locale, name) VALUES (?, 'es', 'Sentadilla')`, ids[0]); err != nil {
		t.Fatal(err)
	}
	for d := 0; d < 7; d++ {
		w := yrWorkout(t, conn, uid, "2026-05-0"+string(rune('1'+d))+" 12:00:00", 0, 60)
		for i := 0; i <= 6-d; i++ { // exercise i appears in 7-i workouts
			yrBlock(t, conn, w, ids[i], yrSet{weight: 10, reps: 1})
		}
	}
	es, err := s.YearReview(uid, 2026, "es")
	if err != nil {
		t.Fatal(err)
	}
	if len(es.TopExercises) != 5 || es.TopExercises[0].Name != "Sentadilla" || es.TopExercises[0].Workouts != 7 {
		t.Errorf("es top = %+v", es.TopExercises)
	}
	if en := yrGet(t, s, uid, 2026); en.TopExercises[0].Name != "A" {
		t.Errorf("en name = %q", en.TopExercises[0].Name)
	}
}

func TestYearReview_empty(t *testing.T) {
	s, _, uid := yrSetup(t)
	r := yrGet(t, s, uid, 2026)
	if r.Eligible || r.Workouts != 0 || r.MinWorkouts != 10 {
		t.Errorf("unexpected: %+v", r)
	}
	if len(r.Weeks) != 53 || len(r.Months) != 12 || len(r.Weekdays) != 7 || len(r.Hours) != 24 {
		t.Errorf("array sizes: %d %d %d %d", len(r.Weeks), len(r.Months), len(r.Weekdays), len(r.Hours))
	}
	b, _ := json.Marshal(r)
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	for _, k := range []string{"top_exercises", "muscles"} {
		if arr, ok := m[k].([]any); !ok || len(arr) != 0 {
			t.Errorf("%s = %v, want []", k, m[k])
		}
	}
	if top, ok := m["records"].(map[string]any)["top"].([]any); !ok || len(top) != 0 {
		t.Errorf("records.top = %v, want []", m["records"])
	}
}

func TestYearReview_onlyOwnUser(t *testing.T) {
	s, conn, uid := yrSetup(t)
	other := newUser(t, conn, "other@example.com")
	ex := yrExercise(t, conn, "Bench", "chest")
	w := yrWorkout(t, conn, other, "2026-04-01 12:00:00", 0, 60)
	yrBlock(t, conn, w, ex, yrSet{weight: 100, reps: 5})
	prior := yrWorkout(t, conn, other, "2025-04-01 12:00:00", 0, 60)
	yrBlock(t, conn, prior, ex, yrSet{weight: 50, reps: 5})

	r := yrGet(t, s, uid, 2026)
	if r.Workouts != 0 || r.Sets != 0 || len(r.TopExercises) != 0 || r.Records.Count != 0 {
		t.Errorf("leaked another user's rows: %+v", r)
	}
	// And the other user's pre-year best must not seed this user's baseline.
	mine := yrWorkout(t, conn, uid, "2026-05-01 12:00:00", 0, 60)
	yrBlock(t, conn, mine, ex, yrSet{weight: 60, reps: 5})
	if r = yrGet(t, s, uid, 2026); r.Records.Count != 0 {
		t.Errorf("records.count = %d, want 0", r.Records.Count)
	}
}

// A first year has nothing lifted before it: the jump is measured from the exercise's first
// workout, or the page says there were new bests and shows none.
func TestYearReview_biggestJumpInAFirstYear(t *testing.T) {
	s, conn, uid := yrSetup(t)
	squat := yrExercise(t, conn, "Squat", "quadriceps")
	first := yrWorkout(t, conn, uid, "2026-02-02 10:00:00", 0, 600)
	yrBlock(t, conn, first, squat, yrSet{weight: 200, reps: 3}, yrSet{weight: 100, reps: 10})
	later := yrWorkout(t, conn, uid, "2026-12-09 23:30:00", 60, 600)
	yrBlock(t, conn, later, squat, yrSet{weight: 245, reps: 2}, yrSet{weight: 245, reps: 3}, yrSet{weight: 200, reps: 8})

	r := yrGet(t, s, uid, 2026)
	if r.Records.Count != 1 || len(r.Records.Top) != 1 {
		t.Fatalf("records = %+v", r.Records)
	}
	got := r.Records.Top[0]
	want := YearRecord{ExerciseID: squat, Name: "Squat", BeforeLbs: 200, BeforeReps: 3, BestLbs: 245, BestReps: 3, BestDay: "2026-12-10", GainLbs: 45}
	if got != want {
		t.Errorf("top = %+v, want %+v", got, want)
	}
}
