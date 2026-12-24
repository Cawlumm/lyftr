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

// removedAt is when a row was removed, to the thousandth of a second: the order of removals is
// what puts the rows back in their places.
const removedAt = `strftime('%Y-%m-%d %H:%M:%f', 'now')`

type removedRow struct {
	id int64
	at int // its place among the rows that were there when it was removed
}

// removedRows reads the rows of a query for id and order_index, the last removed first.
func removedRows(q interface {
	Query(string, ...any) (*sql.Rows, error)
}, query string, parent int64) ([]removedRow, error) {
	rows, err := q.Query(query+` ORDER BY removed_at DESC, id DESC`, parent)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []removedRow{}
	for rows.Next() {
		var r removedRow
		if err := rows.Scan(&r.id, &r.at); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// putBack undoes the removals on a list of ids, the last first, so that each row goes where it
// was among those that were there then.
func putBack(live []int64, removed []removedRow) []int64 {
	out := slices.Clone(live)
	for _, r := range removed {
		out = slices.Insert(out, min(r.at, len(out)), r.id)
	}
	return out
}

// restoredOrder is the live rows with one removed row back among them, and the places of the rows
// still removed as they now have to be recorded: one restored out of turn is among the rows that
// were not there when a later one was removed.
func restoredOrder(live []int64, removed []removedRow, restore int64) ([]int64, []removedRow) {
	full := putBack(live, removed)
	there := map[int64]bool{restore: true}
	for _, id := range live {
		there[id] = true
	}
	present := func() []int64 {
		return slices.DeleteFunc(slices.Clone(full), func(id int64) bool { return !there[id] })
	}
	order := present()
	var still []removedRow
	for _, r := range removed {
		if r.id == restore {
			continue
		}
		there[r.id] = true
		still = append(still, removedRow{r.id, slices.Index(present(), r.id)})
	}
	return order, still
}

func placeRemoved(tx *sql.Tx, table string, rows []removedRow) error {
	for _, r := range rows {
		if _, err := tx.Exec(`UPDATE `+table+` SET order_index = ? WHERE id = ?`, r.at, r.id); err != nil {
			return err
		}
	}
	return nil
}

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
		if _, err := tx.Exec(`UPDATE program_days SET removed_at = `+removedAt+` WHERE id = ? AND program_id = ? AND removed_at IS NULL`, day, pid); err != nil {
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
		var removed bool
		err := tx.QueryRow(`SELECT removed_at IS NOT NULL FROM program_days WHERE id = ? AND program_id = ?`, day, pid).Scan(&removed)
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
		gone, err := removedRows(tx, `SELECT id, order_index FROM program_days WHERE program_id = ? AND removed_at IS NOT NULL`, pid)
		if err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`UPDATE program_days SET removed_at = NULL WHERE id = ?`, day); err != nil {
			return nil, err
		}
		order, still := restoredOrder(have, gone, day)
		if err := placeRemoved(tx, "program_days", still); err != nil {
			return nil, err
		}
		return []int64{day}, numberDays(tx, order)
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
		if _, err := tx.Exec(`UPDATE program_exercises SET removed_at = `+removedAt+`, removed_with = ?, order_index = ? WHERE id = ?`, string(with), i, row); err != nil {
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
		var removed bool
		var with string
		err := tx.QueryRow(`SELECT removed_at IS NOT NULL, removed_with FROM program_exercises WHERE id = ? AND program_day_id = ?`, row, day).Scan(&removed, &with)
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
		gone, err := removedRows(tx, `SELECT id, order_index FROM program_exercises WHERE program_day_id = ? AND removed_at IS NOT NULL`, day)
		if err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`UPDATE program_exercises SET removed_at = NULL, removed_with = '', superset_group = NULL WHERE id = ?`, row); err != nil {
			return nil, err
		}
		ids := make([]int64, len(rows))
		byID := map[int64]programRow{row: {id: row}}
		for i, r := range rows {
			ids[i], byID[r.id] = r.id, r
		}
		ids, still := restoredOrder(ids, gone, row)
		if err := placeRemoved(tx, "program_exercises", still); err != nil {
			return nil, err
		}
		at := slices.Index(ids, row)
		rows = make([]programRow, len(ids))
		for i, id := range ids {
			rows[i] = byID[id]
		}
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
