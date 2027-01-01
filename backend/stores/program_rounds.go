package stores

import (
	"database/sql"
	"slices"

	"github.com/Cawlumm/lyftr-backend/models"
)

// The rounds of a program, newest first, by the rule in program_round.go. A day removed or made a
// rest day since keeps its place for the rounds already finished, so they stay as they were; in the
// round under way it ends nothing, as in done_day_ids. A reorder can divide the past differently. A
// workout that names no day (or one cleared for good) ends nothing either, and is listed with the
// round of the next older workout that counts. The other days a workout stood for count in the round
// they belong to, and are listed in none.

type RoundWorkout struct {
	WorkoutID int64   `json:"workout_id"`
	DayID     *int64  `json:"program_day_id"`
	Day       string  `json:"day"`
	Covered   []int64 `json:"covered_day_ids,omitempty"`
}

type Round struct {
	Began string `json:"began"`
	// Current marks the round under way, the one done_day_ids describes. A finished one is not.
	Current  bool           `json:"current"`
	Workouts []RoundWorkout `json:"workouts"` // oldest first
}

type Rounds struct {
	Rounds []Round `json:"rounds"`
	More   bool    `json:"more"`
}

// Rounds pages a user-owned program's rounds, or sql.ErrNoRows.
func (s *ProgramStore) Rounds(uid, pid int64, limit, offset int) (Rounds, error) {
	out := Rounds{Rounds: []Round{}}
	var id int64
	if err := s.db.QueryRow(`SELECT id FROM programs WHERE id = ? AND user_id = ?`, pid, uid).Scan(&id); err != nil {
		return out, err
	}
	held, live, err := s.daysEverHeld(uid, pid)
	if err != nil {
		return out, err
	}
	rows, err := s.db.Query(`SELECT w.id, w.program_day_id, `+ownDay+`, w.covered_day_ids FROM workouts w
		WHERE w.user_id = ? AND w.program_id = ? ORDER BY w.started_at DESC, w.id DESC`, uid, pid)
	if err != nil {
		return out, err
	}
	defer rows.Close()

	walk := newRoundWalk(held)
	walk.alone = 0
	if len(live) == 1 {
		for id := range live {
			walk.alone = id
		}
	}
	var rounds []Round
	round := Round{Current: true}
	var loose []RoundWorkout // waiting for an older workout that counts
	finish := func() {
		if len(round.Workouts) > 0 {
			slices.Reverse(round.Workouts)
			round.Began = round.Workouts[0].Day
			rounds = append(rounds, round)
		}
		round = Round{}
	}
	underWay := true
	var add func(RoundWorkout)
	var stoodFor func(int64)
	// What was passed over in the round under way counts for the finished ones.
	passOver := func() {
		underWay = false
		passed := loose
		loose = nil
		for _, p := range passed {
			add(p)
		}
	}
	add = func(w RoundWorkout) {
		known := false
		if w.DayID != nil {
			_, known = walk.position[*w.DayID]
		}
		if !known || (underWay && !live[*w.DayID]) {
			loose = append(loose, w)
			return
		}
		if _, ended := walk.step(*w.DayID); ended {
			finish()
			walk.next()
			if underWay {
				passOver()
				add(w)
				return
			}
			walk.step(*w.DayID)
		}
		round.Workouts = append(append(round.Workouts, loose...), w)
		loose = nil
		for _, id := range alsoDone(w.DayID, w.Covered) {
			stoodFor(id)
		}
	}
	stoodFor = func(id int64) {
		if _, known := walk.position[id]; !known || (underWay && !live[id]) {
			return
		}
		if _, ended := walk.step(id); !ended {
			return
		}
		finish()
		walk.next()
		if underWay {
			passOver()
		}
		walk.step(id)
	}
	for len(rounds) <= offset+limit && rows.Next() {
		var w RoundWorkout
		var day sql.NullInt64
		var covered string
		if err := rows.Scan(&w.WorkoutID, &day, &w.Day, &covered); err != nil {
			return out, err
		}
		if day.Valid {
			w.DayID = &day.Int64
		}
		w.Covered = readCovered(covered)
		add(w)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	// The workouts ran out with the round under way still open and some passed over in it: a
	// program built again, or all resting now. Those belong to the rounds before it.
	if underWay && len(loose) > 0 {
		finish()
		walk.next()
		passOver()
	}
	// Workouts with nothing older that counts join the oldest round.
	if len(rounds) <= offset+limit {
		round.Workouts = append(round.Workouts, loose...)
		finish()
	}
	if offset < len(rounds) {
		out.Rounds = rounds[offset:min(offset+limit, len(rounds))]
		out.More = len(rounds) > offset+limit
	}
	return out, nil
}

// daysEverHeld is the program as the walk through its past sees it: every day it still has a row
// for, a removed one back in its place, with the due day of now marked; and which of them are
// workout days today.
func (s *ProgramStore) daysEverHeld(uid, pid int64) (models.Program, map[int64]bool, error) {
	none := models.Program{ID: pid}
	now, err := s.dayRows(pid)
	if err != nil {
		return none, nil, err
	}
	one := []models.Program{{ID: pid, Days: now}}
	due, err := s.currentDayIndex(uid, one)
	if err != nil {
		return none, nil, err
	}
	removed, err := removedRows(s.db, `SELECT id, order_index FROM program_days WHERE program_id = ? AND removed_at IS NOT NULL`, pid)
	if err != nil {
		return none, nil, err
	}
	ids := make([]int64, len(now))
	live := map[int64]bool{}
	for i, d := range now {
		ids[i] = d.ID
		if !d.IsRestDay {
			live[d.ID] = true
		}
	}
	// A day that rests today may have been trained before; a true rest day never was.
	out := models.Program{ID: pid}
	for i, id := range putBack(ids, removed) {
		out.Days = append(out.Days, models.ProgramDay{ID: id})
		if len(now) > 0 && id == now[due[pid]].ID {
			out.CurrentDayIndex = i
		}
	}
	return out, live, nil
}
