package stores

import (
	"database/sql"
	"slices"
	"strings"
)

// Workouts in the little a list draws them from, and which of their sets were bests when done.

type SummaryExercise struct {
	ExerciseID int64 `json:"exercise_id"`
	Sets       int   `json:"sets"`
}

// SummaryBest is an exercise's Best set of one workout (setRank) when it beat that of every
// workout before it, in the order they were done. The first workout of an exercise has none.
type SummaryBest struct {
	ExerciseID int64   `json:"exercise_id"`
	Name       string  `json:"name"`
	SetID      int64   `json:"set_id"`
	Weight     float64 `json:"weight"`
	Reps       int     `json:"reps"`
}

// SummaryLift is an exercise of the workout with its best set as it was done, for a list that names it.
type SummaryLift struct {
	ExerciseID int64   `json:"exercise_id"`
	Name       string  `json:"name"`
	Best       LiftSet `json:"best"`
}

type LiftSet struct {
	Reps     int     `json:"reps"`
	Weight   float64 `json:"weight"`
	Duration int     `json:"duration"`
	Distance float64 `json:"distance"`
}

// beats says which of two sets says more: the longer way, then the heavier, the more reps, the longer
// held. Of two over the same way the quicker one (better in packages/shared/src/utils/history.ts).
func (a LiftSet) beats(b LiftSet) bool {
	switch {
	case a.Distance != b.Distance:
		return a.Distance > b.Distance
	case a.Distance > 0:
		return a.Duration > 0 && (b.Duration == 0 || a.Duration < b.Duration)
	case a.Weight != b.Weight:
		return a.Weight > b.Weight
	case a.Reps != b.Reps:
		return a.Reps > b.Reps
	}
	return a.Duration > b.Duration
}

// addLift keeps one line an exercise, also for one done twice. A set that holds nothing is none.
func (w *WorkoutSummary) addLift(exercise int64, set LiftSet) {
	if set.Reps < 1 && set.Duration == 0 && set.Distance == 0 {
		return
	}
	for i := range w.Lifts {
		if w.Lifts[i].ExerciseID == exercise {
			if set.beats(w.Lifts[i].Best) {
				w.Lifts[i].Best = set
			}
			return
		}
	}
	w.Lifts = append(w.Lifts, SummaryLift{ExerciseID: exercise, Best: set})
}

type WorkoutSummary struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	Day          string `json:"day"`
	Duration     int    `json:"duration"`
	ProgramID    *int64 `json:"program_id,omitempty"`
	ProgramDayID *int64 `json:"program_day_id,omitempty"`
	// Working sets of each exercise in the order done, distance work left out. The cardio totals are
	// the time and distance of that distance work only: a timed hold is one of the sets.
	Exercises     []SummaryExercise `json:"exercises"`
	VolumeLbs     float64           `json:"volume_lbs"`
	CardioSeconds int               `json:"cardio_seconds,omitempty"`
	CardioMeters  float64           `json:"cardio_meters,omitempty"`
	Bests         []SummaryBest     `json:"bests"`
	// In the order done. Always sent: a list tells a server without it by its absence.
	Lifts []SummaryLift `json:"lifts"`
}

// ownDay is a workout's own local day, aliased w.
const ownDay = `date(` + localTimestamp + `)`

const summaryCols = `w.id, w.name, ` + ownDay + `, w.duration, w.program_id, w.program_day_id`

func scanSummaries(rows *sql.Rows) ([]WorkoutSummary, error) {
	defer rows.Close()
	out := []WorkoutSummary{}
	for rows.Next() {
		w := WorkoutSummary{Exercises: []SummaryExercise{}, Bests: []SummaryBest{}, Lifts: []SummaryLift{}}
		if err := rows.Scan(&w.ID, &w.Name, &w.Day, &w.Duration, &w.ProgramID, &w.ProgramDayID); err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, rows.Err()
}

// SummaryFilter says which workouts to list: own days From..To (YYYY-MM-DD, "" for open), workouts
// holding Query (workoutHolds), and only those after the cursor in the list. BeforeID is the last workout already
// shown and Before its day, which stands in if it has been deleted; Before alone is every earlier day.
type SummaryFilter struct {
	From, To, Query, Before string
	BeforeID                int64
	Limit, Offset           int
}

// Summaries pages the workouts, newest first.
func (s *WorkoutStore) Summaries(uid int64, f SummaryFilter, locale string) ([]WorkoutSummary, error) {
	where, args := `w.user_id = ?`, []any{uid}
	// A workout's own day is within a day of its UTC one; the started_at bounds let the index work.
	if f.From != "" {
		where += ` AND w.started_at >= date(?, '-2 days') AND ` + ownDay + ` >= ?`
		args = append(args, f.From, f.From)
	}
	if f.To != "" {
		where += ` AND w.started_at < date(?, '+3 days') AND ` + ownDay + ` <= ?`
		args = append(args, f.To, f.To)
	}
	if f.Query != "" {
		match, more := workoutHolds(f.Query, locale)
		where += ` AND ` + match
		args = append(args, more...)
	}
	switch {
	case f.BeforeID != 0:
		const cursor = `FROM workouts c WHERE c.id = ? AND c.user_id = ?`
		where += ` AND CASE WHEN EXISTS (SELECT 1 ` + cursor + `)
			THEN (w.started_at, w.id) < (SELECT c.started_at, c.id ` + cursor + `)
			ELSE ` + ownDay + ` <= ? END`
		args = append(args, f.BeforeID, uid, f.BeforeID, uid, f.Before)
	case f.Before != "":
		where += ` AND ` + ownDay + ` < ?`
		args = append(args, f.Before)
	}
	rows, err := s.db.Query(`SELECT `+summaryCols+` FROM workouts w WHERE `+where+
		` ORDER BY w.started_at DESC, w.id DESC LIMIT ? OFFSET ?`, append(args, f.Limit, f.Offset)...)
	if err != nil {
		return nil, err
	}
	out, err := scanSummaries(rows)
	if err != nil {
		return nil, err
	}
	return out, s.fillSummaries(uid, out, locale)
}

// Summary is one workout's, or sql.ErrNoRows.
func (s *WorkoutStore) Summary(uid, id int64, locale string) (WorkoutSummary, error) {
	rows, err := s.db.Query(`SELECT `+summaryCols+` FROM workouts w WHERE w.id = ? AND w.user_id = ?`, id, uid)
	if err != nil {
		return WorkoutSummary{}, err
	}
	out, err := scanSummaries(rows)
	if err != nil {
		return WorkoutSummary{}, err
	}
	if len(out) == 0 {
		return WorkoutSummary{}, sql.ErrNoRows
	}
	err = s.fillSummaries(uid, out, locale)
	return out[0], err
}

type workoutExercise struct{ workout, exercise int64 }

type countedSet struct {
	id  int64
	set HistorySet
}

// fillSummaries adds the sets, totals and bests to workouts already read as the user's.
func (s *WorkoutStore) fillSummaries(uid int64, workouts []WorkoutSummary, locale string) error {
	if len(workouts) == 0 {
		return nil
	}
	at := make(map[int64]*WorkoutSummary, len(workouts))
	args := []any{uid}
	for i := range workouts {
		at[workouts[i].ID] = &workouts[i]
		args = append(args, workouts[i].ID)
	}
	kind, override := ResolvedTrackingTypeSQL("?")
	rows, err := s.db.Query(`
		SELECT we.workout_id, we.id, we.exercise_id, s.id, s.reps, s.weight, s.duration, s.distance, `+kind+`
		FROM workout_exercises we
		JOIN exercises e ON e.id = we.exercise_id`+override+`
		JOIN sets s ON s.workout_exercise_id = we.id
		WHERE we.workout_id IN (?`+strings.Repeat(",?", len(workouts)-1)+`) AND s.is_warmup = 0
		ORDER BY we.workout_id, we.order_index, we.id, s.set_number, s.id`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	// Every counted set of the page's workouts, to name the set of each best.
	sets := map[workoutExercise][]countedSet{}
	var exercises []int64
	var block int64
	for rows.Next() {
		var wid, weid, eid, sid int64
		var set HistorySet
		var seconds int
		var meters float64
		var tracking string
		var overridden bool
		if err := rows.Scan(&wid, &weid, &eid, &sid, &set.Reps, &set.Weight, &seconds, &meters, &tracking, &overridden); err != nil {
			return err
		}
		w := at[wid]
		w.addLift(eid, LiftSet{Reps: set.Reps, Weight: set.Weight, Duration: seconds, Distance: meters})
		// A distance is what the set holds, so it stays cardio when the exercise's type changes.
		if tracking != TrackingDistanceTime && meters == 0 {
			if weid != block {
				block = weid
				w.Exercises = append(w.Exercises, SummaryExercise{ExerciseID: eid})
			}
			w.Exercises[len(w.Exercises)-1].Sets++
		} else {
			w.CardioSeconds += seconds
			w.CardioMeters += meters
		}
		if set.Reps < 1 {
			continue
		}
		w.VolumeLbs += set.Weight * float64(set.Reps)
		if !slices.Contains(exercises, eid) {
			exercises = append(exercises, eid)
		}
		key := workoutExercise{wid, eid}
		sets[key] = append(sets[key], countedSet{sid, set})
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	for i := range workouts {
		workouts[i].VolumeLbs = round2(workouts[i].VolumeLbs)
	}
	var named []int64
	for i := range workouts {
		for _, l := range workouts[i].Lifts {
			if !slices.Contains(named, l.ExerciseID) {
				named = append(named, l.ExerciseID)
			}
		}
	}
	if len(named) == 0 {
		return nil
	}

	history := map[int64][]liftRow{}
	if len(exercises) > 0 {
		if err := s.eachLift(uid, exercises, func(r liftRow) { history[r.exercise] = append(history[r.exercise], r) }); err != nil {
			return err
		}
	}
	facts, err := s.exerciseFacts(named, locale)
	if err != nil {
		return err
	}
	for i := range workouts {
		for j := range workouts[i].Lifts {
			workouts[i].Lifts[j].Name = facts[workouts[i].Lifts[j].ExerciseID].name
		}
	}
	for _, eid := range exercises {
		// The history is oldest first: what stands before a workout's first row came before it.
		var before [3]float64
		seen, weighted, was := false, false, false
		ws := history[eid]
		for i := 0; i < len(ws); {
			wid, from := ws[i].workout, i
			for ; i < len(ws) && ws[i].workout == wid; i++ {
				weighted = weighted || ws[i].set.Weight > 0
			}
			// Bodyweight as it was known by this workout. When that changes, the two kinds of
			// best do not compare: it starts afresh, and what came before stays as it was.
			bodyweight := bodyweightOf(facts[eid].equipment, weighted)
			if bodyweight != was {
				seen, was = false, bodyweight
			}
			var own [3]float64
			counts := false
			for _, r := range ws[from:i] {
				if rank, ok := setRank(r.set, bodyweight); ok && (!counts || beatsRank(rank, own)) {
					own, counts = rank, true
				}
			}
			if !counts {
				continue
			}
			if seen && at[wid] != nil && beatsRank(own, before) {
				for _, c := range sets[workoutExercise{wid, eid}] {
					// The first set as good as the workout's best.
					if rank, ok := setRank(c.set, bodyweight); ok && !beatsRank(own, rank) {
						at[wid].Bests = append(at[wid].Bests, SummaryBest{ExerciseID: eid, Name: facts[eid].name,
							SetID: c.id, Weight: c.set.Weight, Reps: c.set.Reps})
						break
					}
				}
			}
			if !seen || beatsRank(own, before) {
				before, seen = own, true
			}
		}
	}
	return nil
}
