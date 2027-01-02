package stores

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/models"
)

const (
	// smallCatalogPath is slug and category of 72 of them: a server whose copy of the catalog is small.
	smallCatalogPath = "testdata/small_catalog.tsv"
	// fullCatalogPath is slug, equipment, category and name of every exercise open-exercise-db publishes
	// (exercises.en of its v1 snapshot, generated 2026-12-08).
	fullCatalogPath = "testdata/oedb_catalog.tsv"
)

type catalogRow struct{ Slug, Equipment, Category, Name string }

func readFullCatalog(t *testing.T) []catalogRow {
	t.Helper()
	raw, err := os.ReadFile(fullCatalogPath)
	if err != nil {
		t.Fatal(err)
	}
	var rows []catalogRow
	for _, line := range strings.Split(strings.TrimSpace(strings.ReplaceAll(string(raw), "\r", "")), "\n") {
		f := strings.Split(line, "\t")
		if len(f) != 4 {
			t.Fatalf("bad catalog line %q", line)
		}
		rows = append(rows, catalogRow{f[0], f[1], f[2], f[3]})
	}
	return rows
}

func readSmallCatalog(t *testing.T) []catalogRow {
	t.Helper()
	raw, err := os.ReadFile(smallCatalogPath)
	if err != nil {
		t.Fatal(err)
	}
	bySlug := map[string]catalogRow{}
	for _, r := range readFullCatalog(t) {
		bySlug[r.Slug] = r
	}
	var rows []catalogRow
	for _, line := range strings.Split(strings.TrimSpace(strings.ReplaceAll(string(raw), "\r", "")), "\n") {
		slug, _, _ := strings.Cut(line, "\t")
		r, ok := bySlug[slug]
		if !ok {
			t.Fatalf("%q is not in the full catalog", slug)
		}
		rows = append(rows, r)
	}
	return rows
}

func insertCatalog(t *testing.T, conn *sql.DB, rows []catalogRow) {
	t.Helper()
	for _, e := range rows {
		if _, err := conn.Exec(`INSERT INTO exercises (name, slug, equipment, category, tracking_type) VALUES (?, ?, ?, ?, ?)`,
			e.Name, e.Slug, e.Equipment, e.Category, DefaultTrackingType(e.Category, e.Slug)); err != nil {
			t.Fatal(err)
		}
	}
}

// plannedLift is one exercise of a built plan with what the catalog says about it.
type plannedLift struct {
	catalogRow
	models.CreateProgramExerciseReq
}

// planner builds plans against rows without a database, so the whole answer space can be walked.
func planner(rows []catalogRow) func(StarterAnswers) ([][]plannedLift, error) {
	bySlug := map[string]int64{}
	for i, r := range rows {
		bySlug[r.Slug] = int64(i + 1)
	}
	return func(a StarterAnswers) ([][]plannedLift, error) {
		req, err := BuildStarter(a, func(p starterPick) (starterMatch, bool) {
			id, ok := bySlug[p.Slug]
			if !ok {
				return starterMatch{}, false
			}
			r := rows[id-1]
			return starterMatch{id, DefaultTrackingType(r.Category, r.Slug)}, true
		})
		var days [][]plannedLift
		for _, d := range req.Days {
			var day []plannedLift
			for _, ex := range d.Exercises {
				day = append(day, plannedLift{rows[ex.ExerciseID-1], ex})
			}
			days = append(days, day)
		}
		return days, err
	}
}

var (
	starterGoals  = []string{"", "build_muscle", "get_stronger", "lose_weight", "stay_consistent"}
	starterLevels = []string{"", "new", "some", "experienced"}
	fullGym       = []string{"barbell", "dumbbell", "machine", "cable", "kettlebells", "e-z-curl-bar", "exercise-ball", "medicine-ball"}
)

// equipmentSets is every subset of the equipment that adds an exercise (the other three options are
// covered alone, by commonEquipment).
func equipmentSets() [][]string {
	kit := slices.DeleteFunc(slices.Clone(CustomEquipment), func(e string) bool {
		return e == "body-only" || e == "foam-roll" || e == "other"
	})
	var sets [][]string
	for bits := 0; bits < 1<<len(kit); bits++ {
		var s []string
		for i, e := range kit {
			if bits&(1<<i) != 0 {
				s = append(s, e)
			}
		}
		sets = append(sets, s)
	}
	return sets
}

// commonEquipment is the sets worth walking with the slower rules: nothing, each alone, and the
// kits people have.
func commonEquipment() [][]string {
	sets := [][]string{nil, fullGym, {"barbell", "dumbbell"}, {"machine", "cable"}, {"dumbbell", "bands"}, {"dumbbell", "kettlebells"}, {"barbell", "bands"}}
	for _, e := range CustomEquipment {
		sets = append(sets, []string{e})
	}
	return sets
}

func eachAnswer(equipment [][]string, f func(a StarterAnswers, label string)) {
	for _, eq := range equipment {
		for days := 2; days <= 6; days++ {
			for _, goal := range starterGoals {
				for _, level := range starterLevels {
					f(StarterAnswers{Goal: goal, Experience: level, DaysPerWeek: days, Equipment: eq},
						fmt.Sprintf("goal=%q level=%q days=%d equipment=%v", goal, level, days, eq))
				}
			}
		}
	}
}

func hasAny(have []string, want ...string) bool {
	return slices.ContainsFunc(want, func(w string) bool { return slices.Contains(have, w) })
}

func slugHas(slug string, words ...string) bool {
	return slices.ContainsFunc(words, func(w string) bool { return strings.Contains(slug, w) })
}

func noKit(r catalogRow) bool { return r.Equipment == "body-only" || r.Equipment == "none" }

func needsPullUpBar(slug string) bool {
	return slugHas(slug, "pullup", "pull-up", "chin-up", "hanging")
}

func slugsOf(day []plannedLift) []string {
	var s []string
	for _, l := range day {
		s = append(s, l.Slug)
	}
	return s
}

func planText(days [][]plannedLift) string {
	var b strings.Builder
	for _, d := range days {
		for _, l := range d {
			fmt.Fprintf(&b, "%s %dx%d/%ds rest %d; ", l.Slug, len(l.Sets), l.Sets[0].TargetReps, l.Sets[0].TargetDuration, l.RestSeconds)
		}
		b.WriteString("\n")
	}
	return b.String()
}

func TestStarterPicksExistInTheFullCatalog(t *testing.T) {
	bySlug := map[string]catalogRow{}
	for _, r := range readFullCatalog(t) {
		bySlug[r.Slug] = r
	}
	for name, slot := range starterSlots {
		for _, group := range append(slices.Clone(slot.Trained), slot.Novice...) {
			for _, p := range group {
				r, ok := bySlug[p.Slug]
				if !ok {
					t.Errorf("%s: no catalog exercise %q", name, p.Slug)
					continue
				}
				if p.Name != strings.ToLower(r.Name) {
					t.Errorf("%s/%s: name fallback %q, catalog name %q", name, p.Slug, p.Name, r.Name)
				}
				if p.Equipment != r.Equipment && !(p.Equipment == "body-only" && r.Equipment == "none") {
					t.Errorf("%s/%s: offered for %q, catalog says %q", name, p.Slug, p.Equipment, r.Equipment)
				}
			}
		}
	}
	for n, split := range starterSplits {
		for _, days := range [][]starterDay{split.Trained, split.Simple} {
			if days != nil && len(days) != n {
				t.Errorf("%d-day split has %d days", n, len(days))
			}
			for _, d := range days {
				for _, s := range d.Slots {
					if _, ok := starterSlots[s]; !ok {
						t.Errorf("%s uses unknown slot %q", d.Name, s)
					}
				}
			}
		}
	}
}

// Every answer there is, every equipment subset included, gets a whole plan it can do.
func TestStarterEveryAnswerBuildsAndRespectsEquipment(t *testing.T) {
	plan := planner(readFullCatalog(t))
	eachAnswer(append(equipmentSets(), commonEquipment()...), func(a StarterAnswers, label string) {
		days, err := plan(a)
		if err != nil || len(days) != a.DaysPerWeek {
			t.Fatalf("%s: %d days, %v", label, len(days), err)
		}
		bench := hasAny(a.Equipment, "barbell", "machine", "cable")
		gym := hasAny(a.Equipment, "machine", "cable")
		for i, day := range days {
			if len(day) < 4 || len(day) > 6 {
				t.Errorf("%s: day %d has %d exercises %v", label, i+1, len(day), slugsOf(day))
			}
			seen := map[string]bool{}
			for _, l := range day {
				if seen[l.Slug] {
					t.Errorf("%s: day %d repeats %s", label, i+1, l.Slug)
				}
				seen[l.Slug] = true
				if !noKit(l.catalogRow) && !slices.Contains(a.Equipment, l.Equipment) {
					t.Errorf("%s: %s needs %s", label, l.Slug, l.Equipment)
				}
				if needsPullUpBar(l.Slug) && !gym {
					t.Errorf("%s: %s needs a bar to hang from", label, l.Slug)
				}
				if slugHas(l.Slug, "dips", "step-up", "box", "glute-ham") {
					t.Errorf("%s: %s needs a bench, box or pad", label, l.Slug)
				}
				if !bench && l.Slug != "standing-dumbbell-press" &&
					slugHas(l.Slug, "bench-press", "incline-dumbbell", "one-arm-dumbbell-row", "shoulder-press", "seated-side", "seated-bent", "hip-thrust", "skullcrusher", "split-squat") &&
					l.Slug != "shoulder-press-with-bands" {
					t.Errorf("%s: %s needs a bench", label, l.Slug)
				}
				for _, s := range l.Sets {
					timed := DefaultTrackingType(l.Category, l.Slug) == TrackingTime
					if timed != (s.TargetDuration > 0) || timed != (s.TargetReps == 0) || s.TargetWeight != 0 {
						t.Errorf("%s: %s has target %+v", label, l.Slug, s)
					}
				}
			}
		}
	})
}

// ACSM 2009: novices train 8-12 reps for 1-3 sets; the review of the first version found five barbell
// lifts on a beginner's first day and pull-ups for people with no bar.
func TestStarterNewLifterPlansAreBeginnerPlans(t *testing.T) {
	plan := planner(readFullCatalog(t))
	eachAnswer(commonEquipment(), func(a StarterAnswers, label string) {
		if a.Experience != "" && a.Experience != "new" {
			return
		}
		days, err := plan(a)
		if err != nil {
			t.Fatalf("%s: %v", label, err)
		}
		machines := hasAny(a.Equipment, "machine", "cable", "dumbbell")
		for i, day := range days {
			barbell := 0
			for _, l := range day {
				if l.Equipment == "barbell" {
					barbell++
				}
				if needsPullUpBar(l.Slug) || slugHas(l.Slug, "clean", "jerk", "snatch", "jump", "pushups", "side-plank", "barbell-deadlift", "front-") {
					t.Errorf("%s: %s is no beginner's exercise", label, l.Slug)
				}
				if n := len(l.Sets); n < 2 || n > 3 {
					t.Errorf("%s: %s has %d sets", label, l.Slug, n)
				}
				if r := l.Sets[0].TargetReps; r != 0 && l.Slug != "mountain-climbers" && (r < 8 || r > 12) {
					t.Errorf("%s: %s has %d reps", label, l.Slug, r)
				}
			}
			if barbell > 2 || 2*barbell > len(day) {
				t.Errorf("%s: day %d has %d barbell lifts %v", label, i+1, barbell, slugsOf(day))
			}
			if machines && (barbell > 1 || (i == 0 && barbell > 0)) {
				t.Errorf("%s: day %d has %d barbell lifts though simpler ones are at hand %v", label, i+1, barbell, slugsOf(day))
			}
		}
	})
}

func TestStarterPullUpsOnlyForExperiencedWithABar(t *testing.T) {
	plan := planner(readFullCatalog(t))
	found := false
	eachAnswer(commonEquipment(), func(a StarterAnswers, label string) {
		days, _ := plan(a)
		for _, day := range days {
			for _, l := range day {
				if !slugHas(l.Slug, "pullup", "chin-up") {
					continue
				}
				found = true
				if a.Experience != "experienced" {
					t.Errorf("%s: %s", label, l.Slug)
				}
				if l.Sets[0].TargetReps > 8 {
					t.Errorf("%s: %d pull-ups a set", label, l.Sets[0].TargetReps)
				}
			}
		}
	})
	if !found {
		t.Error("nobody gets pull-ups: the experienced full-gym plan should")
	}
}

// The patterns are read off the exercise names, not the template's own slot names.
func TestStarterWeekCoversSquatHingePushPull(t *testing.T) {
	patterns := map[string][]string{
		"squat": {"squat", "leg-press", "cable-deadlifts", "lunge", "leg-extensions"},
		"hinge": {"romanian-deadlift", "barbell-deadlift", "legged-dumbbell-deadlift", "legged-deadlift", "one-legged-deadlift", "good-morning", "pull-through", "bridge"},
		"push":  {"press", "push-up", "pushups"},
		"pull":  {"-row", "pulldown", "pullup", "chin-up", "pull-apart", "back-flyes", "superman"},
	}
	plan := planner(readFullCatalog(t))
	eachAnswer(commonEquipment(), func(a StarterAnswers, label string) {
		days, err := plan(a)
		if err != nil {
			t.Fatalf("%s: %v", label, err)
		}
		for name, words := range patterns {
			on := 0
			for _, day := range days {
				if slices.ContainsFunc(day, func(l plannedLift) bool { return slugHas(l.Slug, words...) }) {
					on++
				}
			}
			if on < 2 {
				t.Errorf("%s: %s on %d days, want at least 2 (ACSM 2026: each muscle group twice a week)\n%s", label, name, on, planText(days))
			}
		}
	})
}

func TestStarterDaysOrderAndVariety(t *testing.T) {
	plan := planner(readFullCatalog(t))
	core := []string{"sit-up", "crunch", "leg-raise", "dead-bug", "pull-in", "rollout", "mountain-climbers"}
	small := []string{"curl", "lateral-raise", "triceps", "calf", "shrug", "kickback"}
	eachAnswer(commonEquipment(), func(a StarterAnswers, label string) {
		days, _ := plan(a)
		for i, day := range days {
			if slugHas(day[0].Slug, append(slices.Concat(core, small), "superman")...) {
				t.Errorf("%s: day %d opens with %s", label, i+1, day[0].Slug)
			}
			seenCore := false
			for _, l := range day {
				isCore := l.Slug == "plank" || slugHas(l.Slug, core...)
				if seenCore && !isCore && l.Slug != "overhead-slam" {
					t.Errorf("%s: day %d has %s after core work %v", label, i+1, l.Slug, slugsOf(day))
				}
				seenCore = seenCore || isCore
			}
			for j := range days[:i] {
				if slices.Equal(slugsOf(day), slugsOf(days[j])) {
					t.Errorf("%s: days %d and %d are the same session %v", label, j+1, i+1, slugsOf(day))
				}
			}
		}
	})
}

// Someone's first leg move of the day is one they know from sight; the hip hinge comes later in the day.
func TestStarterNewLifterNeverOpensOnAHinge(t *testing.T) {
	plan := planner(readFullCatalog(t))
	eachAnswer(append(equipmentSets(), commonEquipment()...), func(a StarterAnswers, label string) {
		if a.Experience != "" && a.Experience != "new" {
			return
		}
		days, _ := plan(a)
		for i, day := range days {
			if slugHas(day[0].Slug, "pull-through", "deadlift", "good-morning", "bridge") && day[0].Slug != "cable-deadlifts" {
				t.Errorf("%s: day %d opens with %s", label, i+1, day[0].Slug)
			}
		}
	})
}

// Lose weight is told apart by what is in it, not only by its reps, whatever the week looks like.
func TestStarterLoseWeightHasAFinisher(t *testing.T) {
	plan := planner(readFullCatalog(t))
	eachAnswer(commonEquipment(), func(a StarterAnswers, label string) {
		days, _ := plan(a)
		n := 0
		for _, day := range days {
			if slugHas(day[len(day)-1].Slug, "mountain-climbers", "overhead-slam") {
				n++
			}
		}
		if (a.Goal == "lose_weight") != (n > 0) {
			t.Errorf("%s: %d finishers", label, n)
		}
	})
}

func TestStarterGoalsAndLevelsDiffer(t *testing.T) {
	plan := planner(readFullCatalog(t))
	differ := func(label string, plans map[string]string) {
		for a, x := range plans {
			for b, y := range plans {
				if a < b && x == y {
					t.Errorf("%s: %s and %s get the same plan", label, a, b)
				}
			}
		}
	}
	for _, eq := range commonEquipment() {
		for days := 2; days <= 6; days++ {
			for _, level := range starterLevels {
				plans := map[string]string{}
				for _, goal := range starterGoals[1:] {
					d, _ := plan(StarterAnswers{Goal: goal, Experience: level, DaysPerWeek: days, Equipment: eq})
					plans[goal] = planText(d)
				}
				differ(fmt.Sprintf("days=%d level=%q equipment=%v", days, level, eq), plans)
			}
			for _, goal := range starterGoals {
				plans := map[string]string{}
				for _, level := range starterLevels[1:] {
					d, _ := plan(StarterAnswers{Goal: goal, Experience: level, DaysPerWeek: days, Equipment: eq})
					plans[level] = planText(d)
				}
				differ(fmt.Sprintf("days=%d goal=%q equipment=%v", days, goal, eq), plans)
			}
		}
	}
}

// Nobody who owns weights is sent to do air squats or low-rep push-ups for strength.
func TestStarterLoadsBeatBodyweight(t *testing.T) {
	plan := planner(readFullCatalog(t))
	eachAnswer(commonEquipment(), func(a StarterAnswers, label string) {
		days, _ := plan(a)
		trained := a.Experience == "some" || a.Experience == "experienced"
		for _, day := range days {
			for _, l := range day {
				if trained && l.Slug == "bodyweight-squat" && hasAny(a.Equipment, "barbell", "dumbbell", "machine", "kettlebells", "bands") {
					t.Errorf("%s: air squats", label)
				}
				if trained && a.Goal == "get_stronger" && slugHas(l.Slug, "pushups", "push-up-") &&
					hasAny(a.Equipment, "barbell", "dumbbell", "machine", "cable", "kettlebells") {
					t.Errorf("%s: %s in a strength plan with weights", label, l.Slug)
				}
				if noKit(l.catalogRow) && !needsPullUpBar(l.Slug) && l.Sets[0].TargetReps > 0 && l.Sets[0].TargetReps < 8 {
					t.Errorf("%s: %s for %d reps", label, l.Slug, l.Sets[0].TargetReps)
				}
			}
		}
	})
}

func TestStarterNothingChosenIsABodyweightBeginnerPlan(t *testing.T) {
	plan := planner(readFullCatalog(t))
	for days := 2; days <= 6; days++ {
		nothing, err := plan(StarterAnswers{DaysPerWeek: days})
		if err != nil {
			t.Fatal(err)
		}
		same, _ := plan(StarterAnswers{Goal: "build_muscle", Experience: "new", DaysPerWeek: days, Equipment: []string{"body-only"}})
		if planText(nothing) != planText(same) {
			t.Errorf("%d days: nothing chosen =\n%swant a new lifter's bodyweight plan\n%s", days, planText(nothing), planText(same))
		}
	}
}

// Bands and balls change the plan. A foam roller is for recovery and "other" could be anything, so
// neither adds an exercise.
func TestStarterEquipmentOptionsCount(t *testing.T) {
	plan := planner(readFullCatalog(t))
	for _, level := range starterLevels {
		base, _ := plan(StarterAnswers{Experience: level, DaysPerWeek: 3})
		for _, e := range CustomEquipment {
			got, _ := plan(StarterAnswers{Experience: level, DaysPerWeek: 3, Equipment: []string{e}})
			wantSame := slices.Contains([]string{"body-only", "foam-roll", "other"}, e)
			if e == "e-z-curl-bar" {
				continue // Only arm days use it, and a 3-day plan may have none.
			}
			if same := planText(base) == planText(got); same != wantSame {
				t.Errorf("level %q: %s gives the same plan as nothing: %v", level, e, same)
			}
		}
	}
}

func TestCreateStarterOnTheFullCatalog(t *testing.T) {
	conn := testDB(t)
	insertCatalog(t, conn, readFullCatalog(t))
	if _, err := conn.Exec(`UPDATE exercises SET instructions = '["Sit down.","Press."]' WHERE slug = 'leg-press'`); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`INSERT INTO exercise_translations (exercise_id, locale, name, instructions)
		SELECT id, 'es', 'Prensa', '["Siéntate.","Empuja."]' FROM exercises WHERE slug = 'leg-press'`); err != nil {
		t.Fatal(err)
	}
	ps := NewProgramStore(conn)
	uid := newUser(t, conn, "a@example.com")
	a := StarterAnswers{Experience: "new", DaysPerWeek: 3, Equipment: fullGym}
	p, created, err := ps.CreateStarter(uid, "00000000-0000-4000-8000-000000000001", a, "en")
	if err != nil || !created {
		t.Fatal(created, err)
	}
	first := p.Days[0].Exercises[0].Exercise
	if first.Name != "Leg Press" || !slices.Equal(first.Instructions, []string{"Sit down.", "Press."}) {
		t.Errorf("first exercise = %q with steps %v", first.Name, first.Instructions)
	}
	es, err := ps.List(uid, ProgramFilter{Limit: 10}, "es")
	if err != nil {
		t.Fatal(err)
	}
	if got := es[0].Days[0].Exercises[0].Exercise; !slices.Equal(got.Instructions, []string{"Siéntate.", "Empuja."}) {
		t.Errorf("Spanish steps = %v", got.Instructions)
	}
	if got := p.Days[0].Exercises[1].Exercise.Instructions; len(got) != 0 {
		t.Errorf("an exercise without steps carries %v", got)
	}

	plank := func(p models.Program) *models.ProgramSet {
		for _, d := range p.Days {
			for _, ex := range d.Exercises {
				if ex.Exercise.Name == "Plank" {
					return &ex.Sets[0]
				}
			}
		}
		t.Fatal("no plank in the plan")
		return nil
	}
	if s := plank(p); s.TargetDuration != 20 || s.TargetReps != 0 {
		t.Errorf("plank target = %+v, want 20 seconds", s)
	}
	// Someone who logs planks as reps gets a rep target.
	var plankID int64
	conn.QueryRow(`SELECT id FROM exercises WHERE slug = 'plank'`).Scan(&plankID)
	if _, err := NewExerciseStore(conn).SetTrackingOverride(uid, plankID, TrackingReps, "en"); err != nil {
		t.Fatal(err)
	}
	p, _, err = ps.CreateStarter(uid, "00000000-0000-4000-8000-000000000002", a, "en")
	if err != nil {
		t.Fatal(err)
	}
	if s := plank(p); s.TargetDuration != 0 || s.TargetReps == 0 {
		t.Errorf("overridden plank target = %+v, want reps", s)
	}
}

func machine(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "machine"}
}

// A renamed slug is still found by its name; a custom, hidden or merged row never is.
func TestCatalogMatchFallsBackToTheName(t *testing.T) {
	conn := testDB(t)
	uid := newUser(t, conn, "a@example.com")
	ps := NewProgramStore(conn)
	conn.Exec(`INSERT INTO exercises (name, slug, equipment, owner_user_id) VALUES ('Leg press (mine)', 'leg-press', 'machine', ?)`, uid)
	conn.Exec(`INSERT INTO exercises (name, slug, equipment) VALUES ('Leg Press', 'leg-press-45', 'machine')`)
	var want int64
	conn.QueryRow(`SELECT id FROM exercises WHERE slug = 'leg-press-45'`).Scan(&want)
	m, err := ps.catalogMatch(uid, machine("leg-press", "leg press"))
	if err != nil || m == nil || m.ID != want {
		t.Fatalf("match = %+v %v, want id %d", m, err, want)
	}
	conn.Exec(`UPDATE exercises SET upstream_missing_at = CURRENT_TIMESTAMP WHERE id = ?`, want)
	if m, err := ps.catalogMatch(uid, machine("leg-press", "leg press")); err != nil || m != nil {
		t.Errorf("hidden row matched: %+v %v", m, err)
	}
}

// Against 72 exercises a plan degrades, repeating exercises across days and holding
// fewer a day, before it fails. A change to a template or to those 72 that moves a row fails here.
func TestStarterAgainstASmallCatalog(t *testing.T) {
	rows := readSmallCatalog(t)
	if len(rows) != 72 {
		t.Fatalf("the small catalog holds %d exercises, this test was written for 72", len(rows))
	}
	plan := planner(rows)
	eachAnswer([][]string{nil, {"body-only"}, fullGym, {"barbell", "dumbbell"}, {"barbell"}, {"dumbbell"}, {"kettlebells"}, {"cable"}}, func(a StarterAnswers, label string) {
		days, err := plan(a)
		if err != nil || len(days) != a.DaysPerWeek {
			t.Errorf("%s: %d days, %v", label, len(days), err)
			return
		}
		for i, day := range days {
			slugs := slugsOf(day)
			slices.Sort(slugs)
			if len(day) < minStarterExercises || len(slices.Compact(slugs)) != len(day) {
				t.Errorf("%s: day %d = %v", label, i+1, slugs)
			}
		}
	})
	// Without its floor moves there is no bodyweight plan to give.
	loaded := slices.DeleteFunc(slices.Clone(rows), func(r catalogRow) bool { return r.Equipment == "body-only" || r.Equipment == "none" })
	if _, err := planner(loaded)(StarterAnswers{DaysPerWeek: 3}); !errors.Is(err, ErrStarterUnavailable) {
		t.Errorf("bodyweight without floor moves: %v, want ErrStarterUnavailable", err)
	}
}

func TestBuildStarterRefusesUnknownDayCounts(t *testing.T) {
	plan := planner(readFullCatalog(t))
	for _, days := range []int{0, 1, 7} {
		if _, err := plan(StarterAnswers{DaysPerWeek: days, Equipment: fullGym}); !errors.Is(err, ErrStarterUnavailable) {
			t.Errorf("%d days: err = %v", days, err)
		}
	}
}

// Every name a plan can be given has a Spanish form, and only the names change.
func TestStarterNamesFollowTheReader(t *testing.T) {
	plan := func(locale string, days int, level string) models.CreateProgramRequest {
		id := int64(0)
		req, err := BuildStarter(StarterAnswers{Experience: level, DaysPerWeek: days, Equipment: fullGym}, func(starterPick) (starterMatch, bool) {
			id++
			return starterMatch{ID: id}, true
		})
		if err != nil {
			t.Fatal(err)
		}
		nameStarter(&req, locale)
		return req
	}
	for days := 2; days <= 6; days++ {
		for _, level := range []string{"new", "some"} {
			en, es := plan("en", days, level), plan("es-MX", days, level)
			if en.Name != starterName || es.Name != "Plan inicial" {
				t.Errorf("plan names %q, %q", en.Name, es.Name)
			}
			seen := map[string]bool{}
			for i := range en.Days {
				if es.Days[i].Name == en.Days[i].Name || seen[es.Days[i].Name] {
					t.Errorf("%d days, %s: day %q reads %q in Spanish", days, level, en.Days[i].Name, es.Days[i].Name)
				}
				seen[es.Days[i].Name] = true
			}
		}
	}
	if pt := plan("pt", 3, "new"); pt.Days[0].Name != "Full body A" {
		t.Errorf("a language without names reads %q", pt.Days[0].Name)
	}
}
