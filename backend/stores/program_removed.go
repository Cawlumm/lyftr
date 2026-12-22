package stores

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"

	"github.com/Cawlumm/lyftr-backend/models"
)

// A removed day or exercise is only marked, so that Undo gives back exactly what was there: ids,
// targets, waiting suggestions, superset, and for a day the workouts trained on it. A rest day
// holds on to its exercises the same way, out of sight. Everything that reads a program leaves
// both out.

// liveProgramExercise is true of a program_exercises row, aliased pe, that the program shows.
const liveProgramExercise = `pe.removed_at IS NULL AND NOT EXISTS (SELECT 1 FROM program_days hidden
	WHERE hidden.id = pe.program_day_id AND (hidden.removed_at IS NOT NULL OR hidden.is_rest_day = 1))`

// removedRowDays is how long a removed row can be restored. It is cleared for good by the first
// change to its program after that.
const removedRowDays = 30

// purgeRemovedProgramRows clears what was removed from this program longer ago than that.
func purgeRemovedProgramRows(tx *sql.Tx, uid, pid int64) error {
	old := fmt.Sprintf("datetime('now', '-%d days')", removedRowDays)
	days := `program_id = ? AND removed_at < ` + old
	exercises := `program_id = ? AND (removed_at < ` + old + ` OR program_day_id IN (SELECT id FROM program_days WHERE ` + days + `))`
	if err := forgetProgramRows(tx, uid, "program_exercises", exercises, pid, pid); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM program_exercises WHERE `+exercises, pid, pid); err != nil {
		return err
	}
	// The workouts of a day now gone for good, as when the full update drops one.
	if _, err := tx.Exec(`UPDATE workouts SET program_day_id = NULL, program_day_dropped = 1
		WHERE program_day_id IN (SELECT id FROM program_days WHERE `+days+`)`, pid); err != nil {
		return err
	}
	if err := forgetProgramRows(tx, uid, "program_days", days, pid); err != nil {
		return err
	}
	_, err := tx.Exec(`DELETE FROM program_days WHERE `+days, pid)
	return err
}

// RemoveDay removes a day. A day already gone is not an error.
func (s *ProgramStore) RemoveDay(uid, pid, day int64, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		if _, err := tx.Exec(`UPDATE program_days SET removed_at = datetime('now') WHERE id = ? AND program_id = ? AND removed_at IS NULL`, day, pid); err != nil {
			return nil, err
		}
		have, err := dayIDsInOrder(tx, pid)
		if err != nil {
			return nil, err
		}
		return nil, numberDays(tx, have)
	})
}

// RestoreDay puts a removed day back where it was. One that was never removed stays as it is.
func (s *ProgramStore) RestoreDay(uid, pid, day int64, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		var at int
		var removed bool
		err := tx.QueryRow(`SELECT order_index, removed_at IS NOT NULL FROM program_days WHERE id = ? AND program_id = ?`, day, pid).Scan(&at, &removed)
		if err == sql.ErrNoRows {
			return nil, ErrProgramRowNotFound
		}
		if err != nil || !removed {
			return []int64{day}, err
		}
		have, err := dayIDsInOrder(tx, pid)
		if err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`UPDATE program_days SET removed_at = NULL WHERE id = ?`, day); err != nil {
			return nil, err
		}
		return []int64{day}, numberDays(tx, slices.Insert(have, min(at, len(have)), day))
	})
}

// RemoveExercise removes one exercise from a day. One already gone is not an error.
func (s *ProgramStore) RemoveExercise(uid, pid, day, row int64, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		if _, err := dayOf(tx, pid, day); err != nil {
			return nil, err
		}
		rows, err := programRows(tx, day)
		if err != nil {
			return nil, err
		}
		i := slices.IndexFunc(rows, func(r programRow) bool { return r.id == row })
		if i < 0 {
			return []int64{day}, nil
		}
		mates := []int64{}
		for j, r := range rows {
			if j != i && r.group != nil && rows[i].group != nil && *r.group == *rows[i].group {
				mates = append(mates, r.id)
			}
		}
		with, err := json.Marshal(mates)
		if err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`UPDATE program_exercises SET removed_at = datetime('now'), removed_with = ?, order_index = ? WHERE id = ?`, string(with), i, row); err != nil {
			return nil, err
		}
		return []int64{day}, writeProgramRows(tx, slices.Delete(rows, i, i+1))
	})
}

// RestoreExercise puts a removed exercise back in its place and its superset. One that was never
// removed stays as it is.
func (s *ProgramStore) RestoreExercise(uid, pid, day, row int64, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		if _, err := dayOf(tx, pid, day); err != nil {
			return nil, err
		}
		var at int
		var removed bool
		var with string
		err := tx.QueryRow(`SELECT order_index, removed_at IS NOT NULL, removed_with FROM program_exercises WHERE id = ? AND program_day_id = ?`, row, day).Scan(&at, &removed, &with)
		if err == sql.ErrNoRows {
			return nil, ErrProgramRowNotFound
		}
		if err != nil || !removed {
			return []int64{day}, err
		}
		rows, err := programRows(tx, day)
		if err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`UPDATE program_exercises SET removed_at = NULL, removed_with = '', superset_group = NULL WHERE id = ?`, row); err != nil {
			return nil, err
		}
		at = min(at, len(rows))
		rows = slices.Insert(rows, at, programRow{id: row})
		var mates []int64
		if with != "" {
			if err := json.Unmarshal([]byte(with), &mates); err != nil {
				return nil, err
			}
		}
		if joined := rejoin(rows, at, mates); joined != nil {
			rows = joined
		}
		return []int64{day}, writeProgramRows(tx, rows)
	})
}

// rejoin labels the restored row and the rows it shared a superset with as one again, or returns
// nil when that would now break another superset apart.
func rejoin(rows []programRow, restored int, mates []int64) []programRow {
	const label = 100000
	out := slices.Clone(rows)
	found := 0
	group := label
	for i := range out {
		if i == restored || slices.Contains(mates, out[i].id) {
			if i != restored {
				found++
			}
			out[i].group = &group
		}
	}
	groups := make([]*int, len(out))
	for i, r := range out {
		groups[i] = r.group
	}
	if found == 0 || !SupersetsContiguous(groups) {
		return nil
	}
	return out
}
