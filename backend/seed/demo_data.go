package seed

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"math"
	"math/rand"
	"slices"
	"strings"
	"time"
)

// Everything here is sample data built relative to the moment it is made, so a demo that is
// rebuilt never ages (fly/reset.sh, ResetDemo). None of it is a real person's.

// The demo account lives ten hours behind UTC: its "today" is today or yesterday for a visitor
// anywhere from Honolulu to Kiribati, so no workout or weigh-in of its is ever in a visitor's future.
const (
	demoZone          = "Pacific/Honolulu"
	demoOffsetMinutes = -10 * 60
)

var (
	demoLocation = time.FixedZone(demoZone, demoOffsetMinutes*60)
	// The zone furthest ahead. The food diary is read one day at a time, by the visitor's own day,
	// so it is filled up to the latest today there is.
	latestLocation = time.FixedZone("UTC+14", 14*60*60)
)

const (
	demoDaysPerWeek = 4
	demoWeeks       = 10
	demoWeightDays  = 90
	demoFoodDays    = 28
)

type demoEx struct {
	slugs    []string // catalog slugs, tried in order
	sets     int
	reps     int
	from, to float64 // lbs: the first week's weight and today's
	superset int     // 0 = none; adjacent rows sharing a value are linked
	seconds  [2]int  // a timed set: the first week's and today's
	meters   [2]int  // a cardio set, with seconds
}

func slugs(s ...string) []string { return s }

type demoDay struct {
	name      string
	exercises []demoEx
}

var demoPlan = []demoDay{
	{"Upper A", []demoEx{
		{slugs: slugs("barbell-bench-press-medium-grip", "dumbbell-bench-press", "pushups"), sets: 4, reps: 6, from: 135, to: 165},
		{slugs: slugs("bent-over-barbell-row", "bent-over-two-dumbbell-row", "inverted-row"), sets: 4, reps: 8, from: 115, to: 140},
		{slugs: slugs("dumbbell-shoulder-press", "barbell-shoulder-press", "standing-military-press"), sets: 3, reps: 10, from: 35, to: 45},
		{slugs: slugs("triceps-pushdown", "bench-dips"), sets: 3, reps: 12, from: 45, to: 60, superset: 1},
		{slugs: slugs("hammer-curls", "alternate-hammer-curl", "barbell-curl"), sets: 3, reps: 10, from: 25, to: 35, superset: 1},
	}},
	{"Lower A", []demoEx{
		{slugs: slugs("barbell-squat", "barbell-full-squat", "bodyweight-squat"), sets: 4, reps: 5, from: 185, to: 235},
		{slugs: slugs("romanian-deadlift", "barbell-hip-thrust", "butt-lift-bridge"), sets: 3, reps: 8, from: 135, to: 175},
		{slugs: slugs("leg-press", "goblet-squat"), sets: 3, reps: 12, from: 230, to: 320},
		{slugs: slugs("standing-calf-raises", "seated-calf-raise"), sets: 3, reps: 15, from: 110, to: 140},
		{slugs: slugs("rowing-stationary", "bicycling-stationary", "running-treadmill", "jogging-treadmill"), sets: 1, seconds: [2]int{600, 600}, meters: [2]int{1900, 2300}},
	}},
	{"Upper B", []demoEx{
		{slugs: slugs("incline-dumbbell-press", "barbell-incline-bench-press-medium-grip", "incline-push-up"), sets: 4, reps: 8, from: 50, to: 65},
		{slugs: slugs("wide-grip-lat-pulldown", "pullups", "band-assisted-pull-up"), sets: 4, reps: 10, from: 110, to: 140},
		{slugs: slugs("seated-cable-rows", "alternating-kettlebell-row"), sets: 3, reps: 10, from: 110, to: 135},
		{slugs: slugs("side-lateral-raise", "alternating-deltoid-raise"), sets: 3, reps: 15, from: 15, to: 25, superset: 1},
		{slugs: slugs("face-pull", "barbell-rear-delt-row"), sets: 3, reps: 15, from: 40, to: 55, superset: 1},
		{slugs: slugs("barbell-curl", "alternate-incline-dumbbell-curl"), sets: 3, reps: 10, from: 55, to: 70},
	}},
	{"Lower B", []demoEx{
		{slugs: slugs("barbell-deadlift", "axle-deadlift", "cable-deadlifts"), sets: 3, reps: 5, from: 225, to: 285},
		{slugs: slugs("goblet-squat", "bodyweight-walking-lunge", "bodyweight-squat"), sets: 3, reps: 10, from: 45, to: 65},
		{slugs: slugs("lying-leg-curls", "seated-leg-curl", "ball-leg-curl"), sets: 3, reps: 12, from: 75, to: 100},
		{slugs: slugs("barbell-glute-bridge", "butt-lift-bridge"), sets: 3, reps: 10, from: 135, to: 185},
		{slugs: slugs("plank"), sets: 3, seconds: [2]int{40, 75}},
	}},
}

// CatalogPrimer makes sure the local exercises table holds the catalog, so the demo routine
// can find the exercises it references.
//
// Demo data is the only caller. Lyftr no longer seeds an exercise library: the demo account's
// routine references about twenty specific exercises, and they come from the catalog pass.
type CatalogPrimer interface {
	EnsureCatalog(ctx context.Context) error
}

// querier is what building the data needs: a transaction, so it lands whole or not at all.
type querier interface {
	Exec(query string, args ...any) (sql.Result, error)
	QueryRow(query string, args ...any) *sql.Row
}

// DemoData gives a demo account that has no workouts its sample data.
func DemoData(db *sql.DB, primer CatalogPrimer) {
	if primer == nil {
		log.Println("seed: no exercise catalog configured, skipping demo data")
		return
	}
	var userID int64
	if err := db.QueryRow(`SELECT id FROM users WHERE email = ?`, DemoEmail).Scan(&userID); err != nil {
		log.Printf("seed: demo user not found: %v", err)
		return
	}
	var wCount int
	if err := db.QueryRow(`SELECT COUNT(*) FROM workouts WHERE user_id = ?`, userID).Scan(&wCount); err != nil || wCount > 0 {
		return
	}
	primeDemoExercises(db, primer)

	tx, err := db.Begin()
	if err != nil {
		log.Printf("seed: demo data: %v", err)
		return
	}
	defer tx.Rollback()

	// Idempotency check
	if err := tx.QueryRow(`SELECT COUNT(*) FROM workouts WHERE user_id = ?`, userID).Scan(&wCount); err != nil || wCount > 0 {
		return
	}
	if err := buildDemoData(tx, userID, time.Now()); err != nil {
		log.Printf("seed: demo data: %v", err)
		return
	}
	if err := tx.Commit(); err != nil {
		log.Printf("seed: demo data: %v", err)
		return
	}
	log.Println("seed: demo data complete")
}

func buildDemoData(q querier, userID int64, now time.Time) error {
	if _, err := q.Exec(`UPDATE user_settings SET weight_unit = 'lbs', targets_chosen = 1, calorie_target = 2400, protein_target = 175,
		carb_target = 260, fat_target = 75, timezone = ?, goal = 'build_muscle', days_per_week = ?,
		experience = 'some', equipment = '["barbell","dumbbell","machine","cable"]' WHERE user_id = ?`,
		demoZone, demoDaysPerWeek, userID); err != nil {
		return fmt.Errorf("settings: %w", err)
	}
	programID, days, err := seedProgram(q, userID)
	if err != nil {
		return fmt.Errorf("program: %w", err)
	}
	if err := seedWorkouts(q, userID, programID, days, now); err != nil {
		return fmt.Errorf("workouts: %w", err)
	}
	if err := seedWeightLogs(q, userID, now); err != nil {
		return fmt.Errorf("weight: %w", err)
	}
	if err := seedFoodLogs(q, userID, now); err != nil {
		return fmt.Errorf("food: %w", err)
	}
	return nil
}

// lookupExercise finds the first of the slugs the catalog still lists. Never by id: ids differ
// from one install to the next.
func lookupExercise(q querier, candidates []string) (int64, bool) {
	for _, slug := range candidates {
		var id int64
		err := q.QueryRow(`SELECT id FROM exercises WHERE slug = ? AND owner_user_id IS NULL AND upstream_missing_at IS NULL`, slug).Scan(&id)
		if err == nil {
			return id, true
		}
	}
	return 0, false
}

type heldExercise struct {
	demoEx
	id    int64
	group any // superset_group, nil for none
}

type heldDay struct {
	name      string
	id        int64
	exercises []heldExercise
}

// resolveDay drops what the catalog does not hold, and unlinks a superset left with one member:
// a group of one is something the app never stores.
func resolveDay(q querier, day demoDay) heldDay {
	out := heldDay{name: day.name}
	members := map[int]int{}
	used := map[int64]bool{}
	for _, ex := range day.exercises {
		if id, ok := lookupExercise(q, ex.slugs); ok && !used[id] {
			used[id] = true
			members[ex.superset]++
			out.exercises = append(out.exercises, heldExercise{demoEx: ex, id: id})
		}
	}
	for i, ex := range out.exercises {
		if ex.superset != 0 && members[ex.superset] >= 2 {
			out.exercises[i].group = ex.superset
		}
	}
	return out
}

// weightAt is the weight this far (0 to 1) from the first week to today, on a 5 lb step.
func (e demoEx) weightAt(progress float64) float64 {
	return math.Round((e.from+(e.to-e.from)*progress)/5) * 5
}

func lerp(span [2]int, progress float64, step int) int {
	v := float64(span[0]) + float64(span[1]-span[0])*progress
	return int(math.Round(v/float64(step))) * step
}

func seedProgram(q querier, userID int64) (int64, []heldDay, error) {
	res, err := q.Exec(`INSERT INTO programs (user_id, name, notes) VALUES (?, ?, ?)`,
		userID, "Upper / Lower", "Sample program: four days a week, upper and lower body in turn.")
	if err != nil {
		return 0, nil, err
	}
	programID, _ := res.LastInsertId()

	var days []heldDay
	for _, plan := range demoPlan {
		day := resolveDay(q, plan)
		if len(day.exercises) == 0 {
			continue
		}
		res, err := q.Exec(`INSERT INTO program_days (program_id, order_index, is_rest_day, name) VALUES (?, ?, 0, ?)`,
			programID, len(days), day.name)
		if err != nil {
			return 0, nil, err
		}
		day.id, _ = res.LastInsertId()
		for order, ex := range day.exercises {
			res, err := q.Exec(
				`INSERT INTO program_exercises (program_id, program_day_id, exercise_id, order_index, superset_group) VALUES (?, ?, ?, ?, ?)`,
				programID, day.id, ex.id, order, ex.group)
			if err != nil {
				return 0, nil, err
			}
			pexID, _ := res.LastInsertId()
			for s := 1; s <= ex.sets; s++ {
				if _, err := q.Exec(
					`INSERT INTO program_sets (program_exercise_id, set_number, target_reps, target_weight, target_duration, target_distance) VALUES (?, ?, ?, ?, ?, ?)`,
					pexID, s, ex.reps, ex.weightAt(1), ex.seconds[1], ex.meters[1]); err != nil {
					return 0, nil, err
				}
			}
		}
		days = append(days, day)
	}
	if len(days) == 0 {
		return 0, nil, fmt.Errorf("the exercise catalog holds none of the demo's exercises")
	}
	return programID, days, nil
}

// sessionDaysAgo lists the days trained, oldest first, counted back from today: four a week, a few
// missed, and never all four in the week in progress, so there is one left. The last one is
// yesterday, so today's workout waits for the visitor. On a Monday it is today: yesterday belongs
// to the week before, and this week's bar would be empty.
func sessionDaysAgo(today time.Time) []int {
	sinceMonday := (int(today.Weekday()) + 6) % 7
	last := min(sinceMonday, 1)
	missed := map[int]bool{17: true, 40: true, 51: true}
	var ago []int
	for week := demoWeeks - 1; week >= 0; week-- {
		for _, d := range []int{5, 3, 2, 0} {
			if n := week*7 + d; !missed[n] {
				ago = append(ago, n+last)
			}
		}
	}
	first := slices.IndexFunc(ago, func(n int) bool { return n <= sinceMonday })
	if len(ago)-first >= demoDaysPerWeek {
		ago = slices.Delete(ago, first, first+1)
	}
	return ago
}

// sessionStart is half past five in the evening on that day, or, for a day still in progress,
// some time already past.
func sessionStart(day, now time.Time) time.Time {
	start := time.Date(day.Year(), day.Month(), day.Day(), 17, 30, 0, 0, demoLocation)
	if latest := now.Add(-90 * time.Minute); start.After(latest) {
		start = latest
	}
	if midnight := time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, demoLocation); start.Before(midnight) {
		start = midnight
	}
	return start.UTC().Truncate(time.Second)
}

func seedWorkouts(q querier, userID, programID int64, days []heldDay, now time.Time) error {
	rng := rand.New(rand.NewSource(42))
	today := now.In(demoLocation)
	ago := sessionDaysAgo(today)

	for i, n := range ago {
		day := days[i%len(days)]
		progress := 1 - float64(n)/float64(demoWeeks*7-1)

		res, err := q.Exec(
			`INSERT INTO workouts (user_id, name, notes, duration, started_at, tz_offset_minutes, program_id, program_day_id) VALUES (?, ?, '', ?, ?, ?, ?, ?)`,
			userID, day.name, 3300+rng.Intn(900),
			sessionStart(today.AddDate(0, 0, -n), now), demoOffsetMinutes, programID, day.id)
		if err != nil {
			return err
		}
		workoutID, _ := res.LastInsertId()

		for order, ex := range day.exercises {
			res, err := q.Exec(
				`INSERT INTO workout_exercises (workout_id, exercise_id, order_index, superset_group) VALUES (?, ?, ?, ?)`,
				workoutID, ex.id, order, ex.group)
			if err != nil {
				return err
			}
			wexID, _ := res.LastInsertId()
			for s := 1; s <= ex.sets; s++ {
				reps := ex.reps
				// The last set occasionally falls one rep short.
				if s == ex.sets && reps > 0 && rng.Intn(4) == 0 {
					reps--
				}
				seconds, meters := 0, 0
				if ex.seconds[1] > 0 {
					seconds = lerp(ex.seconds, progress, 5)
				}
				if ex.meters[1] > 0 {
					meters = lerp(ex.meters, progress, 50)
				}
				if _, err := q.Exec(
					`INSERT INTO sets (workout_exercise_id, set_number, reps, weight, duration, distance) VALUES (?, ?, ?, ?, ?, ?)`,
					wexID, s, reps, ex.weightAt(progress), seconds, meters); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func notAfter(t, latest time.Time) time.Time {
	if t.After(latest) {
		t = latest
	}
	return t.UTC().Truncate(time.Second)
}

// seedWeightLogs: 185 lbs drifting down to about 176, most mornings, today included.
func seedWeightLogs(q querier, userID int64, now time.Time) error {
	rng := rand.New(rand.NewSource(99))
	today := now.In(demoLocation)

	for ago := demoWeightDays - 1; ago >= 0; ago-- {
		// Missed weigh-ins.
		if missed := rng.Intn(100) < 18; missed && ago > 0 {
			continue
		}
		day := today.AddDate(0, 0, -ago)
		w := 185 - 9*float64(demoWeightDays-1-ago)/float64(demoWeightDays-1) + rng.Float64()*1.6 - 0.8
		morning := time.Date(day.Year(), day.Month(), day.Day(), 7, 30, 0, 0, demoLocation)
		if _, err := q.Exec(
			`INSERT INTO weight_logs (user_id, weight, notes, logged_at, logged_on) VALUES (?, ?, '', ?, ?)`,
			userID, math.Round(w*10)/10, notAfter(morning, now), day.Format("2006-01-02")); err != nil {
			return err
		}
	}
	return nil
}

type meal struct {
	meal, name                    string
	calories, protein, carbs, fat float64
}

var mealDays = [][]meal{
	{
		{"breakfast", "Eggs, oats and banana", 620, 40, 70, 20},
		{"lunch", "Chicken breast with rice and broccoli", 700, 58, 78, 14},
		{"snacks", "Greek yogurt and a protein shake", 370, 52, 28, 6},
		{"dinner", "Salmon with sweet potato and asparagus", 640, 46, 52, 27},
	},
	{
		{"breakfast", "Protein oats with blueberries", 540, 38, 72, 11},
		{"lunch", "Turkey and avocado wrap", 660, 46, 62, 25},
		{"snacks", "Cottage cheese and almonds", 340, 36, 14, 16},
		{"dinner", "Beef mince with pasta and tomato sauce", 790, 56, 86, 22},
	},
	{
		{"breakfast", "Scrambled eggs on wholemeal toast", 520, 34, 46, 22},
		{"lunch", "Tuna salad with quinoa", 610, 52, 56, 18},
		{"snacks", "Protein shake and an apple", 320, 34, 38, 4},
		{"dinner", "Chicken thighs with roast vegetables", 760, 58, 54, 32},
	},
}

// seedFoodLogs fills four weeks up to the latest today there is. A day that is still today for
// some visitor has no dinner yet.
func seedFoodLogs(q querier, userID int64, now time.Time) error {
	today := now.In(demoLocation)
	first := today.AddDate(0, 0, -demoFoodDays)
	last := now.In(latestLocation).Format("2006-01-02")

	for i := 0; ; i++ {
		day := first.AddDate(0, 0, i)
		date := day.Format("2006-01-02")
		if date > last {
			return nil
		}
		// A couple of days nobody wrote anything down.
		if i == 9 || i == 20 {
			continue
		}
		inProgress := date >= today.Format("2006-01-02")
		for hour, m := range mealDays[i%len(mealDays)] {
			if inProgress && m.meal == "dinner" {
				continue
			}
			eaten := time.Date(day.Year(), day.Month(), day.Day(), 8+hour*4, 0, 0, 0, demoLocation)
			// A row carries its own day, or the diary filters it out.
			if _, err := q.Exec(
				`INSERT INTO food_logs (user_id, name, meal, calories, protein, carbs, fat, logged_at, logged_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				userID, m.name, m.meal, m.calories, m.protein, m.carbs, m.fat, notAfter(eaten, now), date); err != nil {
				return err
			}
		}
	}
}

// primeDemoExercises makes sure the catalog the demo routine references is held locally. A
// failure is logged and skipped rather than fatal: a missing exercise is left out, and a demo
// account with most of its movements is far better than none. EnsureCatalog sends nothing
// when a catalog is already held.
func primeDemoExercises(db *sql.DB, primer CatalogPrimer) {
	var missing []string
	for _, day := range demoPlan {
		for _, ex := range day.exercises {
			if _, ok := lookupExercise(db, ex.slugs); !ok {
				missing = append(missing, ex.slugs[0])
			}
		}
	}
	if len(missing) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	if err := primer.EnsureCatalog(ctx); err != nil {
		log.Printf("seed: demo catalog (missing %s): %v", strings.Join(missing, ", "), err)
	}
}
