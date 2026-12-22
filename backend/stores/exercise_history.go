package stores

import (
	"database/sql"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
)

// Exercise history v2: summary, progress and a workout list for one exercise. One query loads
// every counted set the user logged for it; the rollups (Epley, records, buckets, the
// bodyweight decision) are plain Go over that, so the rules live in one place and are
// testable without HTTP.
//
// A set counts only when it is not a warm-up and has reps >= 1. Workouts are grouped by
// workout id, so two blocks of the same exercise in one workout are one workout.

const (
	maxBucketPoints = 150
	epleyMaxReps    = 12
)

var recordReps = [...]int{1, 3, 5, 8, 10, 12}

var bodyweightEquipment = map[string]bool{"body-only": true, "none": true, "body only": true, "bodyweight": true}

type HistorySet struct {
	Weight float64 `json:"weight"`
	Reps   int     `json:"reps"`
}

type ExerciseWorkoutEntry struct {
	WorkoutID       int64        `json:"workout_id"`
	Name            string       `json:"name"`
	StartedAt       time.Time    `json:"started_at"`
	TZOffsetMinutes *int         `json:"tz_offset_minutes,omitempty"`
	Sets            []HistorySet `json:"sets"`
	IsRecord        bool         `json:"is_record"`
}

type ExerciseRecord struct {
	Reps            int        `json:"reps"`
	Weight          *float64   `json:"weight"`
	WorkoutID       *int64     `json:"workout_id"`
	StartedAt       *time.Time `json:"started_at"`
	TZOffsetMinutes *int       `json:"tz_offset_minutes,omitempty"`
	IsNew           bool       `json:"is_new"`
}

type ExerciseBest struct {
	Value           float64   `json:"value"`
	WorkoutID       int64     `json:"workout_id"`
	StartedAt       time.Time `json:"started_at"`
	TZOffsetMinutes *int      `json:"tz_offset_minutes,omitempty"`
	IsNew           bool      `json:"is_new"`
}

type ExerciseBestSet struct {
	Weight          float64   `json:"weight"`
	Reps            int       `json:"reps"`
	WorkoutID       int64     `json:"workout_id"`
	StartedAt       time.Time `json:"started_at"`
	TZOffsetMinutes *int      `json:"tz_offset_minutes,omitempty"`
}

type BodyweightRecords struct {
	BestReps      *ExerciseBest `json:"best_reps"`
	BestTotalReps *ExerciseBest `json:"best_total_reps"`
	MaxAdded      *ExerciseBest `json:"max_added"`
}

type ExerciseSummary struct {
	Workouts          int                    `json:"workouts"`
	Bodyweight        bool                   `json:"bodyweight"`
	Last              *ExerciseWorkoutEntry  `json:"last"`
	BestSet           *ExerciseBestSet       `json:"best_set"`
	Est1RM            *float64               `json:"est_1rm"`
	Records           []ExerciseRecord       `json:"records"`
	BodyweightRecords *BodyweightRecords     `json:"bodyweight_records"`
	Recent            []ExerciseWorkoutEntry `json:"recent"`
	RecordWorkoutIDs  []int64                `json:"record_workout_ids"`
	RangeCounts       map[string]int         `json:"range_counts"`
}

type ExerciseProgressPoint struct {
	WorkoutID       int64        `json:"workout_id"`
	Name            string       `json:"name"`
	StartedAt       time.Time    `json:"started_at"`
	TZOffsetMinutes *int         `json:"tz_offset_minutes,omitempty"`
	Sets            []HistorySet `json:"sets"`
	Est1RM          *float64     `json:"est_1rm"`
	MaxWeight       float64      `json:"max_weight"`
	Volume          float64      `json:"volume"`
	BestReps        int          `json:"best_reps"`
	TotalReps       int          `json:"total_reps"`
	MaxAdded        float64      `json:"max_added"`
	IsRecord        bool         `json:"is_record"`
	Count           int          `json:"count"`
	// BucketDay is the local day a week or month bucket starts on; empty for single workouts.
	BucketDay string `json:"bucket_day,omitempty"`
}

type ExerciseProgress struct {
	Bucket              string                  `json:"bucket"`
	Points              []ExerciseProgressPoint `json:"points"`
	LastStartedAt       *time.Time              `json:"last_started_at"`
	LastTZOffsetMinutes *int                    `json:"last_tz_offset_minutes,omitempty"`
}

// RangeCutoffs are the local days the summary's range_counts start from, each already
// resolved against the reader's today by the controller.
type RangeCutoffs struct{ D30, D90, D365 string }

type hxWorkout struct {
	id    int64
	name  string
	start time.Time
	off   *int
	day   string
	sets  []HistorySet
}

type hxMetrics struct {
	est       *float64
	maxWeight float64
	volume    float64
	bestReps  int
	totalReps int
	maxAdded  float64
}

func round2(v float64) float64 { return math.Round(v*100) / 100 }

func epley(weight float64, reps int) float64 {
	if reps <= 1 {
		return weight
	}
	return weight * (1 + float64(reps)/30)
}

// storedTime scans started_at however the driver hands it back. The text form is Go's
// String() ("2026-04-25 03:30:00 +0000 UTC"); its first 19 characters are UTC because every
// write path normalises to UTC, which is the same reading the SQL date() calls rely on.
type storedTime struct{ t time.Time }

func (s *storedTime) Scan(v any) error {
	switch tv := v.(type) {
	case time.Time:
		s.t = tv.UTC()
		return nil
	case string:
		return s.parse(tv)
	case []byte:
		return s.parse(string(tv))
	}
	return fmt.Errorf("started_at: unsupported %T", v)
}

func (s *storedTime) parse(text string) error {
	if len(text) < 19 {
		return fmt.Errorf("started_at: unreadable %q", text)
	}
	head := strings.Replace(text[:19], "T", " ", 1)
	t, err := time.Parse("2006-01-02 15:04:05", head)
	if err != nil {
		return fmt.Errorf("started_at: unreadable %q: %w", text, err)
	}
	s.t = t
	return nil
}

func localDay(start time.Time, off *int) string {
	m := 0
	if off != nil {
		m = *off
	}
	return start.Add(time.Duration(m) * time.Minute).Format("2006-01-02")
}

func (s *WorkoutStore) loadExerciseWorkouts(uid, exerciseID int64) ([]*hxWorkout, string, error) {
	var equipment string
	err := s.db.QueryRow(`SELECT COALESCE(equipment, '') FROM exercises WHERE id = ?`, exerciseID).Scan(&equipment)
	if err != nil && err != sql.ErrNoRows {
		return nil, "", err
	}
	rows, err := s.db.Query(`
		SELECT w.id, w.name, w.started_at, w.tz_offset_minutes, s.weight, s.reps
		FROM sets s
		JOIN workout_exercises we ON we.id = s.workout_exercise_id
		JOIN workouts w ON w.id = we.workout_id
		WHERE w.user_id = ? AND we.exercise_id = ? AND s.is_warmup = 0 AND s.reps >= 1
		ORDER BY w.id, we.order_index, we.id, s.set_number, s.id
	`, uid, exerciseID)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()
	byID := map[int64]*hxWorkout{}
	var out []*hxWorkout
	for rows.Next() {
		var id int64
		var name string
		var st storedTime
		var off sql.NullInt64
		var set HistorySet
		if err := rows.Scan(&id, &name, &st, &off, &set.Weight, &set.Reps); err != nil {
			return nil, "", err
		}
		w := byID[id]
		if w == nil {
			w = &hxWorkout{id: id, name: name, start: st.t}
			if off.Valid {
				v := int(off.Int64)
				w.off = &v
			}
			w.day = localDay(w.start, w.off)
			byID[id] = w
			out = append(out, w)
		}
		w.sets = append(w.sets, set)
	}
	if err := rows.Err(); err != nil {
		return nil, "", err
	}
	sort.SliceStable(out, func(i, j int) bool {
		if !out[i].start.Equal(out[j].start) {
			return out[i].start.Before(out[j].start)
		}
		return out[i].id < out[j].id
	})
	return out, equipment, nil
}

func isBodyweight(ws []*hxWorkout, equipment string) bool {
	weighted := len(ws) == 0 // no history says nothing
	for _, w := range ws {
		for _, s := range w.sets {
			weighted = weighted || s.Weight > 0
		}
	}
	return bodyweightOf(equipment, weighted)
}

// bodyweightOf: the equipment says so, or no set ever carried a weight.
func bodyweightOf(equipment string, weighted bool) bool {
	return bodyweightEquipment[strings.ToLower(strings.TrimSpace(equipment))] || !weighted
}

func metricsOf(w *hxWorkout, bodyweight bool) hxMetrics {
	var m hxMetrics
	for _, s := range w.sets {
		m.volume += s.Weight * float64(s.Reps)
		m.totalReps += s.Reps
		m.maxWeight = math.Max(m.maxWeight, s.Weight)
		m.maxAdded = math.Max(m.maxAdded, s.Weight)
		if s.Reps > m.bestReps {
			m.bestReps = s.Reps
		}
		if !bodyweight && s.Weight > 0 && s.Reps <= epleyMaxReps {
			e := round2(epley(s.Weight, s.Reps))
			if m.est == nil || e > *m.est {
				m.est = &e
			}
		}
	}
	m.volume = round2(m.volume)
	if bodyweight {
		m.maxWeight = 0
	} else {
		m.maxAdded = 0
	}
	return m
}

func entryOf(w *hxWorkout, records map[int64]bool) ExerciseWorkoutEntry {
	return ExerciseWorkoutEntry{
		WorkoutID: w.id, Name: w.name, StartedAt: w.start, TZOffsetMinutes: w.off,
		Sets: w.sets, IsRecord: records[w.id],
	}
}

// setRank is what Best set is chosen by, most telling first: the higher rank is the better set
// (isBest in packages/shared/src/utils/records.ts is its twin). A set with an estimate (up to 12
// reps) outranks one without; for bodyweight it is the most reps, then the most added. False for
// a set that cannot be best: a weighted exercise's with no weight.
func setRank(s HistorySet, bodyweight bool) ([3]float64, bool) {
	switch {
	case bodyweight:
		return [3]float64{float64(s.Reps), s.Weight}, true
	case s.Weight <= 0:
		return [3]float64{}, false
	case s.Reps <= epleyMaxReps:
		return [3]float64{1, epley(s.Weight, s.Reps), s.Weight}, true
	}
	return [3]float64{0, s.Weight, float64(s.Reps)}, true
}

// bestTolerance is how far apart two numbers of a rank may be and still be one. A weight typed in
// kilos is stored unrounded and the same weight imported is rounded to four places; neither beats
// the other. The estimate is compared unrounded, so it cannot fall either side of a rounding.
const bestTolerance = 0.005

// beatsRank reports whether a is better than b. Equalling is not.
func beatsRank(a, b [3]float64) bool {
	for i := range a {
		if math.Abs(a[i]-b[i]) > bestTolerance {
			return a[i] > b[i]
		}
	}
	return false
}

type hxRecords struct {
	summary ExerciseSummary
	ids     map[int64]bool
}

// rollups computes everything the summary and the record flags share.
func rollups(ws []*hxWorkout, bodyweight bool) hxRecords {
	sum := ExerciseSummary{Workouts: len(ws), Bodyweight: bodyweight, Records: []ExerciseRecord{}}
	ids := map[int64]bool{}
	var latest *hxWorkout
	if len(ws) > 0 {
		latest = ws[len(ws)-1]
	}
	isNew := func(w *hxWorkout) bool { return len(ws) >= 2 && w == latest }

	if bodyweight {
		var bestReps, bestTotal, maxAdded *ExerciseBest
		var bestRepsW, bestTotalW, maxAddedW *hxWorkout
		var bs *ExerciseBestSet
		var bsW *hxWorkout
		var bsRank [3]float64
		for _, w := range ws {
			total := 0
			for _, s := range w.sets {
				total += s.Reps
				if r, _ := setRank(s, true); bs == nil || beatsRank(r, bsRank) {
					bs, bsW, bsRank = &ExerciseBestSet{Weight: s.Weight, Reps: s.Reps}, w, r
				}
				if bestReps == nil || float64(s.Reps) > bestReps.Value {
					bestReps = &ExerciseBest{Value: float64(s.Reps)}
					bestRepsW = w
				}
				if s.Weight > 0 && (maxAdded == nil || s.Weight > maxAdded.Value) {
					maxAdded = &ExerciseBest{Value: s.Weight}
					maxAddedW = w
				}
			}
			if bestTotal == nil || float64(total) > bestTotal.Value {
				bestTotal = &ExerciseBest{Value: float64(total)}
				bestTotalW = w
			}
		}
		fill := func(b *ExerciseBest, w *hxWorkout) *ExerciseBest {
			if b == nil {
				return nil
			}
			b.WorkoutID, b.StartedAt, b.TZOffsetMinutes, b.IsNew = w.id, w.start, w.off, isNew(w)
			ids[w.id] = true
			return b
		}
		sum.BodyweightRecords = &BodyweightRecords{
			BestReps:      fill(bestReps, bestRepsW),
			BestTotalReps: fill(bestTotal, bestTotalW),
			MaxAdded:      fill(maxAdded, maxAddedW),
		}
		if bs != nil {
			bs.WorkoutID, bs.StartedAt, bs.TZOffsetMinutes = bsW.id, bsW.start, bsW.off
			sum.BestSet = bs
		}
		return hxRecords{sum, ids}
	}

	best := make([]*ExerciseRecord, len(recordReps))
	var bs *ExerciseBestSet
	var bsW *hxWorkout
	var bsRank [3]float64
	for _, w := range ws {
		for _, s := range w.sets {
			r, ok := setRank(s, false)
			if !ok {
				continue
			}
			for i, n := range recordReps {
				if s.Reps >= n && (best[i] == nil || s.Weight > *best[i].Weight+bestTolerance) {
					wt := s.Weight
					best[i] = &ExerciseRecord{Reps: n, Weight: &wt, WorkoutID: &w.id, StartedAt: &w.start, TZOffsetMinutes: w.off, IsNew: isNew(w)}
				}
			}
			if bs == nil || beatsRank(r, bsRank) {
				bs, bsW, bsRank = &ExerciseBestSet{Weight: s.Weight, Reps: s.Reps}, w, r
			}
		}
	}
	for i, n := range recordReps {
		if best[i] == nil {
			sum.Records = append(sum.Records, ExerciseRecord{Reps: n})
			continue
		}
		ids[*best[i].WorkoutID] = true
		sum.Records = append(sum.Records, *best[i])
	}
	if bs != nil && bsRank[0] == 1 {
		v := round2(bsRank[1])
		sum.Est1RM = &v
		ids[bsW.id] = true
	}
	if bs != nil {
		bs.WorkoutID, bs.StartedAt, bs.TZOffsetMinutes = bsW.id, bsW.start, bsW.off
		sum.BestSet = bs
	}
	return hxRecords{sum, ids}
}

func sortedIDs(ids map[int64]bool) []int64 {
	out := make([]int64, 0, len(ids))
	for id := range ids {
		out = append(out, id)
	}
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

// ExerciseSummary answers the exercise page's header block. An unknown exercise, or one the
// user never logged, is the empty summary rather than an error.
func (s *WorkoutStore) ExerciseSummary(uid, exerciseID int64, cut RangeCutoffs) (ExerciseSummary, error) {
	ws, equipment, err := s.loadExerciseWorkouts(uid, exerciseID)
	if err != nil {
		return ExerciseSummary{}, err
	}
	bw := isBodyweight(ws, equipment)
	r := rollups(ws, bw)
	sum := r.summary
	sum.Bodyweight = bw
	if bw && sum.BodyweightRecords == nil {
		sum.BodyweightRecords = &BodyweightRecords{}
	}
	if !bw && len(sum.Records) == 0 {
		for _, n := range recordReps {
			sum.Records = append(sum.Records, ExerciseRecord{Reps: n})
		}
	}
	sum.RecordWorkoutIDs = sortedIDs(r.ids)
	sum.Recent = []ExerciseWorkoutEntry{}
	for i := len(ws) - 1; i >= 0 && len(sum.Recent) < 3; i-- {
		sum.Recent = append(sum.Recent, entryOf(ws[i], r.ids))
	}
	if len(sum.Recent) > 0 {
		last := sum.Recent[0]
		sum.Last = &last
	}
	counts := map[string]int{"30": 0, "90": 0, "365": 0, "all": len(ws)}
	for _, w := range ws {
		if w.day >= cut.D30 {
			counts["30"]++
		}
		if w.day >= cut.D90 {
			counts["90"]++
		}
		if w.day >= cut.D365 {
			counts["365"]++
		}
	}
	sum.RangeCounts = counts
	return sum, nil
}

// ExerciseWorkouts pages the workouts that logged the exercise, newest first.
func (s *WorkoutStore) ExerciseWorkouts(uid, exerciseID int64, offset, limit int) ([]ExerciseWorkoutEntry, error) {
	ws, equipment, err := s.loadExerciseWorkouts(uid, exerciseID)
	if err != nil {
		return nil, err
	}
	ids := rollups(ws, isBodyweight(ws, equipment)).ids
	out := []ExerciseWorkoutEntry{}
	for i := len(ws) - 1 - offset; i >= 0 && len(out) < limit; i-- {
		out = append(out, entryOf(ws[i], ids))
	}
	return out, nil
}

func isoWeekStart(day string) string {
	t, err := time.Parse("2006-01-02", day)
	if err != nil {
		return day
	}
	return t.AddDate(0, 0, -((int(t.Weekday()) + 6) % 7)).Format("2006-01-02")
}

// ExerciseProgress returns one point per workout, or per ISO week and then per month when a
// range holds more than 150 points. sinceDay is the first local day in range; "" is all time.
// Records are judged over all history, never just the range.
func (s *WorkoutStore) ExerciseProgress(uid, exerciseID int64, sinceDay string) (ExerciseProgress, error) {
	ws, equipment, err := s.loadExerciseWorkouts(uid, exerciseID)
	if err != nil {
		return ExerciseProgress{}, err
	}
	bw := isBodyweight(ws, equipment)
	ids := rollups(ws, bw).ids
	res := ExerciseProgress{Bucket: "workout", Points: []ExerciseProgressPoint{}}
	if len(ws) > 0 {
		l := ws[len(ws)-1]
		res.LastStartedAt, res.LastTZOffsetMinutes = &l.start, l.off
	}
	var in []*hxWorkout
	for _, w := range ws {
		if sinceDay == "" || w.day >= sinceDay {
			in = append(in, w)
		}
	}
	primary := func(m hxMetrics) float64 {
		if bw {
			return float64(m.bestReps)
		}
		if m.est != nil {
			return *m.est
		}
		return m.maxWeight
	}
	if len(in) <= maxBucketPoints {
		for _, w := range in {
			m := metricsOf(w, bw)
			res.Points = append(res.Points, ExerciseProgressPoint{
				WorkoutID: w.id, Name: w.name, StartedAt: w.start, TZOffsetMinutes: w.off, Sets: w.sets,
				Est1RM: m.est, MaxWeight: m.maxWeight, Volume: m.volume, BestReps: m.bestReps,
				TotalReps: m.totalReps, MaxAdded: m.maxAdded, IsRecord: ids[w.id], Count: 1,
			})
		}
		return res, nil
	}
	group := func(key func(*hxWorkout) string) ([]string, map[string][]*hxWorkout) {
		m := map[string][]*hxWorkout{}
		var keys []string
		for _, w := range in {
			k := key(w)
			if _, ok := m[k]; !ok {
				keys = append(keys, k)
			}
			m[k] = append(m[k], w)
		}
		sort.Strings(keys)
		return keys, m
	}
	res.Bucket = "week"
	keys, buckets := group(func(w *hxWorkout) string { return isoWeekStart(w.day) })
	if len(keys) > maxBucketPoints {
		res.Bucket = "month"
		keys, buckets = group(func(w *hxWorkout) string { return w.day[:7] + "-01" })
	}
	for _, k := range keys {
		var p ExerciseProgressPoint
		var bestW *hxWorkout
		var bestV float64
		for _, w := range buckets[k] {
			m := metricsOf(w, bw)
			if v := primary(m); bestW == nil || v > bestV {
				bestW, bestV = w, v
			}
			if m.est != nil && (p.Est1RM == nil || *m.est > *p.Est1RM) {
				e := *m.est
				p.Est1RM = &e
			}
			p.MaxWeight = math.Max(p.MaxWeight, m.maxWeight)
			p.Volume = math.Max(p.Volume, m.volume)
			p.BestReps = max(p.BestReps, m.bestReps)
			p.TotalReps = max(p.TotalReps, m.totalReps)
			p.MaxAdded = math.Max(p.MaxAdded, m.maxAdded)
			p.IsRecord = p.IsRecord || ids[w.id]
			p.Count++
		}
		p.WorkoutID, p.Name, p.StartedAt, p.TZOffsetMinutes, p.Sets = bestW.id, bestW.name, bestW.start, bestW.off, bestW.sets
		p.BucketDay = k
		res.Points = append(res.Points, p)
	}
	return res, nil
}
