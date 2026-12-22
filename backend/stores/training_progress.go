package stores

import (
	"database/sql"
	"fmt"
	"slices"
	"strings"
	"time"
)

// Progress over all training: totals per week and "your lifts". A week is the Monday-based week
// of each workout's own recorded day. Sets and muscles are counted as Home counts them
// (muscleBalanceSets in the app): every set but a warm-up, timed ones too, except distance work.
// Volume, lifts and an estimated best single are what exercise_history.go says they are.

const (
	progressWeeks = 52
	progressLifts = 6
)

type TrainingWeek struct {
	Start           string  `json:"start"` // the Monday, YYYY-MM-DD
	Workouts        int     `json:"workouts"`
	Sets            int     `json:"sets"`
	VolumeLbs       float64 `json:"volume_lbs"`
	DurationSeconds int64   `json:"duration_seconds"`
	// Sets by the exercise's muscle group.
	Muscles map[string]int `json:"muscles"`
}

type LiftPoint struct {
	Day    string  `json:"day"`
	Est1RM float64 `json:"est_1rm"`
}

// Lift is one exercise's estimated best single over a range: Start in its first workout, Now in its last.
type Lift struct {
	ExerciseID int64       `json:"exercise_id"`
	Name       string      `json:"name"`
	Workouts   int         `json:"workouts"`
	Start      float64     `json:"start"`
	Now        float64     `json:"now"`
	Points     []LiftPoint `json:"points"`
}

type TrainingProgress struct {
	// Weeks is 52 weeks, oldest first, the last one holding today; empty weeks are zeros.
	Weeks []TrainingWeek `json:"weeks"`
	// The exercises done most in the last 4, 12 and 52 of those weeks. A year's points are one
	// per week (its best); the shorter ranges have one per workout.
	Lifts4  []Lift `json:"lifts_4"`
	Lifts12 []Lift `json:"lifts_12"`
	Lifts52 []Lift `json:"lifts_52"`
}

type liftWorkout struct {
	day  string
	est  float64
	sets int
}

// TrainingProgress answers for the 52 weeks up to the one holding today (YYYY-MM-DD).
func (s *WorkoutStore) TrainingProgress(uid int64, today, locale string) (TrainingProgress, error) {
	out := TrainingProgress{Weeks: make([]TrainingWeek, progressWeeks)}
	monday, err := time.Parse("2006-01-02", isoWeekStart(today))
	if err != nil {
		return out, fmt.Errorf("progress today %q: %w", today, err)
	}
	first := monday.AddDate(0, 0, -7*(progressWeeks-1))
	week := map[string]int{}
	for i := range out.Weeks {
		start := first.AddDate(0, 0, 7*i).Format("2006-01-02")
		out.Weeks[i] = TrainingWeek{Start: start, Muscles: map[string]int{}}
		week[start] = i
	}
	// Two days of slack: a workout's own day can differ from its UTC date.
	since := first.AddDate(0, 0, -2).Format("2006-01-02")

	rows, err := s.db.Query(`SELECT started_at, tz_offset_minutes, duration FROM workouts WHERE user_id = ? AND started_at >= ?`, uid, since)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var st storedTime
		var off sql.NullInt64
		var dur int64
		if err := rows.Scan(&st, &off, &dur); err != nil {
			rows.Close()
			return out, err
		}
		if i, ok := week[isoWeekStart(localDay(st.t, nullableInt(off)))]; ok {
			out.Weeks[i].Workouts++
			out.Weeks[i].DurationSeconds += dur
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return out, err
	}
	rows.Close()

	kind, override := ResolvedTrackingTypeSQL("?")
	rows, err = s.db.Query(`
		SELECT w.id, w.started_at, w.tz_offset_minutes, e.id, e.muscle_group, COALESCE(e.equipment, ''), s.weight, s.reps, `+kind+`
		FROM workouts w
		JOIN workout_exercises we ON we.workout_id = w.id
		JOIN exercises e ON e.id = we.exercise_id`+override+`
		JOIN sets s ON s.workout_exercise_id = we.id
		WHERE w.user_id = ? AND w.started_at >= ? AND s.is_warmup = 0
		ORDER BY w.started_at, w.id`, uid, uid, since)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	type exercise struct {
		equipment string
		order     []*hxWorkout
		byID      map[int64]*hxWorkout
	}
	exercises := map[int64]*exercise{}
	var current int64
	var day string
	var i int
	var ok bool
	for rows.Next() {
		var wid, eid int64
		var st storedTime
		var off sql.NullInt64
		var muscle, equipment, tracking string
		var overridden bool
		var set HistorySet
		if err := rows.Scan(&wid, &st, &off, &eid, &muscle, &equipment, &set.Weight, &set.Reps, &tracking, &overridden); err != nil {
			return out, err
		}
		// Worked out once per workout, not once per set: a year holds tens of thousands of sets.
		if wid != current {
			current, day = wid, localDay(st.t, nullableInt(off))
			i, ok = week[isoWeekStart(day)]
		}
		if !ok {
			continue
		}
		w := &out.Weeks[i]
		if tracking != TrackingDistanceTime {
			w.Sets++
			w.Muscles[muscle]++
		}
		if set.Reps < 1 {
			continue
		}
		w.VolumeLbs += set.Weight * float64(set.Reps)
		e := exercises[eid]
		if e == nil {
			e = &exercise{equipment: equipment, byID: map[int64]*hxWorkout{}}
			exercises[eid] = e
		}
		hw := e.byID[wid]
		if hw == nil {
			hw = &hxWorkout{id: wid, start: st.t, day: day}
			e.byID[wid] = hw
			e.order = append(e.order, hw)
		}
		hw.sets = append(hw.sets, set)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	rows.Close()
	for i := range out.Weeks {
		out.Weeks[i].VolumeLbs = round2(out.Weeks[i].VolumeLbs)
	}

	done := map[int64][]liftWorkout{}
	for id, e := range exercises {
		bodyweight := isBodyweight(e.order, e.equipment)
		for _, w := range e.order {
			if est := metricsOf(w, bodyweight).est; est != nil {
				done[id] = append(done[id], liftWorkout{day: w.day, est: *est, sets: len(w.sets)})
			}
		}
		// Ordered by each workout's own day, which near midnight can differ from the stored order.
		slices.SortStableFunc(done[id], func(a, b liftWorkout) int { return strings.Compare(a.day, b.day) })
	}
	out.Lifts4 = liftsSince(done, out.Weeks[progressWeeks-4].Start, false)
	out.Lifts12 = liftsSince(done, out.Weeks[progressWeeks-12].Start, false)
	out.Lifts52 = liftsSince(done, out.Weeks[0].Start, true)
	return out, s.nameLifts(locale, out.Lifts4, out.Lifts12, out.Lifts52)
}

// liftsSince picks the exercises with the most workouts from day on, more sets first among equals.
func liftsSince(done map[int64][]liftWorkout, day string, weekly bool) []Lift {
	type ranked struct {
		id   int64
		in   []liftWorkout
		sets int
	}
	var all []ranked
	for id, ws := range done {
		from, _ := slices.BinarySearchFunc(ws, day, func(w liftWorkout, d string) int { return strings.Compare(w.day, d) })
		r := ranked{id: id, in: ws[from:]}
		for _, w := range r.in {
			r.sets += w.sets
		}
		if len(r.in) > 0 {
			all = append(all, r)
		}
	}
	slices.SortFunc(all, func(a, b ranked) int {
		if n := len(b.in) - len(a.in); n != 0 {
			return n
		}
		if n := b.sets - a.sets; n != 0 {
			return n
		}
		return int(a.id - b.id)
	})
	out := []Lift{}
	for _, r := range all[:min(len(all), progressLifts)] {
		// Start and now are the first and last workout's in every range; only the line is thinned.
		l := Lift{ExerciseID: r.id, Workouts: len(r.in), Start: r.in[0].est, Now: r.in[len(r.in)-1].est, Points: []LiftPoint{}}
		for _, w := range r.in {
			p := LiftPoint{Day: w.day, Est1RM: w.est}
			if n := len(l.Points); weekly && n > 0 && isoWeekStart(l.Points[n-1].Day) == isoWeekStart(w.day) {
				if w.est > l.Points[n-1].Est1RM {
					l.Points[n-1] = p
				}
				continue
			}
			l.Points = append(l.Points, p)
		}
		out = append(out, l)
	}
	return out
}

func (s *WorkoutStore) nameLifts(locale string, groups ...[]Lift) error {
	join, args := translationJoin(locale)
	marks := ""
	for _, g := range groups {
		for _, l := range g {
			marks += ",?"
			args = append(args, l.ExerciseID)
		}
	}
	if marks == "" {
		return nil
	}
	rows, err := s.db.Query(`SELECT e.id, `+localizedName+` FROM exercises e`+join+` WHERE e.id IN (`+marks[1:]+`)`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	names := map[int64]string{}
	for rows.Next() {
		var id int64
		var name string
		if err := rows.Scan(&id, &name); err != nil {
			return err
		}
		names[id] = name
	}
	for _, g := range groups {
		for i := range g {
			g[i].Name = names[g[i].ExerciseID]
		}
	}
	return rows.Err()
}
