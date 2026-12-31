package controllers

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/importer"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// MaxImportBytes bounds the uploaded file; routes.go raises the body cap to match.
const MaxImportBytes = 20 << 20

// ImportBodyLimit is the request cap: the file plus room for the form's other parts, so a file
// at the limit is refused by the file check with its own code rather than by the body cap.
const ImportBodyLimit = MaxImportBytes + 1<<20

// importOptions is the JSON in the multipart field "options". Every field is optional.
type importOptions struct {
	// Unit is "kg" or "lb"; read only when the file's own headers do not name one.
	Unit string `json:"unit"`
	// DistanceUnit is "km" or "mi"; read only when the file's Distance column names no unit.
	DistanceUnit string `json:"distance_unit"`
	// Timezone is the IANA zone the file's clock times were written in; default the account's.
	Timezone string `json:"timezone"`
	// Mapping answers a source exercise name with an exercise id, or {"new": {...}} to create one.
	Mapping map[string]json.RawMessage `json:"mapping"`
	// DateOrder is "dmy" or "mdy", read only when the file's slash dates fit both.
	DateOrder string `json:"date_order"`
}

type newExerciseChoice struct {
	MuscleGroup string `json:"muscle_group"`
	Category    string `json:"category"`
	Equipment   string `json:"equipment"`
	// TrackingType is optional: left out, a new exercise takes the type the file names for it
	// (a Lyftr export does), else its category's default.
	TrackingType string `json:"tracking_type"`
}

// choice is one resolved mapping entry: exactly one of id or create is set.
type choice struct {
	id     int64
	create *newExerciseChoice
}

type importPlan struct {
	file    *importer.File
	opts    importOptions
	unit    string
	choices map[string]choice
}

func (h *Handler) readImport(c *gin.Context) (*importer.File, importOptions, bool) {
	var opts importOptions
	if err := c.Request.ParseMultipartForm(1 << 20); err != nil {
		if errors.Is(err, http.ErrNotMultipart) || errors.Is(err, http.ErrMissingBoundary) {
			utils.Fail(c, utils.CodeImportNoFile, nil)
			return nil, opts, false
		}
		importReadFailure(c, err)
		return nil, opts, false
	}
	file, _, err := c.Request.FormFile("file")
	if err != nil {
		utils.Fail(c, utils.CodeImportNoFile, nil)
		return nil, opts, false
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, MaxImportBytes+1))
	if err != nil {
		importReadFailure(c, err)
		return nil, opts, false
	}
	if len(data) > MaxImportBytes {
		utils.Fail(c, utils.CodeImportTooLarge, nil)
		return nil, opts, false
	}
	if raw := c.Request.FormValue("options"); strings.TrimSpace(raw) != "" {
		dec := json.NewDecoder(strings.NewReader(raw))
		if err := dec.Decode(&opts); err != nil {
			utils.Fail(c, utils.CodeImportOptionsInvalid, nil)
			return nil, opts, false
		}
	}
	if opts.DateOrder != "" && opts.DateOrder != importer.OrderDMY && opts.DateOrder != importer.OrderMDY {
		utils.Fail(c, utils.CodeImportOptionsInvalid, nil)
		return nil, opts, false
	}
	parsed, err := importer.ParseWithOrderAt(data, opts.DateOrder, time.Now())
	switch {
	case errors.Is(err, importer.ErrEmptyFile):
		utils.Fail(c, utils.CodeImportEmpty, nil)
		return nil, opts, false
	case errors.Is(err, importer.ErrTooComplex):
		utils.Fail(c, utils.CodeImportTooComplex, nil)
		return nil, opts, false
	case errors.Is(err, importer.ErrDateOrderConflict):
		utils.Fail(c, utils.CodeImportDateOrderConflict, nil)
		return nil, opts, false
	case err != nil:
		utils.Fail(c, utils.CodeImportUnknownFormat, nil)
		return nil, opts, false
	}
	if opts.Timezone != "" {
		if _, err := ParseLocation(opts.Timezone); err != nil {
			utils.Fail(c, utils.CodeUnknownTimezone, map[string]any{"timezone": opts.Timezone})
			return nil, opts, false
		}
	}
	return parsed, opts, true
}

// importReadFailure answers a request body that could not be read: over the cap is the
// file being too large, anything else is the usual body failure.
func importReadFailure(c *gin.Context, err error) {
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		utils.Fail(c, utils.CodeImportTooLarge, nil)
		return
	}
	utils.BindError(c, err)
}

// weightUnit is the unit the file's weights are in: its own headers first, then what the
// client sent. "" means nobody has said.
func weightUnit(f *importer.File, opts importOptions) (string, bool) {
	if f.Unit != "" {
		return f.Unit, true
	}
	switch strings.ToLower(strings.TrimSpace(opts.Unit)) {
	case "":
		return "", true
	case "kg":
		return "kg", true
	case "lb", "lbs":
		return "lb", true
	}
	return "", false
}

// distanceUnit is the unit unnamed Distance values are in: the file's own header first,
// then what the client sent. "" means nobody has said. A file with no Distance column
// needs none.
func distanceUnit(f *importer.File, opts importOptions) (string, bool) {
	if !f.NeedsDistanceUnit {
		return f.DistanceUnit, true
	}
	switch strings.ToLower(strings.TrimSpace(opts.DistanceUnit)) {
	case "":
		return "", true
	case "km":
		return "km", true
	case "mi", "miles":
		return "mi", true
	}
	return "", false
}

func (h *Handler) PreviewImport(c *gin.Context) {
	uid := middleware.UserID(c)
	f, opts, ok := h.readImport(c)
	if !ok {
		return
	}
	unit, ok := weightUnit(f, opts)
	if !ok {
		utils.Fail(c, utils.CodeImportOptionsInvalid, nil)
		return
	}
	distUnit, ok := distanceUnit(f, opts)
	if !ok {
		utils.Fail(c, utils.CodeImportOptionsInvalid, nil)
		return
	}
	if distUnit != "" {
		importer.ScaleDistance(f, distUnit)
	}
	cands, err := h.s.Exercise.ImportCandidates(uid)
	if utils.DBError(c, err) {
		return
	}
	m := importer.NewMatcher(cands)

	type previewExercise struct {
		SourceName  string                `json:"source_name"`
		Count       int                   `json:"count"`
		Workouts    int                   `json:"workouts"`
		Match       *importer.Match       `json:"match"`
		Suggestions []importer.Suggestion `json:"suggestions"`
		NewGuess    *importer.Guess       `json:"new_guess"`
	}
	var list []*previewExercise
	index := map[string]*previewExercise{}
	heldNow, err := h.s.Workout.HeldWorkouts(uid)
	if utils.DBError(c, err) {
		return
	}
	sets, dupes := 0, 0
	first, last := time.Time{}, time.Time{}
	perMonth := map[string]int{}
	for _, w := range f.Workouts {
		sets += w.SetCount()
		perMonth[w.Wall.Format("2006-01")]++
		req, err := h.workoutRequest(uid, w, unit, opts.Timezone, nil)
		if err != nil {
			utils.Fail(c, utils.CodeUnknownTimezone, map[string]any{"timezone": opts.Timezone})
			return
		}
		if heldNow.Holds(req, w.Key(f.Format), w.Wall) {
			dupes++
		}
		if first.IsZero() || w.Wall.Before(first) {
			first = w.Wall
		}
		if w.Wall.After(last) {
			last = w.Wall
		}
		seen := map[string]bool{}
		for _, e := range w.Exercises {
			p := index[e.Name]
			if p == nil {
				p = &previewExercise{SourceName: e.Name, Suggestions: []importer.Suggestion{}}
				if hit, ok := m.Find(e.Name); ok {
					p.Match = &hit
				} else {
					p.Suggestions = m.Suggest(e.Name)
					g := importer.GuessNew(e.Name)
					p.NewGuess = &g
				}
				index[e.Name] = p
				list = append(list, p)
			}
			p.Count += len(e.Sets)
			if !seen[e.Name] {
				seen[e.Name] = true
				p.Workouts++
			}
		}
	}
	if list == nil {
		list = []*previewExercise{}
	}
	warnings := f.Warnings
	if warnings == nil {
		warnings = importer.Warnings{}
	}
	utils.OK(c, gin.H{
		"format":              f.Format,
		"unit":                unit,
		"needs_unit":          unit == "",
		"distance_unit":       distUnit,
		"needs_distance_unit": distUnit == "" && f.NeedsDistanceUnit,
		"needs_date_order":    f.NeedsDateOrder,
		"workouts":            len(f.Workouts),
		"sets":                sets,
		"first_date":          first.Format("2006-01-02"),
		"last_date":           last.Format("2006-01-02"),
		"already_imported":    dupes,
		"months":              monthSeries(perMonth, first, last),
		"exercises":           list,
		"warnings":            warnings,
	})
}

const maxSeriesMonths = 240

type monthCount struct {
	Month    string `json:"month"`
	Workouts int    `json:"workouts"`
}

// monthSeries lists every month from first to last as YYYY-MM with its workout count, months with
// none as 0, so a client draws the strip without handling gaps. The months are the file's own
// wall-clock ones, the same source as first_date. An empty file has none, and so does one spanning
// more than maxSeriesMonths (a stray 1900 row): a strip that long says nothing.
func monthSeries(counts map[string]int, first, last time.Time) []monthCount {
	out := []monthCount{}
	if first.IsZero() {
		return out
	}
	end := time.Date(last.Year(), last.Month(), 1, 0, 0, 0, 0, time.UTC)
	start := time.Date(first.Year(), first.Month(), 1, 0, 0, 0, 0, time.UTC)
	if (end.Year()-start.Year())*12+int(end.Month())-int(start.Month())+1 > maxSeriesMonths {
		return out
	}
	for m := start; !m.After(end); m = m.AddDate(0, 1, 0) {
		key := m.Format("2006-01")
		out = append(out, monthCount{Month: key, Workouts: counts[key]})
	}
	return out
}

// readMapping turns the mapping JSON into choices, refusing malformed entries.
func readMapping(raw map[string]json.RawMessage) (map[string]choice, bool) {
	out := make(map[string]choice, len(raw))
	for name, v := range raw {
		v = bytes.TrimSpace(v)
		var ch choice
		if len(v) > 0 && v[0] == '{' {
			var obj struct {
				New *newExerciseChoice `json:"new"`
			}
			if err := json.Unmarshal(v, &obj); err != nil || obj.New == nil {
				return nil, false
			}
			ch.create = obj.New
		} else {
			var f float64
			if err := json.Unmarshal(v, &f); err != nil || f < 1 || f != math.Trunc(f) || f > 1<<53 {
				return nil, false
			}
			ch.id = int64(f)
		}
		out[name] = ch
	}
	return out, true
}

func (h *Handler) ImportWorkouts(c *gin.Context) {
	uid := middleware.UserID(c)
	f, opts, ok := h.readImport(c)
	if !ok {
		return
	}
	unit, ok := weightUnit(f, opts)
	if !ok {
		utils.Fail(c, utils.CodeImportOptionsInvalid, nil)
		return
	}
	if unit == "" {
		utils.Fail(c, utils.CodeImportUnitRequired, nil)
		return
	}
	distUnit, ok := distanceUnit(f, opts)
	if !ok {
		utils.Fail(c, utils.CodeImportOptionsInvalid, nil)
		return
	}
	if f.NeedsDistanceUnit && distUnit == "" {
		utils.Fail(c, utils.CodeImportDistanceUnitRequired, nil)
		return
	}
	if distUnit != "" {
		importer.ScaleDistance(f, distUnit)
	}
	if f.NeedsDateOrder {
		utils.Fail(c, utils.CodeImportDateOrderRequired, nil)
		return
	}
	mapped, ok := readMapping(opts.Mapping)
	if !ok {
		utils.Fail(c, utils.CodeImportOptionsInvalid, nil)
		return
	}
	cands, err := h.s.Exercise.ImportCandidates(uid)
	if utils.DBError(c, err) {
		return
	}
	m := importer.NewMatcher(cands)

	// Decide every source name before anything is written: a name nobody answered refuses
	// the whole import rather than quietly dropping its sets.
	resolved := map[string]choice{}
	var unresolved []string
	var mappedIDs []int64
	for _, w := range f.Workouts {
		for _, e := range w.Exercises {
			if _, done := resolved[e.Name]; done {
				continue
			}
			if ch, ok := mapped[e.Name]; ok {
				resolved[e.Name] = ch
				if ch.create == nil {
					mappedIDs = append(mappedIDs, ch.id)
				}
			} else if hit, ok := m.Find(e.Name); ok {
				resolved[e.Name] = choice{id: hit.ID}
			} else {
				resolved[e.Name] = choice{}
				unresolved = append(unresolved, e.Name)
			}
		}
	}
	if len(unresolved) > 0 {
		utils.Fail(c, utils.CodeImportUnmapped, map[string]any{"count": len(unresolved), "example": unresolved[0]})
		return
	}
	targets, err := h.s.Exercise.ResolveImportTargets(uid, mappedIDs)
	if errors.Is(err, stores.ErrExerciseNotVisible) {
		utils.Fail(c, utils.CodeUnknownExercises, nil)
		return
	}
	if utils.DBError(c, err) {
		return
	}
	fileTracking := map[string]string{}
	for _, w := range f.Workouts {
		for _, e := range w.Exercises {
			if fileTracking[e.Name] == "" && stores.ValidTrackingType(e.TrackingType) {
				fileTracking[e.Name] = e.TrackingType
			}
		}
	}
	for name, ch := range resolved {
		if ch.create == nil {
			if to, ok := targets[ch.id]; ok {
				resolved[name] = choice{id: to}
			}
			continue
		}
		if ch.create.TrackingType == "" {
			made := *ch.create
			made.TrackingType = fileTracking[name]
			ch.create = &made
			resolved[name] = ch
		}
		if err := stores.CheckCustomTaxonomy(customRequest(name, *ch.create)); customExerciseFailure(c, err, name) {
			return
		}
	}

	created := 0
	ids := map[string]int64{}
	for _, w := range f.Workouts {
		for _, e := range w.Exercises {
			if _, done := ids[e.Name]; done {
				continue
			}
			ch := resolved[e.Name]
			if ch.create == nil {
				ids[e.Name] = ch.id
				continue
			}
			id, made, err := h.importCustom(uid, e.Name, *ch.create)
			if customExerciseFailure(c, err, e.Name) {
				return
			}
			ids[e.Name] = id
			if made {
				created++
			}
		}
	}

	heldNow, err := h.s.Workout.HeldWorkouts(uid)
	if utils.DBError(c, err) {
		return
	}
	warnings := f.Warnings
	imported, skipped := 0, 0
	for _, w := range f.Workouts {
		key := w.Key(f.Format)
		if heldNow.HasKey(key) {
			skipped++
			continue
		}
		if w.SetCount() > models.MaxWorkoutSets {
			heldNow.MarkKey(key)
			warnings.Add(importer.WarnWorkoutTooLarge, w.Title+" "+w.Wall.Format("2006-01-02"))
			continue
		}
		req, err := h.workoutRequest(uid, w, unit, opts.Timezone, ids)
		if err != nil {
			utils.Fail(c, utils.CodeUnknownTimezone, map[string]any{"timezone": opts.Timezone})
			return
		}
		made, err := h.s.Workout.ImportWorkout(uid, req, key, w.Wall, heldNow)
		if utils.IsForeignKeyViolation(err) {
			utils.Fail(c, utils.CodeUnknownExercises, nil)
			return
		}
		if utils.DBError(c, err) {
			return
		}
		if made {
			imported++
		} else {
			skipped++
		}
	}
	if warnings == nil {
		warnings = importer.Warnings{}
	}
	utils.OK(c, gin.H{
		"imported":           imported,
		"skipped_duplicates": skipped,
		"created_exercises":  created,
		"warnings":           warnings,
	})
}

func customRequest(name string, n newExerciseChoice) models.CreateExerciseRequest {
	r := []rune(strings.TrimSpace(name))
	if len(r) > 100 {
		r = r[:100]
	}
	return models.CreateExerciseRequest{Name: string(r), MuscleGroup: n.MuscleGroup, Category: n.Category, Equipment: n.Equipment, TrackingType: n.TrackingType}
}

// importCustom makes the custom exercise a source name asks for, or reuses the caller's own
// of that name.
func (h *Handler) importCustom(uid int64, name string, n newExerciseChoice) (id int64, made bool, err error) {
	req := customRequest(name, n)
	e, err := h.s.Exercise.CreateCustom(uid, req)
	if errors.Is(err, stores.ErrNameTaken) {
		id, found, lerr := h.s.Exercise.CustomByName(uid, req.Name)
		if lerr != nil {
			return 0, false, lerr
		}
		if found {
			return id, false, nil
		}
	}
	return e.ID, err == nil, err
}

func truncate(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}

func (h *Handler) workoutRequest(uid int64, w importer.Workout, unit, tz string, ids map[string]int64) (models.CreateWorkoutRequest, error) {
	start, offset, err := h.wallClockStart(uid, tz, w.Wall)
	if err != nil {
		return models.CreateWorkoutRequest{}, err
	}
	if w.Absolute != nil {
		start = w.Absolute.UTC()
		_, secs := w.Absolute.Zone()
		offset = secs / 60
	}
	req := models.CreateWorkoutRequest{
		Name:            truncate(w.Title, 200),
		Notes:           truncate(w.Notes, 5000),
		Duration:        w.Duration,
		StartedAt:       start,
		TZOffsetMinutes: &offset,
	}
	for _, e := range w.Exercises {
		ex := models.CreateWorkoutExerciseReq{ExerciseID: ids[e.Name], Notes: truncate(e.Notes, 2000)}
		if e.Superset > 0 {
			g := e.Superset
			ex.SupersetGroup = &g
		}
		for i, s := range e.Sets {
			weight := s.Weight
			if unit == "kg" {
				weight = math.Round(weight*models.LbsPerKg*10000) / 10000
			}
			ex.Sets = append(ex.Sets, models.CreateSetReq{
				SetNumber: i + 1, Reps: s.Reps, Weight: weight, Duration: s.Seconds,
				Distance: s.Distance, RPE: s.RPE, IsWarmup: s.Warmup,
			})
		}
		req.Exercises = append(req.Exercises, ex)
	}
	return req, nil
}
