package stores

import (
	"database/sql"
	"slices"
	"testing"
	"time"
)

type hset struct {
	w      float64
	r      int
	warmup bool
}

type hfix struct {
	t    *testing.T
	conn *sql.DB
	s    *WorkoutStore
	uid  int64
	ex   int64
}

func newHistFix(t *testing.T, equipment string) *hfix {
	t.Helper()
	conn := testDB(t)
	uid := newUser(t, conn, "h@example.com")
	res, err := conn.Exec(`INSERT INTO exercises (name, muscle_group, category, equipment) VALUES ('Lift', 'chest', 'strength', ?)`, equipment)
	if err != nil {
		t.Fatal(err)
	}
	ex, _ := res.LastInsertId()
	return &hfix{t, conn, NewWorkoutStore(conn), uid, ex}
}

// workout logs one block per sets slice (several slices = several blocks of the exercise in one workout).
func (f *hfix) workout(at time.Time, off int, blocks ...[]hset) int64 {
	f.t.Helper()
	res, err := f.conn.Exec(`INSERT INTO workouts (user_id, name, started_at, tz_offset_minutes) VALUES (?, 'W', ?, ?)`, f.uid, at.UTC(), off)
	if err != nil {
		f.t.Fatal(err)
	}
	wid, _ := res.LastInsertId()
	for bi, sets := range blocks {
		r, err := f.conn.Exec(`INSERT INTO workout_exercises (workout_id, exercise_id, order_index) VALUES (?, ?, ?)`, wid, f.ex, bi)
		if err != nil {
			f.t.Fatal(err)
		}
		weID, _ := r.LastInsertId()
		for i, s := range sets {
			if _, err := f.conn.Exec(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight, is_warmup) VALUES (?, ?, ?, ?, ?)`,
				weID, i+1, s.r, s.w, s.warmup); err != nil {
				f.t.Fatal(err)
			}
		}
	}
	return wid
}

var noCut = RangeCutoffs{D30: "2000-01-01", D90: "2000-01-01", D365: "2000-01-01"}

func day(y int, m time.Month, d, h int) time.Time { return time.Date(y, m, d, h, 0, 0, 0, time.UTC) }

func (f *hfix) summary() ExerciseSummary {
	f.t.Helper()
	s, err := f.s.ExerciseSummary(f.uid, f.ex, noCut)
	if err != nil {
		f.t.Fatal(err)
	}
	return s
}

func TestExerciseSummary_repRecordsAreAtLeastNAndMonotonic(t *testing.T) {
	f := newHistFix(t, "barbell")
	w1 := f.workout(day(2026, 1, 1, 12), 0, []hset{{100, 5, false}, {80, 12, false}})
	w2 := f.workout(day(2026, 1, 8, 12), 0, []hset{{125, 6, false}, {0, 20, false}, {200, 0, false}})
	s := f.summary()
	if len(s.Records) != 6 {
		t.Fatalf("records = %d", len(s.Records))
	}
	want := map[int]struct {
		w  float64
		id int64
	}{1: {125, w2}, 3: {125, w2}, 5: {125, w2}, 8: {80, w1}, 10: {80, w1}, 12: {80, w1}}
	var prev float64 = 1e9
	for _, r := range s.Records {
		if r.Weight == nil || *r.Weight != want[r.Reps].w || *r.WorkoutID != want[r.Reps].id {
			t.Errorf("record %d = %+v", r.Reps, r)
		}
		if *r.Weight > prev {
			t.Errorf("not monotonic at %d", r.Reps)
		}
		prev = *r.Weight
	}
	if !s.Records[0].IsNew || s.Records[5].IsNew {
		t.Errorf("is_new wrong: %+v", s.Records)
	}
}

func TestExerciseSummary_recordsIgnoreZeroWeight(t *testing.T) {
	f := newHistFix(t, "barbell")
	f.workout(day(2026, 1, 1, 12), 0, []hset{{0, 30, false}, {50, 3, false}})
	r := f.summary().Records
	if r[0].Weight == nil || *r[0].Weight != 50 || r[3].Weight != nil {
		t.Errorf("records = %+v", r)
	}
}

func TestExerciseSummary_epleyCapAndBestSetFallback(t *testing.T) {
	f := newHistFix(t, "barbell")
	f.workout(day(2026, 1, 1, 12), 0, []hset{{100, 10, false}, {50, 13, false}, {200, 20, false}})
	s := f.summary()
	if s.Est1RM == nil || *s.Est1RM != 133.33 {
		t.Fatalf("est = %v", s.Est1RM)
	}
	if s.BestSet.Weight != 100 || s.BestSet.Reps != 10 {
		t.Errorf("best set = %+v", s.BestSet)
	}

	g := newHistFix(t, "barbell")
	g.workout(day(2026, 1, 1, 12), 0, []hset{{40, 15, false}, {60, 13, false}})
	s = g.summary()
	if s.Est1RM != nil {
		t.Errorf("est should be null, got %v", *s.Est1RM)
	}
	if s.BestSet == nil || s.BestSet.Weight != 60 || s.BestSet.Reps != 13 {
		t.Errorf("fallback best set = %+v", s.BestSet)
	}
}

func TestExerciseSummary_bestSetTieGoesToHeavier(t *testing.T) {
	f := newHistFix(t, "barbell")
	f.workout(day(2026, 1, 1, 12), 0, []hset{{100, 1, false}, {90, 3, false}})
	if s := f.summary(); s.BestSet.Weight != 100 {
		t.Errorf("best = %+v", s.BestSet)
	}
}

func TestExerciseSummary_warmupAndZeroRepSetsNeverCount(t *testing.T) {
	f := newHistFix(t, "barbell")
	f.workout(day(2026, 1, 1, 12), 0, []hset{{300, 5, true}, {0, 0, false}})
	s := f.summary()
	if s.Workouts != 0 || s.Last != nil || s.BestSet != nil {
		t.Errorf("summary = %+v", s)
	}
	f.workout(day(2026, 1, 2, 12), 0, []hset{{100, 5, false}, {500, 5, true}, {400, 0, false}})
	s = f.summary()
	if s.Workouts != 1 || len(s.Last.Sets) != 1 || s.Records[0].IsNew {
		t.Errorf("summary = %+v", s)
	}
}

func TestExerciseSummary_twoBlocksOneWorkout(t *testing.T) {
	f := newHistFix(t, "barbell")
	f.workout(day(2026, 1, 1, 12), 0, []hset{{100, 5, false}, {100, 4, false}}, []hset{{90, 8, false}})
	s := f.summary()
	if s.Workouts != 1 || len(s.Recent) != 1 {
		t.Fatalf("workouts = %d recent = %d", s.Workouts, len(s.Recent))
	}
	got := s.Last.Sets
	if len(got) != 3 || got[0].Weight != 100 || got[1].Reps != 4 || got[2].Weight != 90 {
		t.Errorf("sets order = %+v", got)
	}
}

func TestExerciseSummary_bodyweightByEquipment(t *testing.T) {
	for _, eq := range []string{"body-only", "None", "BODY ONLY", "bodyweight"} {
		f := newHistFix(t, eq)
		f.workout(day(2026, 1, 1, 12), 0, []hset{{20, 5, false}})
		if !f.summary().Bodyweight {
			t.Errorf("%q should be bodyweight", eq)
		}
	}
	f := newHistFix(t, "")
	f.workout(day(2026, 1, 1, 12), 0, []hset{{20, 5, false}})
	if f.summary().Bodyweight {
		t.Error("empty equipment with weight is weighted")
	}
}

func TestExerciseSummary_bodyweightByData(t *testing.T) {
	f := newHistFix(t, "barbell")
	f.workout(day(2026, 1, 1, 12), 0, []hset{{0, 10, false}, {0, 8, false}})
	s := f.summary()
	if !s.Bodyweight || len(s.Records) != 0 || s.Est1RM != nil {
		t.Fatalf("summary = %+v", s)
	}
	if s.BodyweightRecords.BestReps.Value != 10 || s.BodyweightRecords.BestTotalReps.Value != 18 || s.BodyweightRecords.MaxAdded != nil {
		t.Errorf("records = %+v", s.BodyweightRecords)
	}
	if s.BestSet.Reps != 10 {
		t.Errorf("best set = %+v", s.BestSet)
	}
}

func TestExerciseSummary_bodyweightRecordsAndIsNew(t *testing.T) {
	f := newHistFix(t, "body-only")
	w1 := f.workout(day(2026, 1, 1, 12), 0, []hset{{0, 12, false}, {0, 10, false}})
	w2 := f.workout(day(2026, 1, 8, 12), 0, []hset{{25, 8, false}, {0, 9, false}})
	w3 := f.workout(day(2026, 1, 15, 12), 0, []hset{{0, 5, false}})
	s := f.summary()
	b := s.BodyweightRecords
	if b.BestReps.WorkoutID != w1 || b.BestTotalReps.WorkoutID != w1 || b.MaxAdded.WorkoutID != w2 || b.MaxAdded.Value != 25 {
		t.Errorf("records = %+v %+v %+v", b.BestReps, b.BestTotalReps, b.MaxAdded)
	}
	if b.BestReps.IsNew {
		t.Error("w1 is not the latest")
	}
	if want := []int64{w1, w2}; !slices.Equal(s.RecordWorkoutIDs, want) {
		t.Errorf("ids = %v want %v", s.RecordWorkoutIDs, want)
	}
	if s.Last.WorkoutID != w3 {
		t.Errorf("last = %d", s.Last.WorkoutID)
	}
}

func TestExerciseSummary_isNewFalseWithOneWorkout(t *testing.T) {
	f := newHistFix(t, "barbell")
	w := f.workout(day(2026, 1, 1, 12), 0, []hset{{100, 5, false}})
	s := f.summary()
	for _, r := range s.Records {
		if r.IsNew {
			t.Errorf("is_new with one workout: %+v", r)
		}
	}
	if !slices.Equal(s.RecordWorkoutIDs, []int64{w}) {
		t.Errorf("ids = %v", s.RecordWorkoutIDs)
	}
}

func TestExerciseSummary_recordWorkoutIDsAndRecent(t *testing.T) {
	f := newHistFix(t, "barbell")
	w1 := f.workout(day(2026, 1, 1, 12), 0, []hset{{100, 5, false}})
	f.workout(day(2026, 1, 8, 12), 0, []hset{{90, 5, false}})
	f.workout(day(2026, 1, 15, 12), 0, []hset{{80, 5, false}})
	w4 := f.workout(day(2026, 1, 22, 12), 0, []hset{{110, 3, false}})
	s := f.summary()
	if want := []int64{w1, w4}; !slices.Equal(s.RecordWorkoutIDs, want) {
		t.Errorf("ids = %v want %v", s.RecordWorkoutIDs, want)
	}
	if len(s.Recent) != 3 || s.Recent[0].WorkoutID != w4 || !s.Recent[0].IsRecord || s.Recent[1].IsRecord {
		t.Errorf("recent = %+v", s.Recent)
	}
	if !s.Records[1].IsNew || s.Records[2].IsNew {
		t.Errorf("is_new = %+v", s.Records)
	}
}

func TestExerciseSummary_emptyAndUnknown(t *testing.T) {
	f := newHistFix(t, "barbell")
	for _, id := range []int64{f.ex, 99999} {
		s, err := f.s.ExerciseSummary(f.uid, id, noCut)
		if err != nil {
			t.Fatal(err)
		}
		if s.Workouts != 0 || s.Last != nil || len(s.Records) != 6 || s.Records[0].Weight != nil ||
			s.Recent == nil || s.RecordWorkoutIDs == nil || len(s.RangeCounts) != 4 {
			t.Errorf("empty summary = %+v", s)
		}
	}
}

func TestExerciseSummary_rangeCountsUseWorkoutOffset(t *testing.T) {
	f := newHistFix(t, "barbell")
	// 2026-03-10 02:00 UTC at -300 minutes is still March 9 locally.
	f.workout(day(2026, 3, 10, 2), -300, []hset{{100, 5, false}})
	f.workout(day(2026, 1, 1, 12), 0, []hset{{100, 5, false}})
	s, err := f.s.ExerciseSummary(f.uid, f.ex, RangeCutoffs{D30: "2026-03-10", D90: "2026-03-09", D365: "2025-01-01"})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]int{"30": 0, "90": 1, "365": 2, "all": 2}
	for k, v := range want {
		if s.RangeCounts[k] != v {
			t.Errorf("range %s = %d want %d", k, s.RangeCounts[k], v)
		}
	}
}

func TestExerciseProgress_pointsAndWindowBoundary(t *testing.T) {
	f := newHistFix(t, "barbell")
	f.workout(day(2026, 3, 10, 2), -300, []hset{{100, 10, false}, {110, 8, false}}) // local Mar 9
	f.workout(day(2026, 3, 11, 12), 0, []hset{{120, 5, false}})
	all, err := f.s.ExerciseProgress(f.uid, f.ex, "")
	if err != nil {
		t.Fatal(err)
	}
	if all.Bucket != "workout" || len(all.Points) != 2 || all.Points[0].Count != 1 || all.LastStartedAt == nil {
		t.Fatalf("progress = %+v", all)
	}
	p := all.Points[0]
	if *p.Est1RM != 139.33 || p.MaxWeight != 110 || p.Volume != 1880 || p.BestReps != 10 || p.TotalReps != 18 || p.MaxAdded != 0 {
		t.Errorf("point = %+v", p)
	}
	in, _ := f.s.ExerciseProgress(f.uid, f.ex, "2026-03-09")
	out, _ := f.s.ExerciseProgress(f.uid, f.ex, "2026-03-10")
	if len(in.Points) != 2 || len(out.Points) != 1 {
		t.Errorf("window in=%d out=%d", len(in.Points), len(out.Points))
	}
	if out.LastStartedAt == nil {
		t.Error("last_started_at must survive an empty/narrow window")
	}
	none, _ := f.s.ExerciseProgress(f.uid, f.ex, "2030-01-01")
	if len(none.Points) != 0 || none.LastStartedAt == nil {
		t.Errorf("none = %+v", none)
	}
}

func (f *hfix) many(n int, start time.Time, stepDays int) {
	f.t.Helper()
	tx, err := f.conn.Begin()
	if err != nil {
		f.t.Fatal(err)
	}
	for i := 0; i < n; i++ {
		at := start.AddDate(0, 0, i*stepDays)
		res, _ := tx.Exec(`INSERT INTO workouts (user_id, name, started_at, tz_offset_minutes) VALUES (?, 'W', ?, 0)`, f.uid, at)
		wid, _ := res.LastInsertId()
		r, _ := tx.Exec(`INSERT INTO workout_exercises (workout_id, exercise_id) VALUES (?, ?)`, wid, f.ex)
		weID, _ := r.LastInsertId()
		if _, err := tx.Exec(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight) VALUES (?, 1, 5, ?)`, weID, 100+i%7); err != nil {
			f.t.Fatal(err)
		}
	}
	if err := tx.Commit(); err != nil {
		f.t.Fatal(err)
	}
}

func TestExerciseProgress_noBucketAt150(t *testing.T) {
	f := newHistFix(t, "barbell")
	f.many(150, day(2024, 1, 1, 12), 1)
	p, _ := f.s.ExerciseProgress(f.uid, f.ex, "")
	if p.Bucket != "workout" || len(p.Points) != 150 {
		t.Errorf("bucket %s points %d", p.Bucket, len(p.Points))
	}
}

func TestExerciseProgress_weeklyBucketsAbove150(t *testing.T) {
	f := newHistFix(t, "barbell")
	f.many(160, day(2024, 1, 1, 12), 1) // 2024-01-01 is a Monday
	p, err := f.s.ExerciseProgress(f.uid, f.ex, "")
	if err != nil {
		t.Fatal(err)
	}
	if p.Bucket != "week" || len(p.Points) != 23 { // 160 days = 22 full weeks + 6 days
		t.Fatalf("bucket %s points %d", p.Bucket, len(p.Points))
	}
	first, last := p.Points[0], p.Points[len(p.Points)-1]
	if first.Count != 7 || last.Count != 6 || first.BucketDay != "2024-01-01" {
		t.Errorf("first %+v last count %d", first, last.Count)
	}
	if first.MaxWeight != 106 || first.TotalReps != 5 || first.Sets[0].Weight != 106 {
		t.Errorf("first bucket = %+v", first)
	}
	if !first.IsRecord {
		t.Error("bucket holding the record workout should be is_record")
	}
	total := 0
	for _, pt := range p.Points {
		total += pt.Count
	}
	if total != 160 {
		t.Errorf("counts sum to %d", total)
	}
}

func TestExerciseProgress_weekUsesLocalDayAndMondayStart(t *testing.T) {
	f := newHistFix(t, "barbell")
	// Sunday 2024-01-07 23:30 UTC at +120 is Monday Jan 8 locally: it starts a new week.
	f.workout(day(2024, 1, 7, 23).Add(30*time.Minute), 120, []hset{{100, 5, false}})
	f.many(150, day(2024, 3, 1, 12), 1)
	p, _ := f.s.ExerciseProgress(f.uid, f.ex, "")
	if p.Bucket != "week" || p.Points[0].BucketDay != "2024-01-08" || p.Points[0].Count != 1 {
		t.Errorf("first = %+v", p.Points[0])
	}
}

func TestExerciseProgress_monthWhenWeeksStillAbove150(t *testing.T) {
	f := newHistFix(t, "barbell")
	// One workout every 8 days for 160 workouts spans ~3.5 years = ~175 weeks.
	f.many(160, day(2020, 1, 1, 12), 8)
	p, _ := f.s.ExerciseProgress(f.uid, f.ex, "")
	if p.Bucket != "month" || len(p.Points) > 150 {
		t.Fatalf("bucket %s points %d", p.Bucket, len(p.Points))
	}
	if p.Points[0].BucketDay != "2020-01-01" || p.Points[1].BucketDay != "2020-02-01" {
		t.Errorf("days = %s %s", p.Points[0].BucketDay, p.Points[1].BucketDay)
	}
}

func TestExerciseProgress_bodyweightRepresentativeIsBestReps(t *testing.T) {
	f := newHistFix(t, "body-only")
	f.workout(day(2026, 1, 1, 12), 0, []hset{{0, 8, false}, {0, 7, false}})
	p, _ := f.s.ExerciseProgress(f.uid, f.ex, "")
	pt := p.Points[0]
	if pt.Est1RM != nil || pt.BestReps != 8 || pt.TotalReps != 15 || pt.MaxWeight != 0 {
		t.Errorf("point = %+v", pt)
	}
}

func TestExerciseWorkouts_pagingNewestFirst(t *testing.T) {
	f := newHistFix(t, "barbell")
	var ids []int64
	for i := 0; i < 5; i++ {
		ids = append(ids, f.workout(day(2026, 1, 1+i, 12), 0, []hset{{100, 5, false}}))
	}
	f.workout(day(2026, 2, 1, 12), 0, []hset{{50, 5, true}})
	got, err := f.s.ExerciseWorkouts(f.uid, f.ex, 1, 2)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].WorkoutID != ids[3] || got[1].WorkoutID != ids[2] {
		t.Errorf("page = %+v", got)
	}
	end, _ := f.s.ExerciseWorkouts(f.uid, f.ex, 10, 5)
	if end == nil || len(end) != 0 {
		t.Errorf("past the end = %#v", end)
	}
}
