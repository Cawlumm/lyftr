// Package importer reads a workout-history CSV, in one of two layouts (see Format), into
// one neutral shape, and decides which exercise each name in it means. It never touches the
// database or the network: callers hand it the file and the exercises the user can see.
package importer

import (
	"bytes"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"errors"
	"io"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
)

type Format string

const (
	// FormatSetRows covers Lyftr's own CSV export and any file with the same columns.
	FormatSetRows      Format = "set_rows"
	FormatTypedSetRows Format = "typed_set_rows"
)

var (
	ErrUnknownFormat = errors.New("not a workout CSV layout this importer reads")
	ErrEmptyFile     = errors.New("no workouts in the file")
	// ErrTooComplex is a file past the limits below: too many columns, a line too long, or too
	// many workouts or distinct exercises to be a workout log.
	ErrTooComplex = errors.New("file has too many columns, workouts or exercises")
	// ErrDateOrderConflict is a file whose slash dates put the day first in some rows and the
	// month first in others.
	ErrDateOrderConflict = errors.New("dates in the file mix day-first and month-first")
)

// Warning is something the importer changed or could not read. Code is stable for clients to
// word; Count is how many times it happened; Detail names the first occurrence.
type Warning struct {
	Code   string `json:"code"`
	Count  int    `json:"count"`
	Detail string `json:"detail,omitempty"`
}

const (
	WarnSetTypeFlattened = "set_type_flattened"
	WarnUnreadableValue  = "unreadable_value"
	WarnRowSkipped       = "row_skipped"
	WarnWorkoutTooLarge  = "workout_too_large"
	WarnWorkoutNoDate    = "workout_unreadable_date"
	// WarnWorkoutDateOutOfRange: a date that reads but cannot be a real workout (before 1970 or
	// after tomorrow); Detail is the file's text.
	WarnWorkoutDateOutOfRange = "workout_date_out_of_range"
)

type Warnings []Warning

// flattenedKind names a set type Lyftr cannot keep as one of dropset, failure or other, so a
// warning's detail never carries a file's own spelling ("d", "f", "amrap").
func flattenedKind(t string) string {
	switch strings.ToLower(strings.TrimSpace(t)) {
	case "d", "dropset":
		return "dropset"
	case "f", "failure":
		return "failure"
	}
	return "other"
}

// Add counts an occurrence. Repeats of a code share one warning, naming the first occurrence,
// except set_type_flattened, which keeps one warning per set type.
func (w *Warnings) Add(code, detail string) {
	for i := range *w {
		if (*w)[i].Code == code && (code != WarnSetTypeFlattened || (*w)[i].Detail == detail) {
			(*w)[i].Count++
			return
		}
	}
	*w = append(*w, Warning{Code: code, Count: 1, Detail: detail})
}

type Set struct {
	Weight   float64 // in the file's unit; see File.Unit
	Reps     int
	Distance float64 // meters
	Seconds  int
	RPE      float64
	Warmup   bool
}

type Exercise struct {
	Name  string
	Notes string
	// Superset is the exercise's group within its workout, counting from 1; 0 is none.
	Superset int
	// TrackingType is what the file says the exercise is tracked as ("" when it does not say);
	// it is the file's word and not checked here.
	TrackingType string
	Sets         []Set
}

type Workout struct {
	Title string
	// Wall is the date and time as written in the file, with no zone: it is read in the account's
	// zone later. Absolute is set only when the file itself carried an offset.
	Wall      time.Time
	Absolute  *time.Time
	Duration  int // seconds
	Notes     string
	Exercises []Exercise
}

// Key identifies the workout across imports. It is built from what the file says, not from
// the zone it is read in, so importing again with another timezone still finds the first import.
func (w Workout) Key(f Format) string {
	h := sha256.Sum256([]byte(string(f) + "|" + w.Wall.Format("2006-01-02T15:04:05") + "|" + w.Title))
	return hex.EncodeToString(h[:])
}

func (w Workout) SetCount() int {
	n := 0
	for _, e := range w.Exercises {
		n += len(e.Sets)
	}
	return n
}

const (
	maxColumns   = 64
	maxLineBytes = 64 << 10
	// maxLineSeparators bounds the fields one line can hold however long it is; real rows have
	// the header's count plus a few commas inside quoted notes.
	maxLineSeparators = 256
	maxExerciseNames  = 2000
	maxWorkouts       = 20000
)

// DateOrder says how a slash date such as 03/04/2026 reads: "dmy" or "mdy".
const (
	OrderDMY = "dmy"
	OrderMDY = "mdy"
)

type File struct {
	// DateOrder is the order slash dates were read in, "" when the file has none.
	DateOrder string
	// NeedsDateOrder is set when every slash date could be read either way and the caller named
	// no order. The workouts are then read month first, for a preview only; an import must ask.
	NeedsDateOrder bool
	Format         Format
	// Unit is "kg" or "lb" when a header names it, else "" and the caller must ask.
	Unit string
	// DistanceUnit is "m", "km" or "mi" when a header names it, else "" and the caller
	// must ask when some row has a distance above 0. Unnamed values stay as written until
	// ScaleDistance converts them.
	DistanceUnit      string
	NeedsDistanceUnit bool
	Workouts          []Workout
	Warnings          Warnings
}

type columns struct {
	date, title, duration, end, notes, wnotes           int
	exercise, setOrder, setType, weight, reps, distance int
	seconds, rpe, superset                              int
	trackingType, durationSecs, utcOffset               int
	// lyftr is set for a file written by this version of Lyftr's export, recognised by its
	// "UTC Offset" or "Tracking Type" column. Only such a file gets what that writer adds: the
	// formula guard on text, placeholder rows for an empty exercise or workout, and the
	// superset, tracking type, exact duration and offset columns. Any other set_rows file is
	// read as it always was.
	lyftr        bool
	unit         string
	distanceUnit string
}

func norm(h string) string {
	return strings.ToLower(strings.TrimSpace(strings.TrimPrefix(h, "\ufeff")))
}

func indexOf(header []string, names ...string) int {
	for _, n := range names {
		for i, h := range header {
			if h == n {
				return i
			}
		}
	}
	return -1
}

// detectDelimiter picks the delimiter that splits the header line into more fields.
func detectDelimiter(data []byte) rune {
	line := data
	if i := bytes.IndexByte(data, '\n'); i >= 0 {
		line = data[:i]
	}
	if bytes.Count(line, []byte(";")) > bytes.Count(line, []byte(",")) {
		return ';'
	}
	return ','
}

func readColumns(header []string) (columns, Format, error) {
	for i := range header {
		header[i] = norm(header[i])
	}
	c := columns{}
	var f Format
	switch {
	case indexOf(header, "workout name") >= 0 && indexOf(header, "exercise name") >= 0 && indexOf(header, "date") >= 0:
		f = FormatSetRows
		c.date, c.title = indexOf(header, "date"), indexOf(header, "workout name")
		c.duration, c.end = indexOf(header, "duration"), -1
		c.exercise = indexOf(header, "exercise name")
		c.setOrder, c.setType = indexOf(header, "set order"), -1
		c.notes, c.wnotes = indexOf(header, "notes"), indexOf(header, "workout notes")
		c.reps, c.rpe = indexOf(header, "reps"), indexOf(header, "rpe")
		c.seconds = indexOf(header, "seconds")
		c.superset, c.trackingType, c.durationSecs, c.utcOffset = -1, -1, -1, -1
		if indexOf(header, "utc offset") >= 0 || indexOf(header, "tracking type") >= 0 {
			c.lyftr = true
			c.superset = indexOf(header, "superset")
			c.trackingType, c.durationSecs = indexOf(header, "tracking type"), indexOf(header, "duration (s)")
			c.utcOffset = indexOf(header, "utc offset")
		}
		c.weight = indexOf(header, "weight (kg)")
		if c.weight >= 0 {
			c.unit = "kg"
		} else if c.weight = indexOf(header, "weight (lb)", "weight (lbs)"); c.weight >= 0 {
			c.unit = "lb"
		} else {
			c.weight = indexOf(header, "weight")
		}
		c.distance = indexOf(header, "distance (meters)", "distance (m)", "distance (km)", "distance (kilometers)", "distance (mi)", "distance (miles)", "distance")
	case indexOf(header, "title") >= 0 && indexOf(header, "start_time") >= 0 && indexOf(header, "exercise_title") >= 0:
		f = FormatTypedSetRows
		c.date, c.title = indexOf(header, "start_time"), indexOf(header, "title")
		c.end, c.duration = indexOf(header, "end_time"), -1
		c.exercise = indexOf(header, "exercise_title")
		c.setOrder, c.setType = indexOf(header, "set_index"), indexOf(header, "set_type")
		c.notes, c.wnotes = indexOf(header, "exercise_notes"), indexOf(header, "description")
		c.reps, c.rpe = indexOf(header, "reps"), indexOf(header, "rpe")
		c.seconds = indexOf(header, "duration_seconds")
		c.superset = indexOf(header, "superset_id")
		c.trackingType, c.durationSecs, c.utcOffset = -1, -1, -1
		c.weight = indexOf(header, "weight_kg")
		if c.weight >= 0 {
			c.unit = "kg"
		} else if c.weight = indexOf(header, "weight_lbs", "weight_lb"); c.weight >= 0 {
			c.unit = "lb"
		}
		c.distance = indexOf(header, "distance_meters", "distance_km", "distance_miles", "distance_mi")
	default:
		return c, "", ErrUnknownFormat
	}
	if c.distance >= 0 {
		switch header[c.distance] {
		case "distance (meters)", "distance (m)", "distance_meters":
			c.distanceUnit = "m"
		case "distance (km)", "distance (kilometers)", "distance_km":
			c.distanceUnit = "km"
		case "distance (mi)", "distance (miles)", "distance_miles", "distance_mi":
			c.distanceUnit = "mi"
		}
	}
	return c, f, nil
}

var metersPer = map[string]float64{"m": 1, "km": 1000, "mi": 1609.344}

// FormulaLead reports whether a spreadsheet would run a cell opening this way as a formula.
func FormulaLead(s string) bool {
	return s != "" && strings.ContainsRune("=+-@\t\r", rune(s[0]))
}

// NeedsFormulaGuard reports whether a text, after any leading apostrophes, opens with a formula
// character. The writer gives such a text one more apostrophe and the reader takes one off, so
// the two agree for every text, including ones that already start with apostrophes.
func NeedsFormulaGuard(s string) bool {
	return FormulaLead(strings.TrimLeft(s, "'"))
}

// UnescapeText undoes the guard Lyftr's CSV writer puts on a text that needs one
// (stores.CSVTextCell): exactly one leading apostrophe.
func UnescapeText(s string) string {
	if strings.HasPrefix(s, "'") && NeedsFormulaGuard(s) {
		return s[1:]
	}
	return s
}

// text reads a free-text cell, undoing the writer's guard in Lyftr's own layout.
func (c columns) text(row []string, i int) string {
	if v := cell(row, i); c.lyftr {
		return UnescapeText(v)
	}
	return cell(row, i)
}

// parseUTCOffset reads "+05:30", "-0500" or "Z".
func parseUTCOffset(s string) (int, bool) {
	if s == "Z" {
		return 0, true
	}
	if len(s) != 6 && len(s) != 5 || s[0] != '+' && s[0] != '-' {
		return 0, false
	}
	digits := strings.Replace(s[1:], ":", "", 1)
	h, errH := strconv.Atoi(digits[:2])
	m, errM := strconv.Atoi(digits[2:])
	if len(digits) != 4 || errH != nil || errM != nil || h > 14 || m > 59 {
		return 0, false
	}
	secs := h*3600 + m*60
	if s[0] == '-' {
		secs = -secs
	}
	return secs, true
}

func cell(row []string, i int) string {
	if i < 0 || i >= len(row) {
		return ""
	}
	return strings.TrimSpace(row[i])
}

var wallLayouts = []string{
	"2006-01-02 15:04:05", "2006-01-02 15:04", "2006-01-02T15:04:05", "2006-01-02T15:04",
	"2 Jan 2006, 15:04", "2 Jan 2006, 3:04 PM", "2 Jan 2006 15:04", "2 Jan 2006, 15:04:05",
	"January 2, 2006, 3:04 PM", "January 2, 2006 3:04 PM", "Jan 2, 2006, 3:04 PM", "Jan 2, 2006 3:04 PM",
	"Jan 2, 2006, 15:04", "January 2, 2006, 15:04", "2006/01/02 15:04:05", "2006/01/02 15:04",
	"2006-01-02",
}

var slashTails = []string{" 15:04:05", " 15:04", " 3:04:05 PM", " 3:04 PM", ""}

var slashDate = regexp.MustCompile(`^(\d{1,2})/(\d{1,2})/\d{4}\b`)

var absoluteLayouts = []string{time.RFC3339, "2006-01-02T15:04:05Z0700", "2006-01-02 15:04:05Z07:00", "2006-01-02 15:04:05 -0700"}

// parseWhen reads a date. A file that writes an offset is read as that instant; every other
// layout is a wall clock. order reads d/m/yyyy dates: OrderDMY, else month first. Dates with
// dots are always day first.
func parseWhen(s, order string) (wall time.Time, abs *time.Time, ok bool) {
	for _, l := range absoluteLayouts {
		if t, err := time.Parse(l, s); err == nil {
			_, off := t.Zone()
			w := t.UTC().Add(time.Duration(off) * time.Second)
			return time.Date(w.Year(), w.Month(), w.Day(), w.Hour(), w.Minute(), w.Second(), 0, time.UTC), &t, true
		}
	}
	for _, l := range wallLayouts {
		if t, err := time.Parse(l, s); err == nil {
			return t, nil, true
		}
	}
	for _, tail := range slashTails {
		if t, err := time.Parse("2.1.2006"+tail, s); err == nil {
			return t, nil, true
		}
	}
	if slashDate.MatchString(s) {
		head := "1/2/2006"
		if order == OrderDMY {
			head = "2/1/2006"
		}
		for _, tail := range slashTails {
			if t, err := time.Parse(head+tail, s); err == nil {
				return t, nil, true
			}
		}
	}
	return time.Time{}, nil, false
}

// inferOrder reads the order from the slash dates in a column: a first field over 12 is a day,
// so is a second field over 12 a month-first date's day. "" means every date fits both.
func inferOrder(dates []string) (string, error) {
	dayFirst, monthFirst := false, false
	for _, d := range dates {
		m := slashDate.FindStringSubmatch(strings.TrimSpace(d))
		if m == nil {
			continue
		}
		a, _ := strconv.Atoi(m[1])
		b, _ := strconv.Atoi(m[2])
		dayFirst = dayFirst || a > 12
		monthFirst = monthFirst || b > 12
	}
	switch {
	case dayFirst && monthFirst:
		return "", ErrDateOrderConflict
	case dayFirst:
		return OrderDMY, nil
	case monthFirst:
		return OrderMDY, nil
	}
	return "", nil
}

// checkBounds refuses a file before any of it is split into fields: one line of nothing but
// commas would otherwise become millions of empty strings.
func checkBounds(data []byte, delim byte) error {
	for len(data) > 0 {
		line := data
		if i := bytes.IndexByte(data, '\n'); i >= 0 {
			line, data = data[:i], data[i+1:]
		} else {
			data = nil
		}
		if len(line) > maxLineBytes || bytes.Count(line, []byte{delim}) > maxLineSeparators {
			return ErrTooComplex
		}
	}
	return nil
}

// ParseDuration reads "1h 5m", "45m", "1h 5m 30s", "01:02:00", "62:10" (minutes:seconds) or
// plain seconds. Empty is 0 and ok.
func ParseDuration(s string) (int, bool) {
	s = strings.ToLower(strings.TrimSpace(s))
	if s == "" {
		return 0, true
	}
	if strings.Contains(s, ":") {
		parts := strings.Split(s, ":")
		if len(parts) > 3 {
			return 0, false
		}
		n := make([]float64, len(parts))
		for i, p := range parts {
			v, err := strconv.ParseFloat(strings.TrimSpace(p), 64)
			if err != nil || v < 0 {
				return 0, false
			}
			n[i] = v
		}
		total := 0.0
		for _, v := range n {
			total = total*60 + v
		}
		return wholeSeconds(total)
	}
	if v, err := strconv.ParseFloat(s, 64); err == nil {
		if v < 0 {
			return 0, false
		}
		return wholeSeconds(v)
	}
	total, num, seen := 0.0, "", false
	for _, r := range s {
		switch {
		case r >= '0' && r <= '9' || r == '.':
			num += string(r)
		case r == 'h' || r == 'm' || r == 's':
			v, err := strconv.ParseFloat(num, 64)
			if err != nil {
				return 0, false
			}
			total += v * map[rune]float64{'h': 3600, 'm': 60, 's': 1}[r]
			num, seen = "", true
		case r == ' ':
		default:
			return 0, false
		}
	}
	if num != "" || !seen {
		return 0, false
	}
	return wholeSeconds(total)
}

// wholeSeconds refuses what is not a number or is too big for an int, which would turn negative
// and pass every upper limit.
func wholeSeconds(v float64) (int, bool) {
	if math.IsNaN(v) || v > math.MaxInt32 {
		return 0, false
	}
	return int(math.Round(v)), true
}

// parseNumber reads a decimal in the file's own notation: a lone comma is a decimal comma.
func parseNumber(s string) (float64, bool) {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0, true
	}
	if strings.Count(s, ",") == 1 && !strings.Contains(s, ".") {
		s = strings.Replace(s, ",", ".", 1)
	}
	v, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
		return 0, false
	}
	return v, true
}

const (
	maxReps   = 100000
	maxWeight = 100000.0
	// models.CreateWorkoutRequest has no bound on a workout's duration; a file's is held to ten days.
	maxWorkoutSeconds = 10 * 24 * 3600
)

var earliestWorkout = time.Date(1970, 1, 1, 0, 0, 0, 0, time.UTC)

// dateInRange holds the day a file may write: 1970 on, up to a day past now (a wall clock can
// be a day ahead of the server's).
func dateInRange(wall, now time.Time) bool {
	return !wall.Before(earliestWorkout) && !wall.After(now.AddDate(0, 0, 1))
}

// Parse reads a whole export. Rows it cannot use are skipped and counted in File.Warnings;
// a file with no usable workout is ErrEmptyFile and one with unrecognisable columns ErrUnknownFormat.
func Parse(data []byte) (*File, error) { return ParseWithOrder(data, "") }

// ParseWithOrder is Parse for a caller that knows how slash dates read ("dmy" or "mdy"). The
// file's own dates settle it when they can; order is used only when they cannot.
func ParseWithOrder(data []byte, order string) (*File, error) {
	return ParseWithOrderAt(data, order, time.Now())
}

// ParseWithOrderAt is ParseWithOrder with the clock given, which bounds the dates a file may hold.
func ParseWithOrderAt(data []byte, order string, now time.Time) (*File, error) {
	data = bytes.TrimPrefix(data, []byte("\xef\xbb\xbf"))
	if len(bytes.TrimSpace(data)) == 0 {
		return nil, ErrEmptyFile
	}
	delim := detectDelimiter(data)
	if err := checkBounds(data, byte(delim)); err != nil {
		return nil, err
	}
	r := csv.NewReader(bytes.NewReader(data))
	r.Comma = delim
	r.FieldsPerRecord = -1
	r.LazyQuotes = true
	header, err := r.Read()
	if err != nil {
		return nil, ErrUnknownFormat
	}
	if len(header) > maxColumns {
		return nil, ErrTooComplex
	}
	columnCount := len(header)
	cols, format, err := readColumns(header)
	if err != nil {
		return nil, err
	}
	f := &File{Format: format, Unit: cols.unit, DistanceUnit: cols.distanceUnit}

	type record struct {
		row  []string
		line int
	}
	var recs []record
	lineNo := 1
	for {
		row, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		lineNo++
		if err != nil || len(row) > columnCount+8 {
			f.Warnings.Add(WarnRowSkipped, "line "+strconv.Itoa(lineNo))
			continue
		}
		recs = append(recs, record{row, lineNo})
	}
	dates := make([]string, len(recs))
	for i, rc := range recs {
		dates[i] = cell(rc.row, cols.date)
	}
	inferred, err := inferOrder(dates)
	if err != nil {
		return nil, err
	}
	if order != OrderDMY && order != OrderMDY {
		order = ""
	}
	hasSlash := false
	for _, d := range dates {
		hasSlash = hasSlash || slashDate.MatchString(d)
	}
	switch {
	case inferred != "":
		order = inferred
	case hasSlash && order == "":
		f.NeedsDateOrder = true
	}
	if hasSlash {
		f.DateOrder = order
	}
	names := map[string]bool{}

	type block struct {
		ex         Exercise
		supersetID string
		// held is a Lyftr placeholder row's exercise: it has no sets, and a row after it that
		// names the same exercise is another one.
		held bool
		// worked is set once the block holds a working set.
		worked bool
	}
	type draft struct {
		w      Workout
		blocks []*block
		order  int
	}
	byKey := map[string]*draft{}
	var drafts []*draft
	for _, rc := range recs {
		row, lineNo := rc.row, rc.line
		dateText := cell(row, cols.date)
		title := cols.text(row, cols.title)
		name := cols.text(row, cols.exercise)
		if dateText == "" && title == "" && name == "" {
			continue
		}
		setOrder := strings.ToLower(cell(row, cols.setOrder))
		if setOrder == "rest timer" {
			continue
		}
		// In Lyftr's layout a row with no set values is a placeholder: with no exercise it is
		// a workout that has none, with one it is an exercise that has no sets.
		placeholder := cols.lyftr && setOrder == "" && cell(row, cols.weight) == "" && cell(row, cols.reps) == "" &&
			cell(row, cols.distance) == "" && cell(row, cols.seconds) == "" && cell(row, cols.rpe) == ""
		bare := name == "" && placeholder && (title != "" || dateText != "")
		if name == "" && !bare {
			continue
		}
		wall, abs, ok := parseWhen(dateText, order)
		if !ok {
			f.Warnings.Add(WarnWorkoutNoDate, dateText)
			continue
		}
		if off, ok := parseUTCOffset(cell(row, cols.utcOffset)); abs == nil && ok {
			t := time.Date(wall.Year(), wall.Month(), wall.Day(), wall.Hour(), wall.Minute(), wall.Second(), 0, time.FixedZone("", off))
			abs = &t
		}
		if !dateInRange(wall, now) {
			f.Warnings.Add(WarnWorkoutDateOutOfRange, dateText)
			continue
		}
		if title == "" {
			title = "Workout"
		}
		if name != "" {
			if names[name] = true; len(names) > maxExerciseNames {
				return nil, ErrTooComplex
			}
		}
		k := wall.Format("2006-01-02T15:04:05") + "\x00" + title
		d := byKey[k]
		if d == nil {
			if len(byKey) >= maxWorkouts {
				return nil, ErrTooComplex
			}
			d = &draft{w: Workout{Title: title, Wall: wall, Absolute: abs}}
			byKey[k] = d
			drafts = append(drafts, d)
			if secs, ok := ParseDuration(cell(row, cols.durationSecs)); cols.durationSecs >= 0 && cell(row, cols.durationSecs) != "" && ok && secs <= maxWorkoutSeconds {
				d.w.Duration = secs
			} else if cols.duration >= 0 {
				if secs, ok := ParseDuration(cell(row, cols.duration)); ok && secs <= maxWorkoutSeconds {
					d.w.Duration = secs
				} else {
					f.Warnings.Add(WarnUnreadableValue, "duration: "+cell(row, cols.duration))
				}
			} else if cols.end >= 0 {
				if end, _, ok := parseWhen(cell(row, cols.end), order); ok && end.After(wall) {
					d.w.Duration = int(end.Sub(wall).Seconds())
				}
			}
		}
		if d.w.Notes == "" {
			d.w.Notes = cols.text(row, cols.wnotes)
		}
		if bare {
			continue
		}

		var b *block
		join := false
		if n := len(d.blocks); n > 0 && d.blocks[n-1].ex.Name == name {
			last := d.blocks[n-1]
			join = true
			if cols.lyftr {
				// The writer numbers working sets from 1, so a "1" after a working set is the next
				// exercise even under the same name. A warm-up ("W") may sit anywhere in an
				// exercise, so it never starts one.
				restart := setOrder == "1" && last.worked
				join = !restart && !placeholder && !last.held && cell(row, cols.superset) == last.supersetID
			}
		}
		if join {
			b = d.blocks[len(d.blocks)-1]
		} else {
			b = &block{ex: Exercise{Name: name, TrackingType: strings.ToLower(cell(row, cols.trackingType))}, supersetID: cell(row, cols.superset), held: placeholder}
			d.blocks = append(d.blocks, b)
		}
		if b.ex.Notes == "" {
			b.ex.Notes = cols.text(row, cols.notes)
		}
		if placeholder {
			continue
		}

		set := Set{}
		bad := func(field string) { f.Warnings.Add(WarnUnreadableValue, field+": line "+strconv.Itoa(lineNo)) }
		if v, ok := parseNumber(cell(row, cols.weight)); !ok || v > maxWeight {
			bad("weight")
		} else {
			set.Weight = v
		}
		if v, ok := parseNumber(cell(row, cols.reps)); !ok || v > maxReps {
			bad("reps")
		} else {
			set.Reps = int(math.Round(v))
		}
		if v, ok := parseNumber(cell(row, cols.distance)); !ok {
			bad("distance")
		} else if cols.distanceUnit == "" {
			// Unnamed: keep the file's number. ScaleDistance converts once the unit is known.
			set.Distance = v
		} else {
			if m, scaled := metersPer[cols.distanceUnit]; scaled {
				v *= m
			}
			if v = math.Round(v*100) / 100; v > models.MaxSetDistanceMeters {
				bad("distance")
			} else {
				set.Distance = v
			}
		}
		if cols.seconds >= 0 {
			if secs, ok := ParseDuration(cell(row, cols.seconds)); !ok || secs > models.MaxSetDurationSeconds {
				bad("seconds")
			} else {
				set.Seconds = secs
			}
		}
		if v, ok := parseNumber(cell(row, cols.rpe)); !ok || v > models.MaxRPE {
			bad("rpe")
		} else {
			set.RPE = v
		}
		switch {
		case setOrder == "w" || strings.EqualFold(cell(row, cols.setType), "warmup"):
			set.Warmup = true
		case cols.setType >= 0:
			if t := strings.ToLower(cell(row, cols.setType)); t != "" && t != "normal" {
				f.Warnings.Add(WarnSetTypeFlattened, flattenedKind(t))
			}
		default:
			if _, err := strconv.Atoi(setOrder); err != nil && setOrder != "" {
				f.Warnings.Add(WarnSetTypeFlattened, flattenedKind(setOrder))
			}
		}
		b.ex.Sets = append(b.ex.Sets, set)
		b.worked = b.worked || !set.Warmup
	}

	for _, d := range drafts {
		next, prev := 0, ""
		for _, b := range d.blocks {
			if b.supersetID != "" && b.supersetID != prev {
				next++
			}
			prev = b.supersetID
			if b.supersetID != "" {
				b.ex.Superset = next
			}
			d.w.Exercises = append(d.w.Exercises, b.ex)
		}
		f.Workouts = append(f.Workouts, d.w)
	}
	if len(f.Workouts) == 0 {
		return nil, ErrEmptyFile
	}
	if cols.distance >= 0 && cols.distanceUnit == "" {
		f.NeedsDistanceUnit = hasDistance(f)
	}
	return f, nil
}

func hasDistance(f *File) bool {
	for _, w := range f.Workouts {
		for _, ex := range w.Exercises {
			for _, s := range ex.Sets {
				if s.Distance > 0 {
					return true
				}
			}
		}
	}
	return false
}

// ScaleDistance converts unnamed Distance values into meters. Named columns are already
// meters after Parse. A value over MaxSetDistanceMeters is cleared and warned, matching
// the named-column path.
func ScaleDistance(f *File, unit string) {
	m, ok := metersPer[unit]
	if !ok || f == nil || !f.NeedsDistanceUnit {
		return
	}
	for wi := range f.Workouts {
		for ei := range f.Workouts[wi].Exercises {
			sets := f.Workouts[wi].Exercises[ei].Sets
			for si := range sets {
				v := math.Round(sets[si].Distance*m*100) / 100
				if v > models.MaxSetDistanceMeters {
					sets[si].Distance = 0
					f.Warnings.Add(WarnUnreadableValue, "distance")
				} else {
					sets[si].Distance = v
				}
			}
		}
	}
	f.DistanceUnit = unit
	f.NeedsDistanceUnit = false
}
