package stores

import (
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
//     tracking) marks none, though it still moves the due day.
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
		`SELECT program_id, program_day_id FROM workouts
		 WHERE user_id = ? AND program_id IN (?`+strings.Repeat(",?", len(programs)-1)+`) AND program_day_id IS NOT NULL
		 ORDER BY started_at DESC, id DESC`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()

	type walk struct {
		program  *models.Program
		position map[int64]int // workout day id -> place in Days
		low      int
		over     bool
	}
	walks := make(map[int64]*walk, len(programs))
	for i := range programs {
		p := &programs[i]
		w := &walk{program: p, position: map[int64]int{}, low: p.CurrentDayIndex}
		for pos, d := range p.Days {
			if !d.IsRestDay {
				w.position[d.ID] = pos
			}
		}
		walks[p.ID] = w
	}
	for open := len(walks); open > 0 && rows.Next(); {
		var pid, day int64
		if err := rows.Scan(&pid, &day); err != nil {
			return err
		}
		w := walks[pid]
		if w == nil || w.over {
			continue
		}
		pos, ok := w.position[day]
		switch {
		case !ok:
		case pos < w.low:
			w.low = pos
			w.program.DoneDayIDs = append(w.program.DoneDayIDs, day)
		case pos == w.low && len(w.program.DoneDayIDs) > 0:
		default:
			w.over = true
			open--
		}
	}
	return rows.Err()
}
