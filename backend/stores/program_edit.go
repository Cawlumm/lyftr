package stores

import (
	"database/sql"
	"errors"
	"slices"

	"github.com/Cawlumm/lyftr-backend/models"
)

// Partial edits of a program. The app saves on every tap, so each of these changes only the rows
// it names: program_set_id links held by a running workout, and the weight suggestions waiting on
// sets, survive everything else. Changes to different rows and fields never undo one another; two
// changes to the same field leave the later one. A reorder keeps rows it was not told about.

var (
	// ErrProgramRowNotFound: the day or exercise named is not in this program.
	ErrProgramRowNotFound = errors.New("program row not found")
	// ErrTooManyProgramRows: the add would take the program past models.MaxProgramRows.
	ErrTooManyProgramRows = errors.New("too many program rows")
	// ErrSupersetSplit: the order asked for would break a superset apart.
	ErrSupersetSplit = errors.New("superset not contiguous")
	// ErrSetsRequired: a swap to an exercise with other kinds of target must say its sets.
	ErrSetsRequired = errors.New("sets required")
	// ErrRestDayExercises: a rest day has no exercises.
	ErrRestDayExercises = errors.New("rest day")
)

// forgetProgramRows remembers the client_id of the rows `where` selects before they go, so an add
// retried after the removal does not bring them back.
func forgetProgramRows(tx *sql.Tx, uid int64, table, where string, args ...any) error {
	_, err := tx.Exec(`INSERT OR IGNORE INTO deleted_log_client_ids (user_id, client_id)
		SELECT ?, client_id FROM `+table+` WHERE client_id IS NOT NULL AND `+where, append([]any{uid}, args...)...)
	return err
}

// edit runs fn on a program the caller owns (sql.ErrNoRows otherwise) and answers with the days
// fn names.
func (s *ProgramStore) edit(uid, pid int64, locale string, fn func(*sql.Tx) ([]int64, error)) (models.ProgramChange, error) {
	var out models.ProgramChange
	changed, err := inTx(s.db, func(tx *sql.Tx) ([]int64, error) {
		var id int64
		if err := tx.QueryRow(`SELECT id FROM programs WHERE id = ? AND user_id = ?`, pid, uid).Scan(&id); err != nil {
			return nil, err
		}
		if err := purgeRemovedProgramRows(tx, uid, pid); err != nil {
			return nil, err
		}
		return fn(tx)
	})
	if err != nil {
		return out, err
	}
	var p models.Program
	if err := scanProgram(s.db.QueryRow(`SELECT `+programCols+` FROM programs WHERE id = ?`, pid), &p); err != nil {
		return out, err
	}
	days, err := s.dayRows(pid)
	if err != nil {
		return out, err
	}
	round := []models.Program{{ID: pid, Days: days}}
	if err := s.roundProgress(uid, round); err != nil {
		return out, err
	}
	out = models.ProgramChange{ProgramID: pid, Name: p.Name, Notes: p.Notes,
		CurrentDayIndex: round[0].CurrentDayIndex, DoneDayIDs: round[0].DoneDayIDs,
		DayIDs: []int64{}, Days: []models.ProgramDay{}}
	for _, d := range days {
		out.DayIDs = append(out.DayIDs, d.ID)
		if !slices.Contains(changed, d.ID) {
			continue
		}
		d.Exercises = []models.ProgramExercise{}
		if !d.IsRestDay {
			if d.Exercises, err = s.loadExercises(d.ID, locale, true); err != nil {
				return out, err
			}
		}
		out.Days = append(out.Days, d)
	}
	return out, nil
}

// UpdateInfo renames a program or changes its note.
func (s *ProgramStore) UpdateInfo(uid, pid int64, req models.UpdateProgramInfoRequest, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		_, err := tx.Exec(`UPDATE programs SET name = COALESCE(?, name), notes = COALESCE(?, notes) WHERE id = ?`, req.Name, req.Notes, pid)
		return nil, err
	})
}

// OrderDays puts the listed days first, in the order given; days it does not list follow in the
// order they had. Ids that are not this program's are ignored.
func (s *ProgramStore) OrderDays(uid, pid int64, ids []int64, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		have, err := dayIDsInOrder(tx, pid)
		if err != nil {
			return nil, err
		}
		return nil, numberDays(tx, listedFirst(have, ids))
	})
}

// listedFirst returns have with the ids in want moved to the front, in want's order.
func listedFirst(have, want []int64) []int64 {
	out := make([]int64, 0, len(have))
	for _, id := range want {
		if slices.Contains(have, id) && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	for _, id := range have {
		if !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

func numberDays(tx *sql.Tx, ids []int64) error {
	for i, id := range ids {
		if _, err := tx.Exec(`UPDATE program_days SET order_index = ? WHERE id = ?`, i, id); err != nil {
			return err
		}
	}
	return nil
}

// AddDay adds one day, empty or copied. The same client_id twice adds once.
func (s *ProgramStore) AddDay(uid, pid int64, req models.AddProgramDayRequest, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		if req.ClientID != "" {
			var id int64
			var removed bool
			err := tx.QueryRow(`SELECT id, removed_at IS NOT NULL FROM program_days WHERE program_id = ? AND client_id = ?`, pid, req.ClientID).Scan(&id, &removed)
			if err == nil {
				if removed {
					return nil, nil
				}
				return []int64{id}, nil
			}
			if err != sql.ErrNoRows {
				return nil, err
			}
			if gone, err := logIDDeleted(tx, uid, req.ClientID); err != nil || gone {
				return nil, err
			}
		}
		have, err := dayIDsInOrder(tx, pid)
		if err != nil {
			return nil, err
		}
		day := models.CreateProgramDayReq{Name: req.Name, IsRestDay: req.IsRestDay}
		if req.CopyOf != 0 {
			var rest bool
			var name string
			err := tx.QueryRow(`SELECT pd.is_rest_day, pd.name FROM program_days pd JOIN programs p ON p.id = pd.program_id
				WHERE pd.id = ? AND p.user_id = ? AND pd.removed_at IS NULL`, req.CopyOf, uid).Scan(&rest, &name)
			if err == sql.ErrNoRows {
				return nil, ErrProgramRowNotFound
			}
			if err != nil {
				return nil, err
			}
			day.IsRestDay = rest
			if day.Name == "" {
				day.Name = name
			}
		}
		at := len(have)
		if req.Position != nil && *req.Position < at {
			at = *req.Position
		}
		res, err := tx.Exec(`INSERT INTO program_days (program_id, order_index, is_rest_day, name, client_id) VALUES (?, ?, ?, ?, ?)`,
			pid, at, day.IsRestDay, day.Name, nullableClientID(req.ClientID))
		if err != nil {
			return nil, err
		}
		id, err := res.LastInsertId()
		if err != nil {
			return nil, err
		}
		if err := numberDays(tx, slices.Insert(have, at, id)); err != nil {
			return nil, err
		}
		if req.CopyOf != 0 && !day.IsRestDay {
			if err := copyDayExercises(tx, req.CopyOf, pid, id); err != nil {
				return nil, err
			}
		}
		return []int64{id}, checkProgramRows(tx, pid)
	})
}

// copyDayExercises copies a day's exercises and targets, not its waiting suggestions.
func copyDayExercises(tx *sql.Tx, fromDay, pid, toDay int64) error {
	rows, err := programRows(tx, fromDay)
	if err != nil {
		return err
	}
	for _, r := range rows {
		res, err := tx.Exec(`INSERT INTO program_exercises (program_id, program_day_id, exercise_id, order_index, notes, rest_seconds, superset_group)
			SELECT ?, ?, exercise_id, order_index, notes, rest_seconds, superset_group FROM program_exercises WHERE id = ?`, pid, toDay, r.id)
		if err != nil {
			return err
		}
		peid, err := res.LastInsertId()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO program_sets (program_exercise_id, set_number, target_reps, target_weight, target_duration, target_distance, weight_cleared)
			SELECT ?, set_number, target_reps, target_weight, target_duration, target_distance, weight_cleared FROM program_sets WHERE program_exercise_id = ? ORDER BY set_number`, peid, r.id); err != nil {
			return err
		}
	}
	return nil
}

func checkProgramRows(tx *sql.Tx, pid int64) error {
	var n int
	err := tx.QueryRow(`SELECT
		(SELECT COUNT(*) FROM program_days WHERE program_id = ?1 AND removed_at IS NULL) +
		(SELECT COUNT(*) FROM program_exercises pe WHERE pe.program_id = ?1 AND `+liveProgramExercise+`) +
		(SELECT COUNT(*) FROM program_sets ps JOIN program_exercises pe ON pe.id = ps.program_exercise_id WHERE pe.program_id = ?1 AND `+liveProgramExercise+`)`, pid).Scan(&n)
	if err == nil && n > models.MaxProgramRows {
		return ErrTooManyProgramRows
	}
	return err
}

// dayOf returns whether the program has this day, and whether it is a rest day.
func dayOf(tx *sql.Tx, pid, day int64) (rest bool, err error) {
	err = tx.QueryRow(`SELECT is_rest_day FROM program_days WHERE id = ? AND program_id = ? AND removed_at IS NULL`, day, pid).Scan(&rest)
	if err == sql.ErrNoRows {
		err = ErrProgramRowNotFound
	}
	return rest, err
}

// UpdateDay renames a day or makes it a rest or workout day. A rest day keeps its exercises and
// its workouts' links out of sight, so that making it a workout day again gives them back.
func (s *ProgramStore) UpdateDay(uid, pid, day int64, req models.UpdateProgramDayRequest, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		if _, err := dayOf(tx, pid, day); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`UPDATE program_days SET name = COALESCE(?, name), is_rest_day = COALESCE(?, is_rest_day) WHERE id = ?`, req.Name, req.IsRestDay, day); err != nil {
			return nil, err
		}
		// Only a change back to a workout day can take the program past its limit.
		return []int64{day}, checkProgramRows(tx, pid)
	})
}

type programRow struct {
	id    int64
	group *int
}

func programRows(tx *sql.Tx, day int64) ([]programRow, error) {
	rows, err := tx.Query(`SELECT id, superset_group FROM program_exercises WHERE program_day_id = ? AND removed_at IS NULL ORDER BY order_index, id`, day)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []programRow{}
	for rows.Next() {
		var r programRow
		var g sql.NullInt64
		if err := rows.Scan(&r.id, &g); err != nil {
			return nil, err
		}
		r.group = nullableInt(g)
		out = append(out, r)
	}
	return out, rows.Err()
}

// writeProgramRows numbers a day's exercises in the order given and tidies their superset labels.
func writeProgramRows(tx *sql.Tx, rows []programRow) error {
	groups := make([]*int, len(rows))
	for i, r := range rows {
		groups[i] = r.group
	}
	groups = normaliseSupersetGroups(groups)
	for i, r := range rows {
		if _, err := tx.Exec(`UPDATE program_exercises SET order_index = ?, superset_group = ? WHERE id = ?`, i, groups[i], r.id); err != nil {
			return err
		}
	}
	return nil
}

// AddExercises adds exercises to a day, in the order given, at position (default: the end). A
// position inside a superset moves to just after it. A client_id already used adds nothing.
func (s *ProgramStore) AddExercises(uid, pid, day int64, req models.AddProgramExercisesRequest, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		rest, err := dayOf(tx, pid, day)
		if err != nil {
			return nil, err
		}
		if rest {
			return nil, ErrRestDayExercises
		}
		have, err := programRows(tx, day)
		if err != nil {
			return nil, err
		}
		at := len(have)
		if req.Position != nil && *req.Position < at {
			at = *req.Position
			for at > 0 && at < len(have) && have[at].group != nil && have[at-1].group != nil && *have[at].group == *have[at-1].group {
				at++
			}
		}
		for _, ex := range req.Exercises {
			if ex.ClientID != "" {
				var n int
				if err := tx.QueryRow(`SELECT COUNT(*) FROM program_exercises WHERE program_id = ? AND client_id = ?`, pid, ex.ClientID).Scan(&n); err != nil {
					return nil, err
				}
				gone, err := logIDDeleted(tx, uid, ex.ClientID)
				if err != nil {
					return nil, err
				}
				if n > 0 || gone {
					continue
				}
			}
			restSeconds := 90
			if ex.RestSeconds != nil {
				restSeconds = *ex.RestSeconds
			}
			res, err := tx.Exec(`INSERT INTO program_exercises (program_id, program_day_id, exercise_id, order_index, notes, rest_seconds, client_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
				pid, day, ex.ExerciseID, at, ex.Notes, restSeconds, nullableClientID(ex.ClientID))
			if err != nil {
				return nil, err
			}
			id, err := res.LastInsertId()
			if err != nil {
				return nil, err
			}
			if err := writeProgramSets(tx, id, ex.Sets); err != nil {
				return nil, err
			}
			have = slices.Insert(have, at, programRow{id: id})
			at++
		}
		if err := writeProgramRows(tx, have); err != nil {
			return nil, err
		}
		return []int64{day}, checkProgramRows(tx, pid)
	})
}

// sameTrackingType reports whether both exercises ask this user for the same things in a set.
func sameTrackingType(tx *sql.Tx, uid, a, b int64) (bool, error) {
	_, join := ResolvedTrackingTypeSQL("?")
	var n int
	err := tx.QueryRow(`SELECT COUNT(DISTINCT kind) FROM (SELECT COALESCE(o.tracking_type, e.tracking_type) AS kind FROM exercises e`+
		join+` WHERE e.id IN (?, ?))`, uid, a, b).Scan(&n)
	return n == 1, err
}

// UpdateExercise changes one exercise of a day. A swap to another exercise keeps the row but
// gives it new sets: a workout already running holds the old sets' ids, and what it logs for the
// old exercise must not become a suggestion for the new one.
func (s *ProgramStore) UpdateExercise(uid, pid, day, row int64, req models.UpdateProgramExerciseRequest, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		if _, err := dayOf(tx, pid, day); err != nil {
			return nil, err
		}
		var exercise int64
		err := tx.QueryRow(`SELECT exercise_id FROM program_exercises WHERE id = ? AND program_day_id = ? AND removed_at IS NULL`, row, day).Scan(&exercise)
		if err == sql.ErrNoRows {
			return nil, ErrProgramRowNotFound
		}
		if err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`UPDATE program_exercises SET exercise_id = COALESCE(?, exercise_id), notes = COALESCE(?, notes), rest_seconds = COALESCE(?, rest_seconds) WHERE id = ?`,
			req.ExerciseID, req.Notes, req.RestSeconds, row); err != nil {
			return nil, err
		}
		var sets []models.PatchSetReq
		if req.Sets != nil {
			sets = *req.Sets
		}
		if req.ExerciseID != nil && *req.ExerciseID != exercise {
			if req.Sets == nil {
				same, err := sameTrackingType(tx, uid, exercise, *req.ExerciseID)
				if err != nil {
					return nil, err
				}
				if !same {
					return nil, ErrSetsRequired
				}
				if sets, err = storedSets(tx, row); err != nil {
					return nil, err
				}
			}
			if _, err := tx.Exec(`DELETE FROM program_sets WHERE program_exercise_id = ?`, row); err != nil {
				return nil, err
			}
		} else if req.Sets == nil {
			return []int64{day}, nil
		}
		if err := writeProgramSets(tx, row, sets); err != nil {
			return nil, err
		}
		return []int64{day}, checkProgramRows(tx, pid)
	})
}

func storedSets(tx *sql.Tx, row int64) ([]models.PatchSetReq, error) {
	rows, err := tx.Query(`SELECT target_reps, target_weight, target_duration, target_distance FROM program_sets WHERE program_exercise_id = ? ORDER BY set_number, id`, row)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.PatchSetReq{}
	for rows.Next() {
		var st models.PatchSetReq
		if err := rows.Scan(&st.TargetReps, &st.TargetWeight, &st.TargetDuration, &st.TargetDistance); err != nil {
			return nil, err
		}
		out = append(out, st)
	}
	return out, rows.Err()
}

// writeProgramSets makes the exercise's sets the list given. A set keeps its row when the list
// names its id, or else when it has no id and nothing else claims the row in its place (so a
// repeated request reuses what the first one added). A waiting suggestion survives only on a set
// whose targets did not change.
func writeProgramSets(tx *sql.Tx, row int64, sets []models.PatchSetReq) error {
	rows, err := tx.Query(`SELECT id FROM program_sets WHERE program_exercise_id = ? ORDER BY set_number, id`, row)
	if err != nil {
		return err
	}
	have := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		have = append(have, id)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	ids := make([]int64, len(sets))
	named := make([]bool, len(sets))
	claimed := map[int64]bool{}
	for i, st := range sets {
		if slices.Contains(have, st.ID) && !claimed[st.ID] {
			ids[i], named[i], claimed[st.ID] = st.ID, true, true
		}
	}
	for i := range sets {
		if ids[i] == 0 && i < len(have) && !claimed[have[i]] {
			ids[i], claimed[have[i]] = have[i], true
		}
	}
	for _, id := range have {
		if !claimed[id] {
			if _, err := tx.Exec(`DELETE FROM program_sets WHERE id = ?`, id); err != nil {
				return err
			}
		}
	}
	// A weight that went to kilos and back differs in the far decimals: that is no change.
	const same = `ABS(target_weight - COALESCE(?3, target_weight)) < 0.01 AND target_reps = COALESCE(?2, target_reps)
		AND target_duration = COALESCE(?4, target_duration) AND ABS(target_distance - COALESCE(?5, target_distance)) < 0.01`
	for i, st := range sets {
		// Only a set the list names by id keeps what it does not say; any other is the set as sent.
		if !named[i] {
			st.TargetReps, st.TargetWeight = orZero(st.TargetReps), orZero(st.TargetWeight)
			st.TargetDuration, st.TargetDistance = orZero(st.TargetDuration), orZero(st.TargetDistance)
		}
		if ids[i] == 0 {
			if _, err := tx.Exec(`INSERT INTO program_sets (program_exercise_id, set_number, target_reps, target_weight, target_duration, target_distance) VALUES (?, ?, ?, ?, ?, ?)`,
				row, i+1, st.TargetReps, st.TargetWeight, st.TargetDuration, st.TargetDistance); err != nil {
				return err
			}
			continue
		}
		// A weight taken away is not filled in again; one typed ends that.
		if st.TargetWeight != nil {
			var had float64
			if err := tx.QueryRow(`SELECT target_weight FROM program_sets WHERE id = ?`, ids[i]).Scan(&had); err != nil {
				return err
			}
			if *st.TargetWeight <= 0 && had > 0 {
				if err := forgetFirstWeightTx(tx, ids[i]); err != nil {
					return err
				}
				if _, err := tx.Exec(`UPDATE program_sets SET weight_cleared = 1 WHERE id = ?`, ids[i]); err != nil {
					return err
				}
			} else if *st.TargetWeight > 0 {
				if _, err := tx.Exec(`UPDATE program_sets SET weight_cleared = 0 WHERE id = ?`, ids[i]); err != nil {
					return err
				}
			}
		}
		if _, err := tx.Exec(`UPDATE program_sets SET set_number = ?1,
			target_reps = COALESCE(?2, target_reps), target_weight = COALESCE(?3, target_weight),
			target_duration = COALESCE(?4, target_duration), target_distance = COALESCE(?5, target_distance),
			suggested_weight = CASE WHEN `+same+` THEN suggested_weight END,
			suggested_reps   = CASE WHEN `+same+` THEN suggested_reps END,
			suggested_is_pr  = CASE WHEN `+same+` THEN suggested_is_pr ELSE 0 END
			WHERE id = ?6`,
			i+1, st.TargetReps, st.TargetWeight, st.TargetDuration, st.TargetDistance, ids[i]); err != nil {
			return err
		}
	}
	return nil
}

func orZero[T int | float64](v *T) *T {
	if v == nil {
		return new(T)
	}
	return v
}

// OrderExercises reorders a day and sets its supersets. Exercises it does not list follow, in the
// order they had and with the labels they had; ids not in the day are ignored.
func (s *ProgramStore) OrderExercises(uid, pid, day int64, items []models.ProgramExerciseOrderItem, locale string) (models.ProgramChange, error) {
	return s.edit(uid, pid, locale, func(tx *sql.Tx) ([]int64, error) {
		if _, err := dayOf(tx, pid, day); err != nil {
			return nil, err
		}
		have, err := programRows(tx, day)
		if err != nil {
			return nil, err
		}
		out := make([]programRow, 0, len(have))
		placed := map[int64]bool{}
		touched := map[int]bool{} // stored labels a listed row had
		for _, it := range items {
			i := slices.IndexFunc(have, func(r programRow) bool { return r.id == it.ID })
			if i < 0 || placed[it.ID] {
				continue
			}
			out = append(out, programRow{id: it.ID, group: it.SupersetGroup})
			placed[it.ID] = true
			if g := have[i].group; g != nil {
				touched[*g] = true
			}
		}
		for _, r := range have {
			if placed[r.id] {
				continue
			}
			// The sent labels know nothing of a superset whose members are all unlisted (the
			// request came from an older page), so one of them must not fall into it.
			if r.group != nil && !touched[*r.group] {
				apart := *r.group + 10000
				r.group = &apart
			}
			out = append(out, r)
		}
		groups := make([]*int, len(out))
		for i, r := range out {
			groups[i] = r.group
		}
		if !SupersetsContiguous(groups) {
			return nil, ErrSupersetSplit
		}
		return []int64{day}, writeProgramRows(tx, out)
	})
}
