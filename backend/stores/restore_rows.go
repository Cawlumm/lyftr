package stores

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/utils"
)

// What a file may say. A restore takes whatever a server could have stored and exported, so
// these are far wider than any form allows: they keep out absurd numbers only. A negative
// count or amount, which POST /workouts takes, is written as 0 and reported (zeroNegatives).
// Text is bounded by the size of the row (maxRestoreDoc).
const (
	maxRestoreNumber = 1e9
	maxRestoreCount  = 1_000_000
	// Per workout and per program: above what either API takes, for rows from before its limits.
	maxRestoreWorkoutRows = 5000
	maxRestoreProgramRows = 10_000
)

func between(v, low, high float64) bool { return !math.IsNaN(v) && v >= low && v <= high }

func allBetween(low, high float64, values ...float64) bool {
	for _, v := range values {
		if !between(v, low, high) {
			return false
		}
	}
	return true
}

// zeroNegatives makes each negative value 0 and sets *zeroed if there was one. nil is skipped.
func zeroNegatives[T int | float64](zeroed *bool, values ...*T) {
	for _, v := range values {
		if v != nil && *v < 0 {
			*v, *zeroed = 0, true
		}
	}
}

func zeroWorkout(w *ExportWorkout) (zeroed bool) {
	zeroNegatives(&zeroed, &w.Duration)
	for i := range w.Exercises {
		ex := &w.Exercises[i]
		zeroNegatives(&zeroed, &ex.OrderIndex, &ex.RestSeconds)
		for j := range ex.Sets {
			st := &ex.Sets[j]
			zeroNegatives(&zeroed, &st.SetNumber, &st.Reps, &st.Duration)
			zeroNegatives(&zeroed, &st.Weight, &st.Distance, &st.RPE)
		}
	}
	return zeroed
}

func zeroProgram(p *ExportProgram) (zeroed bool) {
	lists := [][]ExportProgramExercise{p.Exercises}
	for i := range p.Days {
		zeroNegatives(&zeroed, &p.Days[i].OrderIndex)
		lists = append(lists, p.Days[i].Exercises)
	}
	for _, list := range lists {
		for i := range list {
			ex := &list[i]
			zeroNegatives(&zeroed, &ex.OrderIndex, &ex.RestSeconds)
			for j := range ex.Sets {
				st := &ex.Sets[j]
				zeroNegatives(&zeroed, &st.SetNumber, &st.TargetReps, &st.TargetDuration, st.SuggestedReps)
				zeroNegatives(&zeroed, &st.TargetWeight, &st.TargetDistance, st.SuggestedWeight)
			}
		}
	}
	return zeroed
}

func named(s string) bool { return strings.TrimSpace(s) != "" }

func tzOK(m *int) bool { return m == nil || *m >= -1080 && *m <= 1080 }

// parsed is one row of a list: how it is told apart, and what it says.
type parsed[T any] struct {
	fileRow
	v T
}

func infos[T any](rows []*parsed[T]) []*fileRow {
	out := make([]*fileRow, len(rows))
	for i := range rows {
		out[i] = &rows[i].fileRow
	}
	return out
}

// restoreFile is a whole export, decoded and checked. res starts with the rows that could not
// be read at all.
type restoreFile struct {
	// kept are the documents Pro keeps with the account (kept.go).
	kept     []json.RawMessage
	now      time.Time
	res      RestoreResult
	settings json.RawMessage

	customs   []ExportCustomExercise
	overrides []ExportTrackingOverride
	programs  []*parsed[ExportProgram]
	workouts  []*parsed[ExportWorkout]
	weights   []*parsed[fileWeight]
	foods     []*parsed[fileFood]
	saved     []*parsed[fileFood]
	own       []*parsed[fileFood]

	rows            map[string]int
	sets, exercises int
	namesCatalogue  bool
	// byName are the references that carry no id at all, by name.
	byName map[string]bool
}

// timeOK refuses dates no log of anybody's can hold.
func (f *restoreFile) timeOK(t time.Time) bool {
	return t.Year() >= 1900 && t.Year() <= f.now.Year()+10
}

func (f *restoreFile) dayOK(s string) bool {
	d, err := time.Parse("2006-01-02", s)
	return err == nil && f.timeOK(d)
}

// decodeRow reads one row of a list. A row that is too big or does not have the shape is
// refused, named by whatever of it can still be read, and the rest of the file goes on.
func decodeRow[T any](f *restoreFile, kind string, raw json.RawMessage, v *T) bool {
	reason := ReasonTooLarge
	// Commas and braces bound the values a row can decode into, whatever they are.
	if len(raw) <= maxRestoreDoc && bytes.Count(raw, []byte{','})+bytes.Count(raw, []byte{'{'}) <= maxRestoreValues {
		if string(raw) != "null" && json.Unmarshal(raw, v) == nil {
			return true
		}
		reason = ReasonInvalid
	}
	var head struct {
		UID  any `json:"uid"`
		Name any `json:"name"`
	}
	if len(raw) <= maxRestoreDoc {
		_ = json.Unmarshal(raw, &head)
	}
	uid, _ := head.UID.(string)
	name, _ := head.Name.(string)
	f.res.refuse(kind, uid, name, reason)
	return false
}

// names notes what a reference needs of the catalogue.
func (f *restoreFile) names(ref ExportExerciseRef) {
	f.namesCatalogue = f.namesCatalogue || ref.OedbID != "" || ref.Slug != ""
	if ref.OedbID == "" && ref.Slug == "" && ref.CustomUUID == "" && named(ref.Name) {
		if f.byName == nil {
			f.byName = map[string]bool{}
		}
		f.byName[nameKey(ref.Name)] = true
	}
}

// judgeNames counts a name the file's own exercises do not carry as a catalogue one: without
// the catalogue it would become the account's own for good.
func (f *restoreFile) judgeNames() {
	for _, e := range f.customs {
		delete(f.byName, nameKey(e.Name))
	}
	f.namesCatalogue = f.namesCatalogue || len(f.byName) > 0
}

// add decodes one row of the list key and judges it.
func (f *restoreFile) add(key string, raw json.RawMessage) {
	switch key {
	case "custom_exercises":
		var e ExportCustomExercise
		if decodeRow(f, key, raw, &e) {
			if e.MergedInto != nil {
				f.names(*e.MergedInto)
			}
			f.customs = append(f.customs, e)
		}
	case "tracking_overrides":
		var o ExportTrackingOverride
		if decodeRow(f, key, raw, &o) {
			f.names(o.Exercise)
			f.overrides = append(f.overrides, o)
		}
	case "programs":
		var p ExportProgram
		if decodeRow(f, key, raw, &p) {
			row := identify("program", p.UID, "", p.ID, p.CreatedAt, p.Name, "", raw)
			row.says(p.Name, p.CreatedAt.UTC().Format(sqlTime))
			row.zeroed = zeroProgram(&p)
			row.reason = f.judgeProgram(&p)
			f.programs = append(f.programs, &parsed[ExportProgram]{row, p})
		}
	case "workouts":
		var w ExportWorkout
		if decodeRow(f, key, raw, &w) {
			row := identify("workout", w.UID, "", w.ID, w.CreatedAt, w.Name, "", raw)
			row.says(w.Name, w.StartedAt.UTC().Format(sqlTime))
			row.zeroed = zeroWorkout(&w)
			row.reason = f.judgeWorkout(&w)
			f.workouts = append(f.workouts, &parsed[ExportWorkout]{row, w})
		}
	case "weight_logs":
		var w fileWeight
		if decodeRow(f, key, raw, &w) {
			row := identify("weight", w.UID, w.ClientID, w.ID, w.CreatedAt.Time, w.LoggedOn, "", raw)
			row.says(w.LoggedOn, "")
			if !between(w.Weight, 0, maxRestoreNumber) || w.Weight == 0 || !f.dayOK(w.LoggedOn) || !f.timeOK(w.LoggedAt.Time) {
				row.reason = ReasonInvalid
			}
			f.weights = append(f.weights, &parsed[fileWeight]{row, w})
		}
	case "food_logs", "saved_foods", "own_foods":
		var v fileFood
		if !decodeRow(f, key, raw, &v) {
			return
		}
		kind := map[string]string{"food_logs": "food", "saved_foods": "saved_food", "own_foods": "own_food"}[key]
		row := identify(kind, v.UID, v.ClientID, v.ID, v.CreatedAt.Time, v.Name, v.Brand, raw)
		zeroNegatives(&row.zeroed, &v.Calories, &v.Protein, &v.Carbs, &v.Fat, &v.Fiber, &v.Servings, &v.ServingQuantity)
		ok := v.valid()
		switch key {
		case "food_logs":
			row.says(v.Name+"\x00"+v.Meal, v.LoggedAt.Format(sqlTime))
			ok = ok && utils.NewValidator().Var(v.Meal, "oneof=breakfast lunch dinner snacks") == nil && tzOK(v.TZOffsetMinutes) &&
				f.dayOK(v.LoggedOn) && f.timeOK(v.LoggedAt.Time)
		default:
			row.says(v.Name, v.Brand)
			ok = ok && (key != "own_foods" || f.timeOK(v.UsedAt.Time))
		}
		if !ok {
			row.reason = ReasonInvalid
		}
		list := map[string]*[]*parsed[fileFood]{"food_logs": &f.foods, "saved_foods": &f.saved, "own_foods": &f.own}[key]
		*list = append(*list, &parsed[fileFood]{row, v})
	}
}

func exerciseRowOK(order, rest int, group *int) bool {
	return order >= 0 && order <= maxRestoreCount && rest >= 0 && rest <= maxRestoreNumber && (group == nil || *group >= 1 && *group <= 999)
}

// judgeProgram counts a program's rows and returns why it cannot be written, or "".
func (f *restoreFile) judgeProgram(p *ExportProgram) string {
	lists := fileExercises(p)
	rows := len(p.Days) + len(lists)
	f.exercises += len(lists)
	for _, ex := range lists {
		rows += len(ex.Sets)
		f.sets += len(ex.Sets)
		f.names(ex.Exercise)
	}
	if rows > maxRestoreProgramRows {
		return ReasonTooLarge
	}
	if !named(p.Name) {
		return ReasonInvalid
	}
	for _, d := range p.Days {
		if d.OrderIndex < 0 || d.OrderIndex > maxRestoreCount {
			return ReasonInvalid
		}
	}
	for _, ex := range lists {
		if !exerciseRowOK(ex.OrderIndex, ex.RestSeconds, ex.SupersetGroup) {
			return ReasonInvalid
		}
		for _, st := range ex.Sets {
			sug, reps := 0.0, 0
			if st.SuggestedWeight != nil {
				sug = *st.SuggestedWeight
			}
			if st.SuggestedReps != nil {
				reps = *st.SuggestedReps
			}
			if !allBetween(0, maxRestoreCount, float64(st.SetNumber), float64(st.TargetReps), float64(reps)) ||
				!allBetween(0, maxRestoreNumber, st.TargetWeight, sug, float64(st.TargetDuration), st.TargetDistance) {
				return ReasonInvalid
			}
		}
	}
	return ""
}

// fileExercises is every exercise of a program: each day's, then those of no day.
func fileExercises(p *ExportProgram) []ExportProgramExercise {
	var out []ExportProgramExercise
	for _, d := range p.Days {
		out = append(out, d.Exercises...)
	}
	return append(out, p.Exercises...)
}

// judgeWorkout counts a workout's rows and returns why it cannot be written, or "".
func (f *restoreFile) judgeWorkout(w *ExportWorkout) string {
	sets := 0
	f.exercises += len(w.Exercises)
	for _, ex := range w.Exercises {
		sets += len(ex.Sets)
		f.names(ex.Exercise)
	}
	f.sets += sets
	if len(w.Exercises)+sets > maxRestoreWorkoutRows {
		return ReasonTooLarge
	}
	if !named(w.Name) || w.Duration < 0 || w.Duration > maxRestoreNumber || !f.timeOK(w.StartedAt) || !tzOK(w.TZOffsetMinutes) {
		return ReasonInvalid
	}
	for _, ex := range w.Exercises {
		if !exerciseRowOK(ex.OrderIndex, ex.RestSeconds, ex.SupersetGroup) {
			return ReasonInvalid
		}
		for _, st := range ex.Sets {
			if !allBetween(0, maxRestoreCount, float64(st.SetNumber), float64(st.Reps)) ||
				!allBetween(0, maxRestoreNumber, st.Weight, float64(st.Duration), st.Distance, st.RPE) {
				return ReasonInvalid
			}
		}
	}
	return ""
}

// made is a creation time as CURRENT_TIMESTAMP writes it; a row without a believable one is
// made now.
func (r *restorer) made(t time.Time) string {
	if t.IsZero() || t.Year() < 1900 || t.Year() > r.now.Year()+10 {
		t = r.now
	}
	return t.UTC().Format(sqlTime)
}

// childUID is the file's uid for a row inside a document, or NULL for the database to give one.
func childUID(uid string) any {
	if validUID(uid) {
		return uid
	}
	return nil
}

func clientIDFor(uid string) any {
	if models.ClientIDPattern.MatchString(uid) {
		return uid
	}
	return nil
}

func insertID(tx *sql.Tx, q string, args ...any) (int64, error) {
	res, err := tx.Exec(q, args...)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// shape writes down what a workout or program holds, the same way for the file's and for the
// account's, so the two can be compared.
type shape struct{ strings.Builder }

func (s *shape) head(values ...any) { fmt.Fprintln(s, values...) }

func orNone(v *int) any {
	if v == nil {
		return "-"
	}
	return *v
}

// programLinks maps the ids a file's workouts name a program by to the rows here.
type programLinks struct {
	programs, days       map[string]int64
	oldPrograms, oldDays map[int64]int64
}

// firstWeights reads what a phone's workouts say of the sets its programs hold no weight for: the
// earliest for each set, which the restored program takes.
func (r *restorer) firstWeights(rows []*parsed[ExportWorkout]) {
	r.first = map[string]ExportOffer{}
	for _, row := range rows {
		for _, o := range row.v.Offers {
			held, ok := r.first[o.Set]
			if len(o.From) > 0 && o.Set != "" && o.Weight > 0 && o.Weight <= maxRestoreNumber && (!ok || o.At < held.At) {
				r.first[o.Set] = o
			}
		}
	}
}

func (r *restorer) programs(rows []*parsed[ExportProgram]) error {
	l := &r.program
	l.programs, l.days = map[string]int64{}, map[string]int64{}
	l.oldPrograms, l.oldDays = map[int64]int64{}, map[int64]int64{}
	// Every program here, so a workout may also name one the file does not carry.
	if err := r.each(`SELECT p.id, p.uid, d.id, d.uid FROM programs p LEFT JOIN program_days d ON d.program_id = p.id WHERE p.user_id = ?`,
		func(rows *sql.Rows) error {
			var pid int64
			var did sql.NullInt64
			var puid, duid sql.NullString
			if err := rows.Scan(&pid, &puid, &did, &duid); err != nil {
				return err
			}
			l.programs[puid.String] = pid
			if duid.Valid {
				l.days[duid.String] = did.Int64
			}
			return nil
		}, r.uid); err != nil {
		return err
	}
	link := func(i int, id int64) {
		l.programs[rows[i].uid] = id
		if old := rows[i].v.ID; old != 0 {
			l.oldPrograms[old] = id
		}
	}
	return r.merge(merging{
		kind:      "programs",
		agree:     func(sameLabel, _, same bool) bool { return sameLabel || same },
		byNatural: func(i int) bool { return !rows[i].v.CreatedAt.IsZero() },
		want:      func(i int) (string, error) { return r.fileProgramShape(&rows[i].v) },
		got:       r.heldProgramShape,
		found: func(i int, id int64) error {
			link(i, id)
			return r.linkDays(&rows[i].v, id)
		},
		add: func(i int, uid string) (int64, string, error) {
			p := &rows[i].v
			var exercises []int64
			for _, ex := range fileExercises(p) {
				var types []ExportSet
				for _, st := range ex.Sets {
					types = append(types, ExportSet{Reps: st.TargetReps, Duration: st.TargetDuration, Distance: st.TargetDistance})
				}
				id, reason, err := r.exercise(ex.Exercise, types)
				if err != nil || reason != "" {
					return 0, reason, err
				}
				exercises = append(exercises, id)
			}
			id, err := r.insertProgram(p, uid, exercises)
			if err == nil {
				link(i, id)
			}
			return id, "", err
		},
	}, infos(rows))
}

func (r *restorer) fileProgramShape(p *ExportProgram) (string, error) {
	var s shape
	s.head(p.Notes)
	list := func(exercises []ExportProgramExercise) error {
		for _, ex := range exercises {
			id, err := r.lookupExercise(ex.Exercise)
			if err != nil {
				return err
			}
			s.head("exercise", id, ex.Notes, orNone(ex.SupersetGroup))
			for _, st := range ex.Sets {
				s.head("set", st.TargetReps, st.TargetWeight, st.TargetDuration, st.TargetDistance)
			}
		}
		return nil
	}
	for _, d := range p.Days {
		s.head("day", d.Name, d.IsRestDay)
		if err := list(d.Exercises); err != nil {
			return "", err
		}
	}
	s.head("no day")
	return s.String(), list(p.Exercises)
}

func (r *restorer) heldProgramShape(id int64) (string, error) {
	var s shape
	var notes string
	if err := r.tx.QueryRow(`SELECT notes FROM programs WHERE id = ?`, id).Scan(&notes); err != nil {
		return "", err
	}
	s.head(notes)
	type day struct {
		id   int64
		name string
		rest bool
	}
	var days []day
	if err := r.each(`SELECT id, name, is_rest_day FROM program_days WHERE program_id = ? AND removed_at IS NULL ORDER BY order_index, id`,
		func(rows *sql.Rows) error {
			var d day
			if err := rows.Scan(&d.id, &d.name, &d.rest); err != nil {
				return err
			}
			days = append(days, d)
			return nil
		}, id); err != nil {
		return "", err
	}
	list := func(where string, arg int64) error {
		last := int64(0)
		return r.each(`SELECT pe.id, pe.exercise_id, pe.notes, pe.superset_group, ps.target_reps, ps.target_weight, ps.target_duration, ps.target_distance
			FROM program_exercises pe LEFT JOIN program_sets ps ON ps.program_exercise_id = pe.id
			WHERE `+where+` AND `+liveProgramExercise+` ORDER BY pe.order_index, pe.id, ps.set_number, ps.id`,
			func(rows *sql.Rows) error {
				var pe, ex int64
				var notes string
				var group, reps, dur sql.NullInt64
				var weight, dist sql.NullFloat64
				if err := rows.Scan(&pe, &ex, &notes, &group, &reps, &weight, &dur, &dist); err != nil {
					return err
				}
				if pe != last {
					last = pe
					s.head("exercise", ex, notes, orNone(nullIntPtr(group)))
				}
				if reps.Valid {
					s.head("set", reps.Int64, weight.Float64, dur.Int64, dist.Float64)
				}
				return nil
			}, arg)
	}
	for _, d := range days {
		s.head("day", d.name, d.rest)
		if err := list("pe.program_day_id = ?", d.id); err != nil {
			return "", err
		}
	}
	s.head("no day")
	return s.String(), list("pe.program_day_id IS NULL AND pe.program_id = ?", id)
}

// linkDays maps the days of a program the account already has: by uid, else by place and name.
// A day whose uid is unknown here (added by a file from before uids) needs a name to go by.
func (r *restorer) linkDays(p *ExportProgram, id int64) error {
	type place struct {
		order int
		name  string
	}
	at := map[place]int64{}
	if err := r.each(`SELECT id, order_index, name FROM program_days WHERE program_id = ? AND removed_at IS NULL`, func(rows *sql.Rows) error {
		var day int64
		var p place
		if err := rows.Scan(&day, &p.order, &p.name); err != nil {
			return err
		}
		at[p] = day
		return nil
	}, id); err != nil {
		return err
	}
	for _, d := range p.Days {
		day := r.program.days[d.UID]
		if day == 0 && (d.UID == "" || d.Name != "") {
			day = at[place{d.OrderIndex, d.Name}]
			if day != 0 && d.UID != "" {
				r.program.days[d.UID] = day
			}
		}
		if day != 0 && d.ID != 0 {
			r.program.oldDays[d.ID] = day
		}
	}
	return nil
}

func (r *restorer) insertProgram(p *ExportProgram, uid string, exercises []int64) (int64, error) {
	pid, err := insertID(r.tx, `INSERT INTO programs (user_id, name, notes, created_at, client_id, uid, starter) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		r.uid, p.Name, p.Notes, r.made(p.CreatedAt), clientIDFor(uid), uid, p.Starter)
	if err != nil {
		return 0, err
	}
	next := 0
	insert := func(day any, list []ExportProgramExercise) error {
		for _, ex := range list {
			peID, err := insertID(r.tx, `INSERT INTO program_exercises (program_id, program_day_id, exercise_id, order_index, notes, rest_seconds, superset_group, uid)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, pid, day, exercises[next], ex.OrderIndex, ex.Notes, ex.RestSeconds, ex.SupersetGroup, childUID(ex.UID))
			if err != nil {
				return err
			}
			next++
			for _, st := range ex.Sets {
				if o, ok := r.first[st.UID]; ok && st.TargetWeight <= 0 && !st.WeightCleared {
					st.TargetWeight = o.Weight
					if st.TargetReps <= 0 && o.Reps > 0 && o.Reps <= maxRestoreNumber {
						st.TargetReps = o.Reps
					}
				}
				if _, err := r.tx.Exec(`INSERT INTO program_sets (program_exercise_id, set_number, target_reps, target_weight, suggested_weight,
					suggested_reps, suggested_is_pr, target_duration, target_distance, uid, weight_cleared) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					peID, st.SetNumber, st.TargetReps, st.TargetWeight, st.SuggestedWeight, st.SuggestedReps, st.SuggestedIsPR,
					st.TargetDuration, st.TargetDistance, childUID(st.UID), st.WeightCleared); err != nil {
					return err
				}
			}
		}
		return nil
	}
	for _, d := range p.Days {
		did, err := insertID(r.tx, `INSERT INTO program_days (program_id, order_index, is_rest_day, name, uid) VALUES (?, ?, ?, ?, ?)`,
			pid, d.OrderIndex, d.IsRestDay, d.Name, childUID(d.UID))
		if err != nil {
			return 0, err
		}
		if d.UID != "" {
			r.program.days[d.UID] = did
		}
		if d.ID != 0 {
			r.program.oldDays[d.ID] = did
		}
		if err := insert(did, d.Exercises); err != nil {
			return 0, err
		}
	}
	return pid, insert(nil, p.Exercises)
}

// link finds the program and day a workout was logged under. A file from before uids names
// them by the numbers of its own programs.
func (l *programLinks) link(w *ExportWorkout) (program, day *int64, dropped bool) {
	var pid, did int64
	var ok bool
	if w.ProgramUID != "" {
		pid, ok = l.programs[w.ProgramUID]
	} else if w.ProgramID != nil {
		pid, ok = l.oldPrograms[*w.ProgramID]
	}
	if !ok {
		return nil, nil, w.ProgramDayDropped
	}
	named := w.ProgramDayUID != ""
	if named {
		did, ok = l.days[w.ProgramDayUID]
	} else if w.ProgramUID == "" && w.ProgramDayID != nil {
		named = true
		did, ok = l.oldDays[*w.ProgramDayID]
	} else {
		ok = false
	}
	if !ok {
		return &pid, nil, w.ProgramDayDropped || named
	}
	return &pid, &did, w.ProgramDayDropped
}

// covered finds the days a workout stood for, as link finds its own.
func (l *programLinks) covered(w *ExportWorkout) string {
	var ids []int64
	if len(w.CoveredDayUIDs) > 0 {
		for _, uid := range w.CoveredDayUIDs {
			if id, ok := l.days[uid]; ok {
				ids = append(ids, id)
			}
		}
	} else if w.ProgramUID == "" {
		for _, old := range w.CoveredDayIDs {
			if id, ok := l.oldDays[old]; ok {
				ids = append(ids, id)
			}
		}
	}
	return writeCovered(ids)
}

func (r *restorer) workouts(rows []*parsed[ExportWorkout]) error {
	insertSet, err := r.tx.Prepare(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight, duration, distance, rpe, is_warmup, uid)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
	if err != nil {
		return err
	}
	defer insertSet.Close()
	return r.merge(merging{
		kind: "workouts",
		// Renamed is still the same workout, and so is one edited, but not both at once.
		agree:     func(sameLabel, sameAt, same bool) bool { return sameAt && (sameLabel || same) },
		byNatural: func(int) bool { return true },
		want:      func(i int) (string, error) { return r.fileWorkoutShape(&rows[i].v) },
		got:       r.heldWorkoutShape,
		add: func(i int, uid string) (int64, string, error) {
			w := &rows[i].v
			var exercises []int64
			for _, ex := range w.Exercises {
				id, reason, err := r.exercise(ex.Exercise, ex.Sets)
				if err != nil || reason != "" {
					return 0, reason, err
				}
				exercises = append(exercises, id)
			}
			program, day, dropped := r.program.link(w)
			wid, err := insertID(r.tx, `INSERT INTO workouts (user_id, name, notes, duration, started_at, tz_offset_minutes, created_at,
				program_id, program_day_id, program_day_dropped, covered_day_ids, client_id, uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				r.uid, w.Name, w.Notes, w.Duration, w.StartedAt.UTC(), w.TZOffsetMinutes, r.made(w.CreatedAt),
				program, day, dropped, r.program.covered(w), clientIDFor(uid), uid)
			if err != nil {
				return 0, "", err
			}
			for j, ex := range w.Exercises {
				weID, err := insertID(r.tx, `INSERT INTO workout_exercises (workout_id, exercise_id, order_index, notes, rest_seconds, superset_group, uid)
					VALUES (?, ?, ?, ?, ?, ?, ?)`, wid, exercises[j], ex.OrderIndex, ex.Notes, ex.RestSeconds, ex.SupersetGroup, childUID(ex.UID))
				if err != nil {
					return 0, "", err
				}
				for _, st := range ex.Sets {
					if _, err := insertSet.Exec(weID, st.SetNumber, st.Reps, st.Weight, st.Duration, st.Distance, st.RPE, st.IsWarmup, childUID(st.UID)); err != nil {
						return 0, "", err
					}
				}
			}
			return wid, "", nil
		},
	}, infos(rows))
}

func (r *restorer) fileWorkoutShape(w *ExportWorkout) (string, error) {
	var s shape
	s.head(w.Notes, w.Duration, orNone(w.TZOffsetMinutes))
	for _, ex := range w.Exercises {
		id, err := r.lookupExercise(ex.Exercise)
		if err != nil {
			return "", err
		}
		s.head("exercise", id, ex.Notes, orNone(ex.SupersetGroup))
		for _, st := range ex.Sets {
			s.head("set", st.Reps, st.Weight, st.Duration, st.Distance, st.RPE, st.IsWarmup)
		}
	}
	return s.String(), nil
}

func (r *restorer) heldWorkoutShape(id int64) (string, error) {
	var s shape
	var notes string
	var duration int
	var tz sql.NullInt64
	if err := r.tx.QueryRow(`SELECT notes, duration, tz_offset_minutes FROM workouts WHERE id = ?`, id).Scan(&notes, &duration, &tz); err != nil {
		return "", err
	}
	s.head(notes, duration, orNone(nullIntPtr(tz)))
	last := int64(0)
	err := r.each(`SELECT we.id, we.exercise_id, we.notes, we.superset_group, st.reps, st.weight, st.duration, st.distance, st.rpe, st.is_warmup
		FROM workout_exercises we LEFT JOIN sets st ON st.workout_exercise_id = we.id
		WHERE we.workout_id = ? ORDER BY we.order_index, we.id, st.set_number, st.id`,
		func(rows *sql.Rows) error {
			var we, ex int64
			var notes string
			var group, reps, dur, warm sql.NullInt64
			var weight, dist, rpe sql.NullFloat64
			if err := rows.Scan(&we, &ex, &notes, &group, &reps, &weight, &dur, &dist, &rpe, &warm); err != nil {
				return err
			}
			if we != last {
				last = we
				s.head("exercise", ex, notes, orNone(nullIntPtr(group)))
			}
			if reps.Valid {
				s.head("set", reps.Int64, weight.Float64, dur.Int64, dist.Float64, rpe.Float64, warm.Int64 != 0)
			}
			return nil
		}, id)
	return s.String(), err
}

// fileTime reads a time of the flat tables, which are written by column: RFC3339, or the
// database's own text for a value it could not read as a time.
type fileTime struct{ time.Time }

func (t *fileTime) UnmarshalJSON(b []byte) error {
	var s string
	if err := json.Unmarshal(b, &s); err != nil {
		return err
	}
	for _, layout := range []string{time.RFC3339Nano, sqlTime, "2006-01-02"} {
		if v, err := time.Parse(layout, s); err == nil {
			t.Time = v.UTC()
			return nil
		}
	}
	// Left zero, which each reader of a time that matters refuses.
	return nil
}

type fileWeight struct {
	ID        int64    `json:"id"`
	UID       string   `json:"uid"`
	ClientID  string   `json:"client_id"`
	Weight    float64  `json:"weight"`
	Notes     string   `json:"notes"`
	LoggedAt  fileTime `json:"logged_at"`
	LoggedOn  string   `json:"logged_on"`
	CreatedAt fileTime `json:"created_at"`
}

// columns writes down the columns q reads of one row, as said writes down a file row's.
func (r *restorer) columns(q string, n int, id int64) (string, error) {
	values, into := make([]any, n), make([]any, n)
	for i := range values {
		into[i] = &values[i]
	}
	if err := r.tx.QueryRow(q, id).Scan(into...); err != nil {
		return "", err
	}
	return said(values...), nil
}

// said writes values so that a number reads the same however SQLite typed it.
func said(values ...any) string {
	for i, v := range values {
		if n, ok := v.(int64); ok {
			values[i] = float64(n)
		}
	}
	return fmt.Sprintf("%#v", values)
}

func (r *restorer) weights(rows []*parsed[fileWeight]) error {
	return r.merge(merging{
		// One weigh-in a day: the one here stays.
		kind: "weight_logs", taken: ReasonDayTaken,
		want: func(i int) (string, error) { return said(rows[i].v.Weight, rows[i].v.Notes), nil },
		got: func(id int64) (string, error) {
			return r.columns(`SELECT weight, notes FROM weight_logs WHERE id = ?`, 2, id)
		},
		add: func(i int, uid string) (int64, string, error) {
			w := &rows[i].v
			id, err := insertID(r.tx, `INSERT INTO weight_logs (user_id, weight, notes, logged_at, logged_on, created_at, client_id, uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				r.uid, w.Weight, w.Notes, w.LoggedAt.Time, w.LoggedOn, r.made(w.CreatedAt.Time), clientIDFor(uid), uid)
			return id, "", err
		},
	}, infos(rows))
}

// fileFood is a diary entry, a favourite or an own food: the columns they share and their own.
type fileFood struct {
	ID              int64    `json:"id"`
	UID             string   `json:"uid"`
	ClientID        string   `json:"client_id"`
	Name            string   `json:"name"`
	Brand           string   `json:"brand"`
	Meal            string   `json:"meal"`
	Calories        float64  `json:"calories"`
	Protein         float64  `json:"protein"`
	Carbs           float64  `json:"carbs"`
	Fat             float64  `json:"fat"`
	Fiber           float64  `json:"fiber"`
	Servings        float64  `json:"servings"`
	ServingSize     string   `json:"serving_size"`
	ServingQuantity float64  `json:"serving_quantity"`
	ServingUnit     string   `json:"serving_unit"`
	Barcode         string   `json:"barcode"`
	ImageURL        string   `json:"image_url"`
	LoggedAt        fileTime `json:"logged_at"`
	LoggedOn        string   `json:"logged_on"`
	TZOffsetMinutes *int     `json:"tz_offset_minutes"`
	CreatedAt       fileTime `json:"created_at"`
	UsedAt          fileTime `json:"used_at"`
}

func (f *fileFood) valid() bool {
	return named(f.Name) && allBetween(0, maxRestoreNumber, f.Calories, f.Protein, f.Carbs, f.Fat, f.Fiber, f.ServingQuantity, f.Servings)
}

// foodRows merges one of the three food lists.
func (r *restorer) foodRows(m merging, rows []*parsed[fileFood], insert func(f *fileFood, uid string) (int64, error)) error {
	m.add = func(i int, uid string) (int64, string, error) {
		id, err := insert(&rows[i].v, uid)
		// The account holds one favourite and one own food a name and brand.
		if err != nil && utils.IsUniqueViolation(err) {
			return 0, ReasonNameTaken, nil
		}
		return id, "", err
	}
	return r.merge(m, infos(rows))
}

func (r *restorer) foods(rows []*parsed[fileFood]) error {
	return r.foodRows(merging{
		kind:  "food_logs",
		agree: func(_, sameAt, _ bool) bool { return sameAt },
		// Two alike at one second are only taken for one when the file has no uid to tell them
		// apart by.
		byNatural: func(i int) bool { return !rows[i].own },
		want: func(i int) (string, error) {
			f := &rows[i].v
			return said(f.Brand, f.Calories, f.Protein, f.Carbs, f.Fat, f.Fiber, f.Servings, f.ServingSize, f.LoggedOn), nil
		},
		got: func(id int64) (string, error) {
			return r.columns(`SELECT brand, calories, protein, carbs, fat, fiber, servings, serving_size, logged_on FROM food_logs WHERE id = ?`, 9, id)
		},
	}, rows, func(f *fileFood, uid string) (int64, error) {
		return insertID(r.tx, `INSERT INTO food_logs (user_id, name, brand, meal, calories, protein, carbs, fat, fiber, servings, serving_size,
			serving_quantity, serving_unit, barcode, image_url, logged_at, logged_on, tz_offset_minutes, created_at, client_id, uid)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			r.uid, f.Name, f.Brand, f.Meal, f.Calories, f.Protein, f.Carbs, f.Fat, f.Fiber, f.Servings, f.ServingSize,
			f.ServingQuantity, f.ServingUnit, f.Barcode, f.ImageURL, f.LoggedAt.Time, f.LoggedOn, f.TZOffsetMinutes, r.made(f.CreatedAt.Time),
			clientIDFor(uid), uid)
	})
}

func (r *restorer) savedFoods(rows []*parsed[fileFood]) error {
	return r.foodRows(merging{
		kind: "saved_foods", taken: ReasonNameTaken,
		want: func(i int) (string, error) {
			f := &rows[i].v
			return said(f.Calories, f.Protein, f.Carbs, f.Fat, f.Fiber, f.ServingSize, f.Barcode), nil
		},
		got: func(id int64) (string, error) {
			return r.columns(`SELECT calories, protein, carbs, fat, fiber, serving_size, barcode FROM saved_foods WHERE id = ?`, 7, id)
		},
	}, rows, func(f *fileFood, uid string) (int64, error) {
		return insertID(r.tx, `INSERT INTO saved_foods (user_id, name, brand, calories, protein, carbs, fat, fiber, serving_size,
			serving_quantity, serving_unit, barcode, created_at, uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			r.uid, f.Name, f.Brand, f.Calories, f.Protein, f.Carbs, f.Fat, f.Fiber, f.ServingSize,
			f.ServingQuantity, f.ServingUnit, f.Barcode, r.made(f.CreatedAt.Time), uid)
	})
}

func (r *restorer) ownFoods(rows []*parsed[fileFood]) error {
	return r.foodRows(merging{
		kind: "own_foods", taken: ReasonNameTaken,
		want: func(i int) (string, error) {
			f := &rows[i].v
			return said(f.Calories, f.Protein, f.Carbs, f.Fat, f.Fiber, f.Servings, f.ServingSize), nil
		},
		got: func(id int64) (string, error) {
			return r.columns(`SELECT calories, protein, carbs, fat, fiber, servings, serving_size FROM own_foods WHERE id = ?`, 7, id)
		},
	}, rows, func(f *fileFood, uid string) (int64, error) {
		return insertID(r.tx, `INSERT INTO own_foods (user_id, name, brand, calories, protein, carbs, fat, fiber, servings, serving_size,
			serving_quantity, serving_unit, used_at, uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			r.uid, f.Name, f.Brand, f.Calories, f.Protein, f.Carbs, f.Fat, f.Fiber, f.Servings, f.ServingSize,
			f.ServingQuantity, f.ServingUnit, f.UsedAt.Time, uid)
	})
}
