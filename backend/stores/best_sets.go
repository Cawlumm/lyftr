package stores

import (
	"strings"
	"time"
)

// The best set really lifted, for every exercise at once. "Best" is setRank's, over the counted
// sets of exercise_history.go (no warm-ups, at least one rep), each on its workout's own day.

// BestLift is one set as it was lifted.
type BestLift struct {
	Weight float64 `json:"weight"`
	Reps   int     `json:"reps"`
	Day    string  `json:"day"`
}

// ExerciseBests is one exercise's. Bodyweight and BestSet are what isBest asks for.
type ExerciseBests struct {
	ExerciseID int64     `json:"exercise_id"`
	Name       string    `json:"name"`
	Equipment  string    `json:"equipment"`
	Bodyweight bool      `json:"bodyweight"`
	BestSet    *BestLift `json:"best_set"`
	// Heaviest is the most weight ever on a counted set, at any reps.
	Heaviest float64 `json:"heaviest"`
	// The best of the four weeks up to the day asked for, and of the four weeks around the day
	// 4, 12 and 52 weeks before it. Left out when nothing was lifted then.
	Now   *BestLift `json:"now,omitempty"`
	Ago4  *BestLift `json:"ago_4,omitempty"`
	Ago12 *BestLift `json:"ago_12,omitempty"`
	Ago52 *BestLift `json:"ago_52,omitempty"`
	// Counted sets in the last 4, 12 and 52 weeks up to the day.
	Sets4  int `json:"sets_4"`
	Sets12 int `json:"sets_12"`
	Sets52 int `json:"sets_52"`
}

type Bests struct {
	// UserID says whose answer this is, for the copy the phone keeps.
	UserID    int64           `json:"user_id"`
	Date      string          `json:"date"`
	Exercises []ExerciseBests `json:"exercises"`
}

// liftRow is the counted sets of one weight and reps of an exercise in one workout.
type liftRow struct {
	exercise, workout int64
	day               string
	set               HistorySet
	count             int
}

// eachLift reads the user's counted sets by exercise, oldest workout first, all of them or only
// those of the exercises given.
func (s *WorkoutStore) eachLift(uid int64, only []int64, fn func(liftRow)) error {
	args := []any{uid}
	where := ""
	if only != nil {
		where = ` AND we.exercise_id IN (?` + strings.Repeat(",?", len(only)-1) + `)`
		for _, id := range only {
			args = append(args, id)
		}
	}
	rows, err := s.db.Query(`
		SELECT we.exercise_id, w.id, `+ownDay+`, s.weight, s.reps, COUNT(*)
		FROM workouts w
		JOIN workout_exercises we ON we.workout_id = w.id
		JOIN sets s ON s.workout_exercise_id = we.id
		WHERE w.user_id = ? AND s.is_warmup = 0 AND s.reps >= 1`+where+`
		GROUP BY we.exercise_id, w.started_at, w.id, s.weight, s.reps
		ORDER BY we.exercise_id, w.started_at, w.id, s.weight, s.reps`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	var r liftRow
	for rows.Next() {
		if err := rows.Scan(&r.exercise, &r.workout, &r.day, &r.set.Weight, &r.set.Reps, &r.count); err != nil {
			return err
		}
		fn(r)
	}
	return rows.Err()
}

type exerciseFacts struct{ name, equipment string }

func (s *WorkoutStore) exerciseFacts(ids []int64, locale string) (map[int64]exerciseFacts, error) {
	out := map[int64]exerciseFacts{}
	if len(ids) == 0 {
		return out, nil
	}
	join, args := translationJoin(locale)
	for _, id := range ids {
		args = append(args, id)
	}
	rows, err := s.db.Query(`SELECT e.id, `+localizedName+`, COALESCE(e.equipment, '') FROM exercises e`+join+
		` WHERE e.id IN (?`+strings.Repeat(",?", len(ids)-1)+`)`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var f exerciseFacts
		if err := rows.Scan(&id, &f.name, &f.equipment); err != nil {
			return nil, err
		}
		out[id] = f
	}
	return out, rows.Err()
}

// bodyweightOf is isBodyweight for a history read as liftRows: the equipment says so, or no set
// ever carried a weight.
func bodyweightOf(equipment string, weighted bool) bool {
	return bodyweightEquipment[strings.ToLower(strings.TrimSpace(equipment))] || !weighted
}

// Bests answers for every exercise with a counted set, for the day given (YYYY-MM-DD).
func (s *WorkoutStore) Bests(uid int64, date, locale string) (Bests, error) {
	out := Bests{UserID: uid, Date: date, Exercises: []ExerciseBests{}}
	day, err := time.Parse("2006-01-02", date)
	if err != nil {
		return out, err
	}
	shift := func(days int) string { return day.AddDate(0, 0, days).Format("2006-01-02") }
	type window struct{ from, to string }
	around := func(weeks int) window { return window{shift(-7*weeks - 14), shift(-7*weeks + 13)} }
	windows := [4]window{{shift(-27), date}, around(4), around(12), around(52)}
	since := [3]string{shift(-27), shift(-83), shift(-363)}

	var ids []int64
	lifts := map[int64][]liftRow{}
	if err := s.eachLift(uid, nil, func(r liftRow) {
		if lifts[r.exercise] == nil {
			ids = append(ids, r.exercise)
		}
		lifts[r.exercise] = append(lifts[r.exercise], r)
	}); err != nil {
		return out, err
	}
	facts, err := s.exerciseFacts(ids, locale)
	if err != nil {
		return out, err
	}
	for _, id := range ids {
		e := ExerciseBests{ExerciseID: id, Name: facts[id].name, Equipment: facts[id].equipment}
		weighted := false
		for _, r := range lifts[id] {
			weighted = weighted || r.set.Weight > 0
		}
		e.Bodyweight = bodyweightOf(e.Equipment, weighted)
		var ranks [5][3]float64
		slots := [5]**BestLift{&e.BestSet, &e.Now, &e.Ago4, &e.Ago12, &e.Ago52}
		take := func(i int, rank [3]float64, r liftRow) {
			if *slots[i] == nil || beatsRank(rank, ranks[i]) {
				ranks[i], *slots[i] = rank, &BestLift{Weight: r.set.Weight, Reps: r.set.Reps, Day: r.day}
			}
		}
		for _, r := range lifts[id] {
			if r.day <= date {
				for i, n := range [3]*int{&e.Sets4, &e.Sets12, &e.Sets52} {
					if r.day >= since[i] {
						*n += r.count
					}
				}
			}
			e.Heaviest = max(e.Heaviest, r.set.Weight)
			rank, ok := setRank(r.set, e.Bodyweight)
			if !ok {
				continue
			}
			take(0, rank, r)
			for i, w := range windows {
				if r.day >= w.from && r.day <= w.to {
					take(i+1, rank, r)
				}
			}
		}
		out.Exercises = append(out.Exercises, e)
	}
	return out, nil
}
