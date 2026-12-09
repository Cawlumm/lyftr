// Package importer reads a workout-history CSV exported by Strong, Hevy or Lyftr itself into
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
	"strconv"
	"strings"
	"time"
)

type Format string

const (
	// FormatStrong covers Strong's export and Lyftr's own CSV, which uses Strong's columns.
	FormatStrong Format = "strong"
	FormatHevy   Format = "hevy"
)

var (
	ErrUnknownFormat = errors.New("not a Strong, Hevy or Lyftr CSV")
	ErrEmptyFile     = errors.New("no workouts in the file")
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
)

type Warnings []Warning

func (w *Warnings) Add(code, detail string) {
	for i := range *w {
		if (*w)[i].Code == code {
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
	Sets     []Set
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

type File struct {
	Format Format
	// Unit is "kg" or "lb" when a header names it, else "" and the caller must ask.
	Unit     string
	Workouts []Workout
	Warnings Warnings
}

type columns struct {
	date, title, duration, end, notes, wnotes           int
	exercise, setOrder, setType, weight, reps, distance int
	seconds, rpe, superset                              int
	unit                                                string
	distanceUnit                                        string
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
		f = FormatStrong
		c.date, c.title = indexOf(header, "date"), indexOf(header, "workout name")
		c.duration, c.end = indexOf(header, "duration"), -1
		c.exercise = indexOf(header, "exercise name")
		c.setOrder, c.setType = indexOf(header, "set order"), -1
		c.notes, c.wnotes = indexOf(header, "notes"), indexOf(header, "workout notes")
		c.reps, c.rpe = indexOf(header, "reps"), indexOf(header, "rpe")
		c.seconds = indexOf(header, "seconds")
		c.superset = -1
		c.weight = indexOf(header, "weight (kg)")
		if c.weight >= 0 {
			c.unit = "kg"
		} else if c.weight = indexOf(header, "weight (lb)", "weight (lbs)"); c.weight >= 0 {
			c.unit = "lb"
		} else {
			c.weight = indexOf(header, "weight")
		}
		c.distance = indexOf(header, "distance (meters)", "distance (m)", "distance")
	case indexOf(header, "title") >= 0 && indexOf(header, "start_time") >= 0 && indexOf(header, "exercise_title") >= 0:
		f = FormatHevy
		c.date, c.title = indexOf(header, "start_time"), indexOf(header, "title")
		c.end, c.duration = indexOf(header, "end_time"), -1
		c.exercise = indexOf(header, "exercise_title")
		c.setOrder, c.setType = indexOf(header, "set_index"), indexOf(header, "set_type")
		c.notes, c.wnotes = indexOf(header, "exercise_notes"), indexOf(header, "description")
		c.reps, c.rpe = indexOf(header, "reps"), indexOf(header, "rpe")
		c.seconds = indexOf(header, "duration_seconds")
		c.superset = indexOf(header, "superset_id")
		c.weight = indexOf(header, "weight_kg")
		if c.weight >= 0 {
			c.unit = "kg"
		} else if c.weight = indexOf(header, "weight_lbs", "weight_lb"); c.weight >= 0 {
			c.unit = "lb"
		}
		c.distance = indexOf(header, "distance_meters", "distance_km", "distance_miles")
	default:
		return c, "", ErrUnknownFormat
	}
	if c.distance >= 0 {
		switch header[c.distance] {
		case "distance_km":
			c.distanceUnit = "km"
		case "distance_miles":
			c.distanceUnit = "mi"
		}
	}
	return c, f, nil
}

var metersPer = map[string]float64{"km": 1000, "mi": 1609.344}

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
	"01/02/2006 15:04:05", "01/02/2006 15:04", "2006-01-02",
}

var absoluteLayouts = []string{time.RFC3339, "2006-01-02T15:04:05Z0700", "2006-01-02 15:04:05Z07:00", "2006-01-02 15:04:05 -0700"}

// parseWhen reads a date. A file that writes an offset is read as that instant; every other
// layout is a wall clock.
func parseWhen(s string) (wall time.Time, abs *time.Time, ok bool) {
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
	return time.Time{}, nil, false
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
		return int(math.Round(total)), true
	}
	if v, err := strconv.ParseFloat(s, 64); err == nil {
		if v < 0 || math.IsNaN(v) || math.IsInf(v, 0) {
			return 0, false
		}
		return int(math.Round(v)), true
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
	return int(math.Round(total)), true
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
	maxReps    = 100000
	maxWeight  = 100000.0
	maxSeconds = 10 * 24 * 3600
)

// Parse reads a whole export. Rows it cannot use are skipped and counted in File.Warnings;
// a file with no usable workout is ErrEmptyFile and one with unrecognisable columns ErrUnknownFormat.
func Parse(data []byte) (*File, error) {
	data = bytes.TrimPrefix(data, []byte("\xef\xbb\xbf"))
	r := csv.NewReader(bytes.NewReader(data))
	r.Comma = detectDelimiter(data)
	r.FieldsPerRecord = -1
	r.LazyQuotes = true
	header, err := r.Read()
	if err != nil {
		if errors.Is(err, io.EOF) {
			return nil, ErrUnknownFormat
		}
		return nil, ErrUnknownFormat
	}
	cols, format, err := readColumns(header)
	if err != nil {
		return nil, err
	}
	f := &File{Format: format, Unit: cols.unit}

	type block struct {
		ex         Exercise
		supersetID string
	}
	type draft struct {
		w      Workout
		blocks []*block
		order  int
	}
	byKey := map[string]*draft{}
	var drafts []*draft
	lineNo := 1
	for {
		row, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		lineNo++
		if err != nil {
			f.Warnings.Add(WarnRowSkipped, "line "+strconv.Itoa(lineNo))
			continue
		}
		dateText := cell(row, cols.date)
		title := cell(row, cols.title)
		name := cell(row, cols.exercise)
		if dateText == "" && title == "" && name == "" {
			continue
		}
		setOrder := strings.ToLower(cell(row, cols.setOrder))
		if setOrder == "rest timer" || name == "" {
			continue
		}
		wall, abs, ok := parseWhen(dateText)
		if !ok {
			f.Warnings.Add(WarnWorkoutNoDate, dateText)
			continue
		}
		if title == "" {
			title = "Workout"
		}
		k := dateText + "\x00" + title
		d := byKey[k]
		if d == nil {
			d = &draft{w: Workout{Title: title, Wall: wall, Absolute: abs}}
			byKey[k] = d
			drafts = append(drafts, d)
			if cols.duration >= 0 {
				if secs, ok := ParseDuration(cell(row, cols.duration)); ok {
					d.w.Duration = secs
				} else {
					f.Warnings.Add(WarnUnreadableValue, "duration: "+cell(row, cols.duration))
				}
			} else if cols.end >= 0 {
				if end, _, ok := parseWhen(cell(row, cols.end)); ok && end.After(wall) {
					d.w.Duration = int(end.Sub(wall).Seconds())
				}
			}
		}
		if d.w.Notes == "" {
			d.w.Notes = cell(row, cols.wnotes)
		}

		var b *block
		if n := len(d.blocks); n > 0 && d.blocks[n-1].ex.Name == name {
			b = d.blocks[n-1]
		} else {
			b = &block{ex: Exercise{Name: name}, supersetID: cell(row, cols.superset)}
			d.blocks = append(d.blocks, b)
		}
		if b.ex.Notes == "" {
			b.ex.Notes = cell(row, cols.notes)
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
		} else {
			if m, scaled := metersPer[cols.distanceUnit]; scaled {
				v *= m
			}
			set.Distance = math.Round(v*100) / 100
		}
		if cols.seconds >= 0 {
			if secs, ok := ParseDuration(cell(row, cols.seconds)); !ok || secs > maxSeconds {
				bad("seconds")
			} else {
				set.Seconds = secs
			}
		}
		if v, ok := parseNumber(cell(row, cols.rpe)); !ok || v > 10 {
			bad("rpe")
		} else {
			set.RPE = v
		}
		switch {
		case setOrder == "w" || strings.EqualFold(cell(row, cols.setType), "warmup"):
			set.Warmup = true
		case cols.setType >= 0:
			if t := strings.ToLower(cell(row, cols.setType)); t != "" && t != "normal" {
				f.Warnings.Add(WarnSetTypeFlattened, t)
			}
		default:
			if _, err := strconv.Atoi(setOrder); err != nil && setOrder != "" {
				f.Warnings.Add(WarnSetTypeFlattened, setOrder)
			}
		}
		b.ex.Sets = append(b.ex.Sets, set)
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
	return f, nil
}
