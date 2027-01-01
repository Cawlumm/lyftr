package stores

import (
	"math"
	"strings"

	"github.com/Cawlumm/lyftr-backend/models"
)

// roundProgress sets CurrentDayIndex and DoneDayIDs on each program.
//
// A round is one pass through the program's workout days in their current order. The days done
// this round are found by walking the program's workouts that say which day they were, newest
// first, starting just below the due day: a day earlier in the order than the last one counted is
// part of this round and is counted, the same day again (done twice) is skipped, and a later day
// ends the walk, because getting from it to an earlier one took a new pass. So:
//   - when the newest workout finished the round, the due day is the first one again and nothing
//     is done yet;
//   - a skipped day is not done;
//   - rest days are never done, and a workout that names no day (an app from before day
//     tracking) marks none, though it still moves the due day;
//   - a workout that stood for several days has done the others just before its own (covered_days.go).
func (s *ProgramStore) roundProgress(uid int64, programs []models.Program) error {
	for i := range programs {
		programs[i].DoneDayIDs = []int64{}
	}
	due, err := s.currentDayIndex(uid, programs)
	if err != nil || len(programs) == 0 {
		return err
	}
	args := []any{uid}
	for i := range programs {
		programs[i].CurrentDayIndex = due[programs[i].ID]
		args = append(args, programs[i].ID)
	}
	rows, err := s.db.Query(
		`SELECT program_id, program_day_id, covered_day_ids FROM workouts
		 WHERE user_id = ? AND program_id IN (?`+strings.Repeat(",?", len(programs)-1)+`) AND (program_day_id IS NOT NULL OR covered_day_ids <> '')
		 ORDER BY started_at DESC, id DESC`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()

	walks := make(map[int64]*roundWalk, len(programs))
	of := make(map[int64]*models.Program, len(programs))
	for i := range programs {
		p := &programs[i]
		walks[p.ID], of[p.ID] = newRoundWalk(*p), p
	}
	for open := len(walks); open > 0 && rows.Next(); {
		var pid int64
		var own *int64
		var covered string
		if err := rows.Scan(&pid, &own, &covered); err != nil {
			return err
		}
		w := walks[pid]
		if w == nil {
			continue
		}
		days := alsoDone(own, readCovered(covered))
		if own != nil {
			days = append([]int64{*own}, days...)
		}
		for _, day := range days {
			counted, ended := w.step(day)
			if counted {
				of[pid].DoneDayIDs = append(of[pid].DoneDayIDs, day)
			}
			if ended {
				delete(walks, pid)
				open--
				break
			}
		}
	}
	return rows.Err()
}

// roundWalk goes back through a program's workouts and says where each round ends: the one rule,
// for the round of now and for the past ones (program_rounds.go).
type roundWalk struct {
	position map[int64]int // workout day id -> place in Days
	low      int           // the earliest place counted in this round, or where it is to start under
	any      bool          // whether this round holds a day yet
	alone    int64         // the one workout day of a program that has only one, else 0
}

func newRoundWalk(p models.Program) *roundWalk {
	w := &roundWalk{position: map[int64]int{}, low: p.CurrentDayIndex}
	for pos, d := range p.Days {
		if !d.IsRestDay {
			w.position[d.ID] = pos
			w.alone = d.ID
		}
	}
	if len(w.position) != 1 {
		w.alone = 0
	}
	return w
}

// step takes the next older workout's day. counted: it adds a day to the round being walked.
// ended: it does not belong to that round, which is over; call next before stepping it again.
func (w *roundWalk) step(day int64) (counted, ended bool) {
	pos, ok := w.position[day]
	switch {
	case !ok:
	case pos < w.low:
		w.low, w.any = pos, true
		return true, false
	// With one workout day, doing it again is the next round.
	case pos == w.low && w.any && day != w.alone:
	default:
		return false, true
	}
	return false, false
}

// next starts the round before the one that ended: any day may be its last.
func (w *roundWalk) next() { w.low, w.any = math.MaxInt, false }
