package stores

import (
	"errors"

	"github.com/Cawlumm/lyftr-backend/models"
)

// ErrStarterUnavailable: after skipping every exercise the catalog could not supply, some day of the
// plan held fewer than minStarterExercises, so there is no plan worth saving.
var ErrStarterUnavailable = errors.New("starter plan unavailable")

const minStarterExercises = 3

// starterPick is one way to fill a slot. Slug is tried first, then Name (a SQL LIKE pattern on the
// catalog name, as the demo seed does). Equipment is the catalog equipment value: a pick is eligible
// when the person has it, or when it is body-only.
type starterPick struct {
	Slug, Name, Equipment string
}

// starterSlot is a role in a session, listed in preference order. Compound slots get the heavier
// set scheme for the goal.
type starterSlot struct {
	Compound bool
	Picks    []starterPick
}

var starterSlots = map[string]starterSlot{
	"squat": {true, []starterPick{
		{"barbell-squat", "barbell squat", "barbell"},
		{"dumbbell-squat", "dumbbell squat", "dumbbell"},
		{"goblet-squat", "goblet squat", "kettlebells"},
		{"leg-press", "leg press", "machine"},
		{"bodyweight-squat", "bodyweight squat", "body-only"},
	}},
	"hinge": {true, []starterPick{
		{"romanian-deadlift", "romanian deadlift", "barbell"},
		{"barbell-deadlift", "barbell deadlift", "barbell"},
		{"stiff-legged-dumbbell-deadlift", "stiff-legged dumbbell deadlift", "dumbbell"},
		{"pull-through", "pull through", "cable"},
		{"butt-lift-bridge", "butt lift%", "body-only"},
	}},
	"hpush": {true, []starterPick{
		{"barbell-bench-press-medium-grip", "barbell bench press%", "barbell"},
		{"dumbbell-bench-press", "dumbbell bench press", "dumbbell"},
		{"machine-bench-press", "machine bench press", "machine"},
		{"cable-chest-press", "cable chest press", "cable"},
		{"pushups", "push%up%", "body-only"},
	}},
	"incline": {true, []starterPick{
		{"barbell-incline-bench-press-medium-grip", "barbell incline bench press%", "barbell"},
		{"incline-dumbbell-press", "incline dumbbell press", "dumbbell"},
		{"incline-push-up-medium", "incline push%up%", "body-only"},
		{"butterfly", "butterfly", "machine"},
	}},
	"vpush": {true, []starterPick{
		{"standing-military-press", "%military press%", "barbell"},
		{"barbell-shoulder-press", "barbell shoulder press", "barbell"},
		{"dumbbell-shoulder-press", "dumbbell shoulder press", "dumbbell"},
		{"seated-dumbbell-press", "seated dumbbell press", "dumbbell"},
		{"machine-shoulder-military-press", "machine shoulder%press", "machine"},
		{"cable-shoulder-press", "cable shoulder press", "cable"},
	}},
	"hpull": {true, []starterPick{
		{"bent-over-barbell-row", "bent over barbell row", "barbell"},
		{"bent-over-two-dumbbell-row", "bent over two-dumbbell row", "dumbbell"},
		{"one-arm-dumbbell-row", "one-arm dumbbell row", "dumbbell"},
		{"seated-cable-rows", "seated cable row%", "cable"},
		{"leverage-iso-row", "leverage iso row", "machine"},
	}},
	"vpull": {true, []starterPick{
		{"wide-grip-lat-pulldown", "wide-grip lat pulldown", "cable"},
		{"v-bar-pulldown", "v-bar pulldown", "cable"},
		{"pullups", "pullups", "body-only"},
		{"chin-up", "chin-up", "body-only"},
	}},
	"lunge": {false, []starterPick{
		{"dumbbell-lunges", "dumbbell lunges", "dumbbell"},
		{"barbell-lunge", "barbell lunge", "barbell"},
		{"split-squat-with-dumbbells", "split squat with dumbbells", "dumbbell"},
		{"leg-extensions", "leg extensions", "machine"},
		{"step-up-with-knee-raise", "step-up with knee raise", "body-only"},
	}},
	"quad": {false, []starterPick{
		{"leg-extensions", "leg extensions", "machine"},
		{"dumbbell-step-ups", "dumbbell step ups", "dumbbell"},
		{"barbell-step-ups", "barbell step ups", "barbell"},
		{"dumbbell-lunges", "dumbbell lunges", "dumbbell"},
		{"step-up-with-knee-raise", "step-up with knee raise", "body-only"},
	}},
	"hamstring": {false, []starterPick{
		{"lying-leg-curls", "lying leg curls", "machine"},
		{"seated-leg-curl", "seated leg curl", "machine"},
		{"stiff-legged-dumbbell-deadlift", "stiff-legged dumbbell deadlift", "dumbbell"},
		{"stiff-legged-barbell-deadlift", "stiff-legged barbell deadlift", "barbell"},
		{"natural-glute-ham-raise", "natural glute ham raise", "body-only"},
	}},
	"glute": {false, []starterPick{
		{"barbell-hip-thrust", "barbell hip thrust", "barbell"},
		{"barbell-glute-bridge", "barbell glute bridge", "barbell"},
		{"pull-through", "pull through", "cable"},
		{"butt-lift-bridge", "butt lift%", "body-only"},
	}},
	"calves": {false, []starterPick{
		{"standing-calf-raises", "standing calf raises", "machine"},
		{"standing-dumbbell-calf-raise", "standing dumbbell calf raise", "dumbbell"},
		{"standing-barbell-calf-raise", "standing barbell calf raise", "barbell"},
		{"calf-raise-on-a-dumbbell", "calf raise on a dumbbell", "dumbbell"},
	}},
	"lateral": {false, []starterPick{
		{"side-lateral-raise", "side lateral raise", "dumbbell"},
		{"seated-side-lateral-raise", "seated side lateral raise", "dumbbell"},
		{"cable-seated-lateral-raise", "cable seated lateral raise", "cable"},
	}},
	"reardelt": {false, []starterPick{
		{"reverse-flyes", "reverse flyes", "dumbbell"},
		{"face-pull", "face pull", "cable"},
		{"cable-rear-delt-fly", "cable rear delt fly", "cable"},
		{"barbell-rear-delt-row", "barbell rear delt row", "barbell"},
	}},
	"biceps": {false, []starterPick{
		{"barbell-curl", "barbell curl", "barbell"},
		{"dumbbell-bicep-curl", "dumbbell bicep curl", "dumbbell"},
		{"hammer-curls", "hammer curls", "dumbbell"},
		{"ez-bar-curl", "ez-bar curl", "e-z-curl-bar"},
		{"standing-biceps-cable-curl", "standing biceps cable curl", "cable"},
		{"machine-bicep-curl", "machine bicep curl", "machine"},
	}},
	"triceps": {false, []starterPick{
		{"triceps-pushdown", "triceps pushdown", "cable"},
		{"standing-dumbbell-triceps-extension", "standing dumbbell triceps extension", "dumbbell"},
		{"ez-bar-skullcrusher", "ez-bar skullcrusher", "e-z-curl-bar"},
		{"lying-triceps-press", "lying triceps press", "e-z-curl-bar"},
		{"machine-triceps-extension", "machine triceps extension", "machine"},
		{"bench-dips", "bench dips", "body-only"},
		{"dips-triceps-version", "dips - triceps version", "body-only"},
	}},
	"core": {false, []starterPick{
		{"cable-crunch", "cable crunch", "cable"},
		{"ab-crunch-machine", "ab crunch machine", "machine"},
		{"hanging-leg-raise", "hanging leg raise", "body-only"},
		{"crunches", "crunches", "body-only"},
		{"3-4-sit-up", "3/4 sit-up", "body-only"},
	}},
}

// starterUse names a slot in a day. Alt picks the second eligible exercise for the slot instead of
// the first, so a session B differs from a session A, and a slot used twice in a day gives two.
type starterUse struct {
	Slot string
	Alt  bool
}

type starterDay struct {
	Name  string
	Slots []starterUse
}

func use(slot string) starterUse    { return starterUse{slot, false} }
func useAlt(slot string) starterUse { return starterUse{slot, true} }

// Each day lists more slots than the longest session needs, in priority order, so a slot the catalog
// or the person's equipment cannot fill is skipped and the next one takes its place.
var (
	fullBodyA = starterDay{"Full body A", []starterUse{use("squat"), use("hpush"), use("hpull"), use("vpush"), use("hinge"), use("vpull"), use("core"), use("biceps")}}
	fullBodyB = starterDay{"Full body B", []starterUse{use("hinge"), use("incline"), use("vpull"), use("lunge"), useAlt("hpull"), use("lateral"), use("triceps"), use("core")}}
	fullBodyC = starterDay{"Full body C", []starterUse{useAlt("squat"), useAlt("hpush"), useAlt("hpull"), use("glute"), useAlt("vpush"), use("biceps"), use("triceps"), use("core")}}

	upperA = starterDay{"Upper A", []starterUse{use("hpush"), use("hpull"), use("vpush"), use("vpull"), use("triceps"), use("biceps"), use("lateral"), use("reardelt")}}
	upperB = starterDay{"Upper B", []starterUse{use("incline"), use("vpull"), useAlt("hpull"), useAlt("vpush"), use("reardelt"), useAlt("biceps"), useAlt("triceps"), use("lateral")}}
	lowerA = starterDay{"Lower A", []starterUse{use("squat"), use("hinge"), use("lunge"), use("hamstring"), use("calves"), use("core"), use("glute")}}
	lowerB = starterDay{"Lower B", []starterUse{use("hinge"), useAlt("squat"), use("glute"), use("quad"), useAlt("hamstring"), useAlt("calves"), use("core")}}

	pushA = starterDay{"Push A", []starterUse{use("hpush"), use("vpush"), use("incline"), use("lateral"), use("triceps"), useAlt("triceps"), useAlt("lateral")}}
	pullA = starterDay{"Pull A", []starterUse{use("vpull"), use("hpull"), use("reardelt"), use("biceps"), useAlt("hpull"), useAlt("biceps"), useAlt("vpull")}}
	legsA = starterDay{"Legs A", []starterUse{use("squat"), use("hinge"), use("lunge"), use("hamstring"), use("calves"), use("glute"), use("core")}}
	pushB = starterDay{"Push B", []starterUse{use("incline"), useAlt("vpush"), useAlt("hpush"), useAlt("lateral"), useAlt("triceps"), use("triceps"), use("lateral")}}
	pullB = starterDay{"Pull B", []starterUse{useAlt("hpull"), useAlt("vpull"), useAlt("reardelt"), useAlt("biceps"), use("biceps"), use("hpull"), use("vpull")}}
	legsB = starterDay{"Legs B", []starterUse{use("hinge"), useAlt("squat"), use("glute"), use("quad"), useAlt("hamstring"), useAlt("calves"), use("core")}}
)

var starterSplits = map[int][]starterDay{
	2: {fullBodyA, fullBodyB},
	3: {fullBodyA, fullBodyB, fullBodyC},
	4: {upperA, lowerA, upperB, lowerB},
	5: {pushA, pullA, legsA, upperA, lowerA},
	6: {pushA, pullA, legsA, pushB, pullB, legsB},
}

// starterScheme is the sets and reps for one exercise.
type starterScheme struct{ Sets, Reps int }

// starterSchemes maps a goal to the compound and accessory scheme. No target weights are written.
// An absent goal gets build_muscle's.
var starterSchemes = map[string][2]starterScheme{
	"build_muscle":    {{3, 8}, {3, 12}},
	"get_stronger":    {{4, 5}, {3, 8}},
	"lose_weight":     {{3, 10}, {3, 12}},
	"stay_consistent": {{3, 10}, {3, 12}},
}

const (
	starterName          = "Starter plan"
	starterRestCompound  = 120
	starterRestAccessory = 90
	starterStrongRest    = 180
)

// StarterAnswers is what BuildStarter reads from the request.
type StarterAnswers struct {
	Goal, Experience string
	DaysPerWeek      int
	Equipment        []string
}

// BuildStarter turns the answers into a program request. resolve maps a pick to a catalog
// exercise id and reports whether the catalog has it; a pick it cannot resolve is skipped, as is
// any slot with no eligible pick. ErrStarterUnavailable if a day ends up under minStarterExercises
// (or the day count has no template).
func BuildStarter(a StarterAnswers, resolve func(starterPick) (int64, bool)) (models.CreateProgramRequest, error) {
	days, ok := starterSplits[a.DaysPerWeek]
	if !ok {
		return models.CreateProgramRequest{}, ErrStarterUnavailable
	}
	have := map[string]bool{"body-only": true}
	for _, e := range a.Equipment {
		have[e] = true
	}
	perDay := 6
	if a.Experience == "new" {
		perDay = 5
	}
	scheme, ok := starterSchemes[a.Goal]
	if !ok {
		scheme = starterSchemes["build_muscle"]
	}

	req := models.CreateProgramRequest{Name: starterName, Notes: ""}
	for _, d := range days {
		day := models.CreateProgramDayReq{Name: d.Name, Exercises: []models.CreateProgramExerciseReq{}}
		used := map[int64]bool{}
		for _, u := range d.Slots {
			if len(day.Exercises) >= perDay {
				break
			}
			slot := starterSlots[u.Slot]
			var found []int64
			for _, p := range slot.Picks {
				if !have[p.Equipment] {
					continue
				}
				id, ok := resolve(p)
				if !ok || used[id] {
					continue
				}
				found = append(found, id)
				if len(found) == 2 {
					break
				}
			}
			if len(found) == 0 {
				continue
			}
			id := found[0]
			if u.Alt && len(found) > 1 {
				id = found[1]
			}
			used[id] = true
			sc, rest := scheme[1], starterRestAccessory
			if slot.Compound {
				sc, rest = scheme[0], starterRestCompound
				if a.Goal == "get_stronger" {
					rest = starterStrongRest
				}
			}
			ex := models.CreateProgramExerciseReq{ExerciseID: id, RestSeconds: rest, Sets: make([]models.CreateProgramSetReq, sc.Sets)}
			for i := range ex.Sets {
				ex.Sets[i] = models.CreateProgramSetReq{SetNumber: i + 1, TargetReps: sc.Reps}
			}
			day.Exercises = append(day.Exercises, ex)
		}
		if len(day.Exercises) < minStarterExercises {
			return models.CreateProgramRequest{}, ErrStarterUnavailable
		}
		req.Days = append(req.Days, day)
	}
	return req, nil
}
