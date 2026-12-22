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

type WorkoutSummary struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	Day          string `json:"day"`
	Duration     int    `json:"duration"`
	ProgramID    *int64 `json:"program_id,omitempty"`
	ProgramDayID *int64 `json:"program_day_id,omitempty"`
	// Working sets of each exercise in the order done; distance work is in the cardio totals.
	Exercises     []SummaryExercise `json:"exercises"`
	VolumeLbs     float64           `json:"volume_lbs"`
	CardioSeconds int               `json:"cardio_seconds,omitempty"`
	CardioMeters  float64           `json:"cardio_meters,omitempty"`
	Bests         []SummaryBest     `json:"bests"`
}

// ownDay is a workout's own local day, aliased w.
const ownDay = `date(substr(w.started_at, 1, 19), CAST(COALESCE(w.tz_offset_minutes, 0) AS TEXT) || ' minutes')`

const summaryCols = `w.id, w.name, ` + ownDay + `, w.duration, w.program_id, w.program_day_id`

func scanSummaries(rows *sql.Rows) ([]WorkoutSummary, error) {
	defer rows.Close()
	out := []WorkoutSummary{}
	for rows.Next() {
		w := WorkoutSummary{Exercises: []SummaryExercise{}, Bests: []SummaryBest{}}
		if err := rows.Scan(&w.ID, &w.Name, &w.Day, &w.Duration, &w.ProgramID, &w.ProgramDayID); err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, rows.Err()
}

// Summaries pages the workouts whose own day is from..to (both YYYY-MM-DD, "" for open), newest first.
func (s *WorkoutStore) Summaries(uid int64, from, to string, limit, offset int, locale string) ([]WorkoutSummary, error) {
	where, args := `w.user_id = ?`, []any{uid}
	// A workout's own day is within a day of its UTC one; the started_at bounds let the index work.
	if from != "" {
		where += ` AND w.started_at >= date(?, '-2 days') AND ` + ownDay + ` >= ?`
		args = append(args, from, from)
	}
	if to != "" {
		where += ` AND w.started_at < date(?, '+3 days') AND ` + ownDay + ` <= ?`
		args = append(args, to, to)
	}
	rows, err := s.db.Query(`SELECT `+summaryCols+` FROM workouts w WHERE `+where+
		` ORDER BY w.started_at DESC, w.id DESC LIMIT ? OFFSET ?`, append(args, limit, offset)...)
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

type topSet struct {
	id   int64
	set  HistorySet
	rank [3]float64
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
	// Every counted set of the page's workouts, to choose each one's best from once it is known
	// which exercises are bodyweight.
	type counted struct {
		key workoutExercise
		id  int64
		set HistorySet
	}
	var sets []counted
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
		if tracking == TrackingDistanceTime {
			w.CardioSeconds += seconds
			w.CardioMeters += meters
		} else {
			if weid != block {
				block = weid
				w.Exercises = append(w.Exercises, SummaryExercise{ExerciseID: eid})
			}
			w.Exercises[len(w.Exercises)-1].Sets++
		}
		if set.Reps < 1 {
			continue
		}
		w.VolumeLbs += set.Weight * float64(set.Reps)
		if !slices.Contains(exercises, eid) {
			exercises = append(exercises, eid)
		}
		sets = append(sets, counted{workoutExercise{wid, eid}, sid, set})
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	for i := range workouts {
		workouts[i].VolumeLbs = round2(workouts[i].VolumeLbs)
	}
	if len(exercises) == 0 {
		return nil
	}

	history := map[int64][]liftRow{}
	if err := s.eachLift(uid, exercises, func(r liftRow) { history[r.exercise] = append(history[r.exercise], r) }); err != nil {
		return err
	}
	facts, err := s.exerciseFacts(exercises, locale)
	if err != nil {
		return err
	}
	bodyweight := map[int64]bool{}
	for _, eid := range exercises {
		weighted := slices.ContainsFunc(history[eid], func(r liftRow) bool { return r.set.Weight > 0 })
		bodyweight[eid] = bodyweightOf(facts[eid].equipment, weighted)
	}

	top := map[workoutExercise]topSet{}
	for _, c := range sets {
		rank, ok := setRank(c.set, bodyweight[c.key.exercise])
		if !ok {
			continue
		}
		if best, seen := top[c.key]; !seen || beatsRank(rank, best.rank) {
			top[c.key] = topSet{c.id, c.set, rank}
		}
	}
	for _, eid := range exercises {
		// The history is oldest first: what stands before a workout's first row came before it.
		var before [3]float64
		seen := false
		ws := history[eid]
		for i := 0; i < len(ws); {
			wid := ws[i].workout
			var own [3]float64
			counts := false
			for ; i < len(ws) && ws[i].workout == wid; i++ {
				if rank, ok := setRank(ws[i].set, bodyweight[eid]); ok && (!counts || beatsRank(rank, own)) {
					own, counts = rank, true
				}
			}
			if !counts {
				continue
			}
			if best, on := top[workoutExercise{wid, eid}]; on && seen && beatsRank(own, before) {
				at[wid].Bests = append(at[wid].Bests, SummaryBest{ExerciseID: eid, Name: facts[eid].name,
					SetID: best.id, Weight: best.set.Weight, Reps: best.set.Reps})
			}
			if !seen || beatsRank(own, before) {
				before, seen = own, true
			}
		}
	}
	return nil
}
