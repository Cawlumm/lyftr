package stores

import (
	"fmt"
	"sort"
	"strings"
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
	ExerciseID int64   `json:"exercise_id"`
	Name       string  `json:"name"`
	BeforeLbs  float64 `json:"before_lbs"`
	BestLbs    float64 `json:"best_lbs"`
	GainLbs    float64 `json:"gain_lbs"`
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
	maxWeight  float64
}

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
		        MAX(CASE WHEN st.weight > 0 THEN st.weight ELSE 0 END)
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
		if err := rows.Scan(&b.workoutID, &b.exerciseID, &b.muscle, &b.sets, &b.reps, &b.volume, &b.maxWeight); err != nil {
			rows.Close()
			return r, fmt.Errorf("scan year review block: %w", err)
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

	names := map[int64]string{}
	var ids []int64
	for _, e := range r.TopExercises {
		ids = append(ids, e.ExerciseID)
	}
	for _, rec := range r.Records.Top {
		ids = append(ids, rec.ExerciseID)
	}
	if len(ids) > 0 {
		join, args := translationJoin(locale)
		marks := strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
		for _, id := range ids {
			args = append(args, id)
		}
		rows, err = s.db.Query(`SELECT e.id, `+localizedName+` FROM exercises e`+join+` WHERE e.id IN (`+marks+`)`, args...)
		if err != nil {
			return r, fmt.Errorf("year review names: %w", err)
		}
		for rows.Next() {
			var id int64
			var name string
			if err := rows.Scan(&id, &name); err != nil {
				rows.Close()
				return r, err
			}
			names[id] = name
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return r, err
		}
		rows.Close()
	}
	for i := range r.TopExercises {
		r.TopExercises[i].Name = names[r.TopExercises[i].ExerciseID]
	}
	for i := range r.Records.Top {
		r.Records.Top[i].Name = names[r.Records.Top[i].ExerciseID]
	}
	return r, nil
}

// yearRecords counts weight PRs: a workout whose heaviest working set beats the running
// best, which starts at the heaviest weight lifted before the year. An exercise with no
// weighted history before the year has no number to beat, so its first workout only sets
// the baseline.
func (s *WorkoutStore) yearRecords(uid int64, from string, blocks []yearBlock, r *YearReview) error {
	rows, err := s.db.Query(
		`SELECT we.exercise_id, MAX(st.weight)
		 FROM workouts w
		 JOIN workout_exercises we ON we.workout_id = w.id
		 JOIN sets st ON st.workout_exercise_id = we.id
		 WHERE w.user_id = ? AND `+localTimestamp+` < ?
		   AND st.is_warmup = 0 AND st.reps >= 1 AND st.weight > 0
		 GROUP BY we.exercise_id`, uid, from)
	if err != nil {
		return fmt.Errorf("year review prior best: %w", err)
	}
	before := map[int64]float64{}
	for rows.Next() {
		var id int64
		var w float64
		if err := rows.Scan(&id, &w); err != nil {
			rows.Close()
			return err
		}
		before[id] = w
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	running := map[int64]float64{}
	for id, w := range before {
		running[id] = w
	}
	for _, b := range blocks {
		if b.maxWeight <= 0 {
			continue
		}
		cur, seen := running[b.exerciseID]
		switch {
		case !seen:
			running[b.exerciseID] = b.maxWeight
		case b.maxWeight > cur:
			r.Records.Count++
			running[b.exerciseID] = b.maxWeight
		}
	}

	var top []YearRecord
	for id, prior := range before {
		if best := running[id]; best > prior {
			top = append(top, YearRecord{ExerciseID: id, BeforeLbs: prior, BestLbs: best, GainLbs: best - prior})
		}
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
