package stores

import (
	"fmt"
	"sort"
	"time"
)

// MinYearReviewWorkouts is how many workouts a year needs before the recap is worth showing.
const MinYearReviewWorkouts = 10

type YearMonth struct {
	Workouts  int     `json:"workouts"`
	VolumeLbs float64 `json:"volume_lbs"`
}

type YearTopExercise struct {
	ExerciseID int64  `json:"exercise_id"`
	Name       string `json:"name"`
	Workouts   int    `json:"workouts"`
	Sets       int    `json:"sets"`
}

type YearMuscle struct {
	Muscle string `json:"muscle"`
	Sets   int    `json:"sets"`
}

type YearRecord struct {
	ExerciseID int64  `json:"exercise_id"`
	Name       string `json:"name"`
	Equipment  string `json:"equipment"`
	// CatalogName and IsCustom are models.Exercise's.
	CatalogName string  `json:"catalog_name,omitempty"`
	IsCustom    bool    `json:"is_custom,omitempty"`
	BeforeLbs   float64 `json:"before_lbs"`
	BeforeReps  int     `json:"before_reps"`
	BestLbs     float64 `json:"best_lbs"`
	BestReps    int     `json:"best_reps"`
	BestDay     string  `json:"best_day"`
	GainLbs     float64 `json:"gain_lbs"`
}

type YearRecords struct {
	Count int          `json:"count"`
	Top   []YearRecord `json:"top"`
}

type YearReview struct {
	Year            int               `json:"year"`
	MinWorkouts     int               `json:"min_workouts"`
	Eligible        bool              `json:"eligible"`
	Workouts        int               `json:"workouts"`
	DurationSeconds int64             `json:"duration_seconds"`
	VolumeLbs       float64           `json:"volume_lbs"`
	Sets            int               `json:"sets"`
	Reps            int               `json:"reps"`
	BestWeekStreak  int               `json:"best_week_streak"`
	ActiveWeeks     int               `json:"active_weeks"`
	Weeks           []int             `json:"weeks"`
	Months          []YearMonth       `json:"months"`
	Weekdays        []int             `json:"weekdays"`
	Hours           []int             `json:"hours"`
	TopExercises    []YearTopExercise `json:"top_exercises"`
	Muscles         []YearMuscle      `json:"muscles"`
	Records         YearRecords       `json:"records"`
}

// localTimestamp is the workout's own wall-clock time: the stored instant shifted by the
// offset recorded with it (see CountOnLocalDay for why substr and why NULL means UTC).
// Day, hour and weekday are all read off this one value so they cannot disagree.
const localTimestamp = `datetime(substr(w.started_at, 1, 19), CAST(COALESCE(w.tz_offset_minutes, 0) AS TEXT) || ' minutes')`

// yearWeeks returns the Monday on or before Jan 1 and the number of Monday-based weeks
// through the one holding Dec 31.
func yearWeeks(year int) (time.Time, int) {
	jan1 := time.Date(year, time.January, 1, 0, 0, 0, 0, time.UTC)
	monday := jan1.AddDate(0, 0, -((int(jan1.Weekday()) + 6) % 7))
	dec31 := time.Date(year, time.December, 31, 0, 0, 0, 0, time.UTC)
	return monday, dayDiff(monday, dec31)/7 + 1
}

// dayDiff is whole calendar days from a to b; both are UTC midnights, so no DST skew.
func dayDiff(a, b time.Time) int { return int(b.Sub(a).Hours() / 24) }

func longestRun(weeks []int) int {
	best, run := 0, 0
	for _, n := range weeks {
		if n > 0 {
			run++
			if run > best {
				best = run
			}
		} else {
			run = 0
		}
	}
	return best
}

type yearBlock struct {
	workoutID  int64
	exerciseID int64
	muscle     string
	sets, reps int
	volume     float64
	// The heaviest set of the block, with the most reps at that weight; zero with no weight.
	top liftSet
	day string
}

type liftSet struct {
	weight float64
	reps   int
}

// SQLite takes a query's bare columns from the row its one MAX() came from, so with this ordering
// by weight and then reps, st.weight and st.reps beside it are that set's.
const heaviestSet = `MAX(CASE WHEN st.weight > 0 THEN st.weight * 100000 + st.reps ELSE 0 END)`

// YearReview rolls up one calendar year of the caller's workouts, the year being each
// workout's own local year. Only working sets (not warm-up, at least one rep) count.
func (s *WorkoutStore) YearReview(uid int64, year int, locale string) (YearReview, error) {
	monday, nWeeks := yearWeeks(year)
	r := YearReview{
		Year: year, MinWorkouts: MinYearReviewWorkouts,
		Weeks: make([]int, nWeeks), Months: make([]YearMonth, 12),
		Weekdays: make([]int, 7), Hours: make([]int, 24),
		TopExercises: []YearTopExercise{}, Muscles: []YearMuscle{},
		Records: YearRecords{Top: []YearRecord{}},
	}
	from := fmt.Sprintf("%04d-01-01", year)
	to := fmt.Sprintf("%04d-01-01", year+1)

	rows, err := s.db.Query(
		`SELECT w.id, `+localTimestamp+`, w.duration FROM workouts w
		 WHERE w.user_id = ? AND `+localTimestamp+` >= ? AND `+localTimestamp+` < ?`,
		uid, from, to)
	if err != nil {
		return r, fmt.Errorf("year review workouts: %w", err)
	}
	month := map[int64]int{}
	for rows.Next() {
		var id int64
		var local string
		var dur int64
		if err := rows.Scan(&id, &local, &dur); err != nil {
			rows.Close()
			return r, fmt.Errorf("scan year review workout: %w", err)
		}
		t, err := time.Parse("2006-01-02 15:04:05", local)
		if err != nil {
			rows.Close()
			return r, fmt.Errorf("parse local time %q: %w", local, err)
		}
		r.Workouts++
		r.DurationSeconds += dur
		r.Weekdays[(int(t.Weekday())+6)%7]++
		r.Hours[t.Hour()]++
		day := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
		r.Weeks[dayDiff(monday, day)/7]++
		r.Months[int(t.Month())-1].Workouts++
		month[id] = int(t.Month()) - 1
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return r, err
	}
	rows.Close()
	r.Eligible = r.Workouts >= MinYearReviewWorkouts
	r.BestWeekStreak = longestRun(r.Weeks)
	for _, n := range r.Weeks {
		if n > 0 {
			r.ActiveWeeks++
		}
	}

	// One row per exercise per workout, in the order the workouts happened.
	rows, err = s.db.Query(
		`SELECT w.id, e.id, e.muscle_group, COUNT(*), SUM(st.reps), SUM(st.weight * st.reps),
		        `+heaviestSet+`, st.weight, st.reps, substr(`+localTimestamp+`, 1, 10)
		 FROM workouts w
		 JOIN workout_exercises we ON we.workout_id = w.id
		 JOIN exercises e ON e.id = we.exercise_id
		 JOIN sets st ON st.workout_exercise_id = we.id
		 WHERE w.user_id = ? AND `+localTimestamp+` >= ? AND `+localTimestamp+` < ?
		   AND st.is_warmup = 0 AND st.reps >= 1
		 GROUP BY w.id, e.id
		 ORDER BY substr(w.started_at, 1, 19), w.id, e.id`,
		uid, from, to)
	if err != nil {
		return r, fmt.Errorf("year review sets: %w", err)
	}
	var blocks []yearBlock
	for rows.Next() {
		var b yearBlock
		var key, weight float64
		var reps int
		if err := rows.Scan(&b.workoutID, &b.exerciseID, &b.muscle, &b.sets, &b.reps, &b.volume, &key, &weight, &reps, &b.day); err != nil {
			rows.Close()
			return r, fmt.Errorf("scan year review block: %w", err)
		}
		if key > 0 {
			b.top = liftSet{weight, reps}
		}
		blocks = append(blocks, b)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return r, err
	}
	rows.Close()

	type exTotal struct{ workouts, sets int }
	totals := map[int64]*exTotal{}
	muscles := map[string]int{}
	for _, b := range blocks {
		r.Sets += b.sets
		r.Reps += b.reps
		r.VolumeLbs += b.volume
		r.Months[month[b.workoutID]].VolumeLbs += b.volume
		muscles[b.muscle] += b.sets
		t := totals[b.exerciseID]
		if t == nil {
			t = &exTotal{}
			totals[b.exerciseID] = t
		}
		t.workouts++
		t.sets += b.sets
	}

	for m, n := range muscles {
		r.Muscles = append(r.Muscles, YearMuscle{Muscle: m, Sets: n})
	}
	sort.Slice(r.Muscles, func(i, j int) bool {
		if r.Muscles[i].Sets != r.Muscles[j].Sets {
			return r.Muscles[i].Sets > r.Muscles[j].Sets
		}
		return r.Muscles[i].Muscle < r.Muscles[j].Muscle
	})

	for id, t := range totals {
		r.TopExercises = append(r.TopExercises, YearTopExercise{ExerciseID: id, Workouts: t.workouts, Sets: t.sets})
	}
	sort.Slice(r.TopExercises, func(i, j int) bool {
		a, b := r.TopExercises[i], r.TopExercises[j]
		if a.Workouts != b.Workouts {
			return a.Workouts > b.Workouts
		}
		if a.Sets != b.Sets {
			return a.Sets > b.Sets
		}
		return a.ExerciseID < b.ExerciseID
	})
	if len(r.TopExercises) > 5 {
		r.TopExercises = r.TopExercises[:5]
	}

	if err := s.yearRecords(uid, from, blocks, &r); err != nil {
		return r, err
	}

	var ids []int64
	for _, e := range r.TopExercises {
		ids = append(ids, e.ExerciseID)
	}
	for _, rec := range r.Records.Top {
		ids = append(ids, rec.ExerciseID)
	}
	names, err := s.exerciseFacts(ids, locale)
	if err != nil {
		return r, fmt.Errorf("year review names: %w", err)
	}
	for i := range r.TopExercises {
		r.TopExercises[i].Name = names[r.TopExercises[i].ExerciseID].name
	}
	for i := range r.Records.Top {
		facts := names[r.Records.Top[i].ExerciseID]
		r.Records.Top[i].Name, r.Records.Top[i].Equipment = facts.name, facts.equipment
		r.Records.Top[i].CatalogName, r.Records.Top[i].IsCustom = facts.catalogName, facts.custom
	}
	return r, nil
}

// yearRecords counts weight PRs: a workout whose heaviest working set beats the running
// best, which starts at the heaviest weight lifted before the year. An exercise with no
// weighted history before the year has no number to beat, so its first workout only sets
// the baseline; see below for when its jump from there is shown.
func (s *WorkoutStore) yearRecords(uid int64, from string, blocks []yearBlock, r *YearReview) error {
	rows, err := s.db.Query(
		`SELECT we.exercise_id, `+heaviestSet+`, st.weight, st.reps
		 FROM workouts w
		 JOIN workout_exercises we ON we.workout_id = w.id
		 JOIN sets st ON st.workout_exercise_id = we.id
		 WHERE w.user_id = ? AND `+localTimestamp+` < ?
		   AND st.is_warmup = 0 AND st.reps >= 1 AND st.weight > 0
		 GROUP BY we.exercise_id`, uid, from)
	if err != nil {
		return fmt.Errorf("year review prior best: %w", err)
	}
	start := map[int64]liftSet{}
	for rows.Next() {
		var id int64
		var key float64
		var set liftSet
		if err := rows.Scan(&id, &key, &set.weight, &set.reps); err != nil {
			rows.Close()
			return err
		}
		start[id] = set
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	best := map[int64]YearRecord{}
	for _, b := range blocks {
		if b.top.weight <= 0 {
			continue
		}
		cur, seen := best[b.exerciseID]
		if !seen {
			first, had := start[b.exerciseID]
			if !had {
				first = b.top
			}
			cur = YearRecord{ExerciseID: b.exerciseID, BeforeLbs: first.weight, BeforeReps: first.reps, BestLbs: first.weight}
		}
		if b.top.weight > cur.BestLbs {
			r.Records.Count++
			cur.BestLbs, cur.BestReps, cur.BestDay = b.top.weight, b.top.reps, b.day
			cur.GainLbs = cur.BestLbs - cur.BeforeLbs
		}
		best[b.exerciseID] = cur
	}

	// Jumps over what was lifted before the year come first; in a first year there is no such
	// thing, and the jumps within it are what there is.
	var top, within []YearRecord
	for id, rec := range best {
		if rec.GainLbs <= 0 {
			continue
		}
		if _, had := start[id]; had {
			top = append(top, rec)
		} else {
			within = append(within, rec)
		}
	}
	if len(top) == 0 {
		top = within
	}
	sort.Slice(top, func(i, j int) bool {
		if top[i].GainLbs != top[j].GainLbs {
			return top[i].GainLbs > top[j].GainLbs
		}
		return top[i].ExerciseID < top[j].ExerciseID
	})
	if len(top) > 3 {
		top = top[:3]
	}
	if top != nil {
		r.Records.Top = top
	}
	return nil
}
