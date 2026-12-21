package stores

import (
	"errors"
	"slices"

	"github.com/Cawlumm/lyftr-backend/models"
)

// ErrStarterUnavailable: the catalog could not supply minStarterExercises for some day of the plan,
// so there is no plan worth saving. The full catalog never gets here; a stub or half-synced one can.
var ErrStarterUnavailable = errors.New("starter plan unavailable")

const minStarterExercises = 3

// What a pick needs beyond its Equipment value, which the taxonomy has no word for: the catalog
// files pull-ups and bench dips under body-only. A barbell, a machine or a cable implies a bench; only
// a machine or a cable implies the rest of a gym (pull-up bar, incline bench).
const (
	needsBench = "bench"
	needsGym   = "gym"
)

// starterPick is one way to fill a slot. Slug is tried first, then Name (a SQL LIKE pattern on the
// catalog name). Equipment is the taxonomy value the person must have; body-only is always there.
type starterPick struct {
	Slug, Name, Equipment string
	Needs                 string
	// Seasoned is offered to "experienced" only.
	Seasoned bool
	// Heavy is offered only as the first lift of a get_stronger day (a low-rep deadlift).
	Heavy bool
	// Max caps the reps, or the seconds of a timed exercise. 0 is no cap.
	Max int
	// Least is the fewest reps worth doing of a move that counts each leg.
	Least int
}

func barbell(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "barbell"}
}
func dumbbell(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "dumbbell"}
}
func machine(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "machine"}
}
func cable(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "cable"}
}
func kettlebell(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "kettlebells"}
}
func ezBar(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "e-z-curl-bar"}
}
func bands(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "bands"}
}
func exerciseBall(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "exercise-ball"}
}
func medicineBall(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "medicine-ball"}
}
func bodyweight(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "body-only"}
}

func (p starterPick) bench() starterPick      { p.Needs = needsBench; return p }
func (p starterPick) gym() starterPick        { p.Needs = needsGym; return p }
func (p starterPick) seasoned() starterPick   { p.Seasoned = true; return p }
func (p starterPick) heavy() starterPick      { p.Heavy = true; return p }
func (p starterPick) max(n int) starterPick   { p.Max = n; return p }
func (p starterPick) least(n int) starterPick { p.Least = n; return p }

// floor reports a bodyweight move anyone can do on the floor, as opposed to a pull-up.
func (p starterPick) floor() bool { return p.Equipment == "body-only" && p.Needs != needsGym }

// light reports a move whose load cannot be raised to suit a low rep target.
func (p starterPick) light() bool {
	return p.floor() || p.Equipment == "bands" || p.Equipment == "exercise-ball" || p.Equipment == "medicine-ball"
}

// starterSlot is a role in a session. Its picks come in groups, best first: the first group the
// person can do anything from fills the slot, and the picks inside it take turns across the week.
// A floor move sharing a group with loaded ones only joins that rotation, it never stands in for them.
type starterSlot struct {
	// Compound slots get the goal's heavier scheme, the rest its accessory scheme.
	Compound bool
	// Pull has no floor equivalent worth the name, so a new lifter's barbell goes here first.
	Pull bool
	// Mixed slots rotate through everything on offer, loaded or not.
	Mixed   bool
	Trained [][]starterPick
	// Novice replaces Trained for a new lifter. Nil means the same.
	Novice [][]starterPick
}

var starterSlots = map[string]starterSlot{
	"squat": {Compound: true,
		Trained: [][]starterPick{
			{
				barbell("barbell-squat", "barbell squat"),
				barbell("front-barbell-squat", "front barbell squat").seasoned(),
				machine("leg-press", "leg press"),
				machine("hack-squat", "hack squat"),
				kettlebell("front-squats-with-two-kettlebells", "front squats with two kettlebells"),
				dumbbell("dumbbell-squat", "dumbbell squat"),
				kettlebell("goblet-squat", "goblet squat"),
				dumbbell("plie-dumbbell-squat", "plie dumbbell squat"),
				cable("cable-deadlifts", "cable deadlifts"),
			},
			{bands("squats-with-bands", "squats - with bands")},
			{bodyweight("bodyweight-squat", "bodyweight squat"), bodyweight("freehand-jump-squat", "freehand jump squat").seasoned()},
		},
		Novice: [][]starterPick{
			{
				machine("leg-press", "leg press"),
				kettlebell("goblet-squat", "goblet squat"),
				dumbbell("dumbbell-squat", "dumbbell squat"),
				dumbbell("plie-dumbbell-squat", "plie dumbbell squat"),
				cable("cable-deadlifts", "cable deadlifts"),
			},
			{barbell("barbell-squat", "barbell squat")},
			{bands("squats-with-bands", "squats - with bands")},
			{bodyweight("bodyweight-squat", "bodyweight squat")},
		}},
	"hinge": {Compound: true,
		Trained: [][]starterPick{
			{
				barbell("barbell-deadlift", "barbell deadlift").heavy().max(5),
				barbell("romanian-deadlift", "romanian deadlift"),
				dumbbell("stiff-legged-dumbbell-deadlift", "stiff-legged dumbbell deadlift"),
				cable("pull-through", "pull through"),
				kettlebell("kettlebell-one-legged-deadlift", "kettlebell one-legged deadlift"),
				machine("smith-machine-stiff-legged-deadlift", "smith machine stiff-legged deadlift"),
			},
			{bands("band-good-morning", "band good morning")},
			{exerciseBall("physioball-hip-bridge", "physioball hip bridge")},
			{bodyweight("single-leg-glute-bridge", "single leg glute bridge"), bodyweight("butt-lift-bridge", "butt lift (bridge)")},
		},
		Novice: [][]starterPick{
			{
				dumbbell("stiff-legged-dumbbell-deadlift", "stiff-legged dumbbell deadlift"),
				cable("pull-through", "pull through"),
				machine("smith-machine-stiff-legged-deadlift", "smith machine stiff-legged deadlift"),
			},
			{barbell("romanian-deadlift", "romanian deadlift")},
			{bands("band-good-morning", "band good morning")},
			{exerciseBall("physioball-hip-bridge", "physioball hip bridge")},
			{bodyweight("butt-lift-bridge", "butt lift (bridge)"), bodyweight("single-leg-glute-bridge", "single leg glute bridge")},
		}},
	"push": {Compound: true,
		Trained: [][]starterPick{
			{
				barbell("barbell-bench-press-medium-grip", "barbell bench press - medium grip"),
				dumbbell("dumbbell-bench-press", "dumbbell bench press").bench(),
				machine("machine-bench-press", "machine bench press"),
				cable("cable-chest-press", "cable chest press"),
				machine("leverage-chest-press", "leverage chest press"),
				dumbbell("dumbbell-floor-press", "dumbbell floor press"),
				kettlebell("one-arm-kettlebell-floor-press", "one-arm kettlebell floor press"),
				kettlebell("alternating-floor-press", "alternating floor press"),
				barbell("close-grip-barbell-bench-press", "close-grip barbell bench press"),
				cable("standing-cable-chest-press", "standing cable chest press"),
				bodyweight("pushups", "pushups"),
			},
			{exerciseBall("push-ups-with-feet-on-an-exercise-ball", "push-ups with feet on an exercise ball"), bodyweight("pushups", "pushups")},
			{
				bodyweight("pushups", "pushups"),
				bodyweight("push-up-to-side-plank", "push up to side plank"),
				bodyweight("push-up-wide", "push-up wide"),
			},
		},
		Novice: [][]starterPick{
			{
				machine("machine-bench-press", "machine bench press"),
				dumbbell("dumbbell-bench-press", "dumbbell bench press").bench(),
				cable("cable-chest-press", "cable chest press"),
				dumbbell("dumbbell-floor-press", "dumbbell floor press"),
				kettlebell("one-arm-kettlebell-floor-press", "one-arm kettlebell floor press"),
				machine("leverage-chest-press", "leverage chest press"),
				bodyweight("incline-push-up", "incline push-up"),
			},
			{barbell("barbell-bench-press-medium-grip", "barbell bench press - medium grip")},
			{bodyweight("incline-push-up", "incline push-up"), bodyweight("incline-push-up-wide", "incline push-up wide")},
		}},
	"incline": {Compound: true,
		Trained: [][]starterPick{
			{
				dumbbell("incline-dumbbell-press", "incline dumbbell press").gym(),
				barbell("barbell-incline-bench-press-medium-grip", "barbell incline bench press - medium grip").gym(),
				machine("leverage-incline-chest-press", "leverage incline chest press"),
				cable("incline-cable-chest-press", "incline cable chest press"),
				machine("smith-machine-incline-bench-press", "smith machine incline bench press"),
				dumbbell("dumbbell-floor-press", "dumbbell floor press"),
				barbell("close-grip-barbell-bench-press", "close-grip barbell bench press"),
				kettlebell("leg-over-floor-press", "leg-over floor press"),
				kettlebell("alternating-floor-press", "alternating floor press"),
				bodyweight("push-up-wide", "push-up wide"),
			},
			{exerciseBall("push-ups-with-feet-on-an-exercise-ball", "push-ups with feet on an exercise ball"), bodyweight("push-up-wide", "push-up wide")},
			{
				bodyweight("push-up-wide", "push-up wide"),
				bodyweight("push-up-to-side-plank", "push up to side plank"),
				bodyweight("pushups", "pushups"),
			},
		},
		Novice: [][]starterPick{
			{
				dumbbell("incline-dumbbell-press", "incline dumbbell press").gym(),
				machine("leverage-incline-chest-press", "leverage incline chest press"),
				machine("butterfly", "butterfly"),
				cable("standing-cable-chest-press", "standing cable chest press"),
				dumbbell("dumbbell-floor-press", "dumbbell floor press"),
				kettlebell("one-arm-kettlebell-floor-press", "one-arm kettlebell floor press"),
				bodyweight("incline-push-up-wide", "incline push-up wide"),
			},
			{barbell("barbell-bench-press-medium-grip", "barbell bench press - medium grip")},
			{bodyweight("incline-push-up-wide", "incline push-up wide"), bodyweight("incline-push-up", "incline push-up")},
		}},
	"press": {Compound: true,
		Trained: [][]starterPick{
			{
				barbell("standing-military-press", "standing military press"),
				dumbbell("dumbbell-shoulder-press", "dumbbell shoulder press").bench(),
				machine("machine-shoulder-military-press", "machine shoulder (military) press"),
				dumbbell("standing-dumbbell-press", "standing dumbbell press"),
				cable("cable-shoulder-press", "cable shoulder press"),
				kettlebell("two-arm-kettlebell-military-press", "two-arm kettlebell military press"),
				kettlebell("kettlebell-arnold-press", "kettlebell arnold press"),
				machine("leverage-shoulder-press", "leverage shoulder press"),
				cable("alternating-cable-shoulder-press", "alternating cable shoulder press"),
				kettlebell("alternating-kettlebell-press", "alternating kettlebell press"),
			},
			{bands("shoulder-press-with-bands", "shoulder press - with bands")},
		},
		Novice: [][]starterPick{
			{
				dumbbell("dumbbell-shoulder-press", "dumbbell shoulder press").bench(),
				machine("machine-shoulder-military-press", "machine shoulder (military) press"),
				dumbbell("standing-dumbbell-press", "standing dumbbell press"),
				cable("cable-shoulder-press", "cable shoulder press"),
				kettlebell("kettlebell-arnold-press", "kettlebell arnold press"),
				kettlebell("kettlebell-seated-press", "kettlebell seated press"),
				machine("leverage-shoulder-press", "leverage shoulder press"),
				cable("alternating-cable-shoulder-press", "alternating cable shoulder press"),
				kettlebell("alternating-kettlebell-press", "alternating kettlebell press"),
			},
			{barbell("standing-military-press", "standing military press")},
			{bands("shoulder-press-with-bands", "shoulder press - with bands")},
		}},
	"row": {Compound: true, Pull: true,
		Trained: [][]starterPick{
			{
				barbell("bent-over-barbell-row", "bent over barbell row"),
				cable("seated-cable-rows", "seated cable rows"),
				dumbbell("one-arm-dumbbell-row", "one-arm dumbbell row").bench(),
				machine("leverage-iso-row", "leverage iso row"),
				dumbbell("bent-over-two-dumbbell-row", "bent over two-dumbbell row"),
				dumbbell("bent-over-two-dumbbell-row-with-palms-in", "bent over two-dumbbell row with palms in"),
				kettlebell("two-arm-kettlebell-row", "two-arm kettlebell row"),
				kettlebell("one-arm-kettlebell-row", "one-arm kettlebell row"),
				kettlebell("alternating-kettlebell-row", "alternating kettlebell row"),
				barbell("reverse-grip-bent-over-rows", "reverse grip bent-over rows"),
				machine("leverage-high-row", "leverage high row"),
				cable("seated-one-arm-cable-pulley-rows", "seated one-arm cable pulley rows"),
			},
			{bands("band-pull-apart", "band pull apart"), bands("back-flyes-with-bands", "back flyes - with bands")},
			{bodyweight("superman", "superman").max(30)},
		},
		Novice: [][]starterPick{
			{
				cable("seated-cable-rows", "seated cable rows"),
				machine("leverage-iso-row", "leverage iso row"),
				dumbbell("one-arm-dumbbell-row", "one-arm dumbbell row").bench(),
				dumbbell("bent-over-two-dumbbell-row", "bent over two-dumbbell row"),
				dumbbell("bent-over-two-dumbbell-row-with-palms-in", "bent over two-dumbbell row with palms in"),
				kettlebell("one-arm-kettlebell-row", "one-arm kettlebell row"),
				kettlebell("two-arm-kettlebell-row", "two-arm kettlebell row"),
				kettlebell("alternating-kettlebell-row", "alternating kettlebell row"),
				machine("leverage-high-row", "leverage high row"),
				cable("seated-one-arm-cable-pulley-rows", "seated one-arm cable pulley rows"),
			},
			{barbell("bent-over-barbell-row", "bent over barbell row"), barbell("reverse-grip-bent-over-rows", "reverse grip bent-over rows")},
			{bands("band-pull-apart", "band pull apart"), bands("back-flyes-with-bands", "back flyes - with bands")},
			{bodyweight("superman", "superman").max(30)},
		}},
	// Without a pulldown or a bar to hang from, a second row is the nearest thing.
	"pulldown": {Compound: true, Pull: true,
		Trained: [][]starterPick{
			{
				bodyweight("pullups", "pullups").gym().seasoned().max(8),
				cable("wide-grip-lat-pulldown", "wide-grip lat pulldown"),
				bodyweight("chin-up", "chin-up").gym().seasoned().max(8),
				cable("v-bar-pulldown", "v-bar pulldown"),
				cable("underhand-cable-pulldowns", "underhand cable pulldowns"),
				machine("leverage-high-row", "leverage high row"),
				cable("cable-incline-pushdown", "cable incline pushdown"),
			},
			{
				dumbbell("bent-over-two-dumbbell-row-with-palms-in", "bent over two-dumbbell row with palms in"),
				barbell("reverse-grip-bent-over-rows", "reverse grip bent-over rows"),
				kettlebell("alternating-kettlebell-row", "alternating kettlebell row"),
				kettlebell("one-arm-kettlebell-row", "one-arm kettlebell row"),
			},
			{bands("back-flyes-with-bands", "back flyes - with bands"), bands("band-pull-apart", "band pull apart")},
		},
		Novice: [][]starterPick{
			{
				cable("wide-grip-lat-pulldown", "wide-grip lat pulldown"),
				cable("v-bar-pulldown", "v-bar pulldown"),
				machine("leverage-high-row", "leverage high row"),
				cable("underhand-cable-pulldowns", "underhand cable pulldowns"),
				cable("cable-incline-pushdown", "cable incline pushdown"),
			},
			{
				dumbbell("bent-over-two-dumbbell-row-with-palms-in", "bent over two-dumbbell row with palms in"),
				kettlebell("two-arm-kettlebell-row", "two-arm kettlebell row"),
				kettlebell("alternating-kettlebell-row", "alternating kettlebell row"),
			},
			{barbell("reverse-grip-bent-over-rows", "reverse grip bent-over rows")},
			{bands("back-flyes-with-bands", "back flyes - with bands"), bands("band-pull-apart", "band pull apart")},
		}},
	"lunge": {
		Trained: [][]starterPick{
			{
				dumbbell("dumbbell-lunges", "dumbbell lunges"),
				barbell("barbell-lunge", "barbell lunge"),
				dumbbell("dumbbell-rear-lunge", "dumbbell rear lunge"),
				dumbbell("split-squat-with-dumbbells", "split squat with dumbbells").bench(),
				kettlebell("lunge-pass-through", "lunge pass through"),
				machine("leg-extensions", "leg extensions"),
				bodyweight("bodyweight-walking-lunge", "bodyweight walking lunge"),
			},
			{bodyweight("bodyweight-walking-lunge", "bodyweight walking lunge")},
		},
		Novice: [][]starterPick{
			{
				machine("leg-extensions", "leg extensions"),
				dumbbell("dumbbell-rear-lunge", "dumbbell rear lunge"),
				dumbbell("dumbbell-lunges", "dumbbell lunges"),
			},
			{bodyweight("bodyweight-walking-lunge", "bodyweight walking lunge")},
		}},
	"quad": {
		Trained: [][]starterPick{
			{
				machine("leg-extensions", "leg extensions"),
				dumbbell("dumbbell-rear-lunge", "dumbbell rear lunge"),
				barbell("barbell-lunge", "barbell lunge"),
				kettlebell("lunge-pass-through", "lunge pass through"),
				bodyweight("bodyweight-walking-lunge", "bodyweight walking lunge"),
			},
			{bodyweight("bodyweight-walking-lunge", "bodyweight walking lunge")},
		},
		Novice: [][]starterPick{
			{
				machine("leg-extensions", "leg extensions"),
				dumbbell("dumbbell-rear-lunge", "dumbbell rear lunge"),
				dumbbell("dumbbell-lunges", "dumbbell lunges"),
			},
			{bodyweight("bodyweight-walking-lunge", "bodyweight walking lunge")},
		}},
	"hamstring": {
		Trained: [][]starterPick{
			{
				machine("lying-leg-curls", "lying leg curls"),
				machine("seated-leg-curl", "seated leg curl"),
				exerciseBall("ball-leg-curl", "ball leg curl"),
			},
			{
				barbell("barbell-glute-bridge", "barbell glute bridge"),
				cable("pull-through", "pull through"),
				dumbbell("stiff-legged-dumbbell-deadlift", "stiff-legged dumbbell deadlift"),
			},
			{bodyweight("single-leg-glute-bridge", "single leg glute bridge"), bodyweight("glute-kickback", "glute kickback")},
		},
		Novice: [][]starterPick{
			{
				machine("seated-leg-curl", "seated leg curl"),
				machine("lying-leg-curls", "lying leg curls"),
				exerciseBall("ball-leg-curl", "ball leg curl"),
			},
			{cable("pull-through", "pull through"), dumbbell("stiff-legged-dumbbell-deadlift", "stiff-legged dumbbell deadlift")},
			{bodyweight("single-leg-glute-bridge", "single leg glute bridge"), bodyweight("glute-kickback", "glute kickback")},
		}},
	"glute": {
		Trained: [][]starterPick{
			{
				barbell("barbell-hip-thrust", "barbell hip thrust"),
				cable("one-legged-cable-kickback", "one-legged cable kickback"),
				barbell("barbell-glute-bridge", "barbell glute bridge"),
				cable("pull-through", "pull through"),
				exerciseBall("physioball-hip-bridge", "physioball hip bridge"),
			},
			{
				bodyweight("single-leg-glute-bridge", "single leg glute bridge"),
				bodyweight("glute-kickback", "glute kickback"),
				bodyweight("butt-lift-bridge", "butt lift (bridge)"),
			},
		},
		Novice: [][]starterPick{
			{
				cable("one-legged-cable-kickback", "one-legged cable kickback"),
				cable("pull-through", "pull through"),
				exerciseBall("physioball-hip-bridge", "physioball hip bridge"),
			},
			{
				bodyweight("butt-lift-bridge", "butt lift (bridge)"),
				bodyweight("glute-kickback", "glute kickback"),
				bodyweight("single-leg-glute-bridge", "single leg glute bridge"),
			},
		}},
	"calves": {
		Trained: [][]starterPick{
			{
				machine("standing-calf-raises", "standing calf raises"),
				machine("seated-calf-raise", "seated calf raise"),
				dumbbell("standing-dumbbell-calf-raise", "standing dumbbell calf raise"),
				barbell("standing-barbell-calf-raise", "standing barbell calf raise"),
			},
			{bands("calf-raises-with-bands", "calf raises - with bands")},
		},
		Novice: [][]starterPick{
			{
				machine("seated-calf-raise", "seated calf raise"),
				machine("standing-calf-raises", "standing calf raises"),
				dumbbell("standing-dumbbell-calf-raise", "standing dumbbell calf raise"),
			},
			{bands("calf-raises-with-bands", "calf raises - with bands")},
		}},
	"lateral": {
		Trained: [][]starterPick{
			{
				dumbbell("side-lateral-raise", "side lateral raise"),
				cable("cable-seated-lateral-raise", "cable seated lateral raise"),
				dumbbell("seated-side-lateral-raise", "seated side lateral raise").bench(),
				dumbbell("alternating-deltoid-raise", "alternating deltoid raise"),
			},
			{bands("lateral-raise-with-bands", "lateral raise - with bands")},
		}},
	"reardelt": {
		Trained: [][]starterPick{
			{
				cable("face-pull", "face pull"),
				machine("reverse-machine-flyes", "reverse machine flyes"),
				dumbbell("seated-bent-over-rear-delt-raise", "seated bent-over rear delt raise").bench(),
				cable("cable-rear-delt-fly", "cable rear delt fly"),
				barbell("barbell-rear-delt-row", "barbell rear delt row"),
			},
			{bands("band-pull-apart", "band pull apart"), bands("back-flyes-with-bands", "back flyes - with bands")},
		},
		Novice: [][]starterPick{
			{
				machine("reverse-machine-flyes", "reverse machine flyes"),
				cable("face-pull", "face pull"),
				dumbbell("seated-bent-over-rear-delt-raise", "seated bent-over rear delt raise").bench(),
			},
			{bands("band-pull-apart", "band pull apart"), bands("back-flyes-with-bands", "back flyes - with bands")},
		}},
	"shrug": {
		Trained: [][]starterPick{
			{
				dumbbell("dumbbell-shrug", "dumbbell shrug"),
				barbell("barbell-shrug", "barbell shrug"),
				cable("cable-shrugs", "cable shrugs"),
				machine("leverage-shrug", "leverage shrug"),
			},
		}},
	"biceps": {
		Trained: [][]starterPick{
			{
				barbell("barbell-curl", "barbell curl"),
				dumbbell("hammer-curls", "hammer curls"),
				ezBar("ez-bar-curl", "ez-bar curl"),
				cable("standing-biceps-cable-curl", "standing biceps cable curl"),
				dumbbell("dumbbell-bicep-curl", "dumbbell bicep curl"),
				machine("machine-bicep-curl", "machine bicep curl"),
				dumbbell("alternate-hammer-curl", "alternate hammer curl"),
			},
		},
		Novice: [][]starterPick{
			{
				dumbbell("dumbbell-bicep-curl", "dumbbell bicep curl"),
				cable("standing-biceps-cable-curl", "standing biceps cable curl"),
				machine("machine-bicep-curl", "machine bicep curl"),
				dumbbell("hammer-curls", "hammer curls"),
				ezBar("ez-bar-curl", "ez-bar curl"),
				dumbbell("alternate-hammer-curl", "alternate hammer curl"),
			},
			{barbell("barbell-curl", "barbell curl")},
		}},
	"triceps": {
		Trained: [][]starterPick{
			{
				cable("triceps-pushdown", "triceps pushdown"),
				ezBar("ez-bar-skullcrusher", "ez-bar skullcrusher").bench(),
				dumbbell("standing-dumbbell-triceps-extension", "standing dumbbell triceps extension"),
				cable("triceps-overhead-extension-with-rope", "triceps overhead extension with rope"),
				machine("machine-triceps-extension", "machine triceps extension"),
				dumbbell("tricep-dumbbell-kickback", "tricep dumbbell kickback"),
				barbell("standing-overhead-barbell-triceps-extension", "standing overhead barbell triceps extension"),
			},
			{bands("speed-band-overhead-triceps", "speed band overhead triceps")},
			{bodyweight("push-ups-close-triceps-position", "push-ups - close triceps position")},
		},
		Novice: [][]starterPick{
			{
				cable("triceps-pushdown", "triceps pushdown"),
				machine("machine-triceps-extension", "machine triceps extension"),
				dumbbell("standing-dumbbell-triceps-extension", "standing dumbbell triceps extension"),
				dumbbell("tricep-dumbbell-kickback", "tricep dumbbell kickback"),
			},
			{bands("speed-band-overhead-triceps", "speed band overhead triceps")},
			{bodyweight("incline-push-up-close-grip", "incline push-up close-grip")},
		}},
	"core": {Mixed: true,
		Trained: [][]starterPick{
			{
				bodyweight("plank", "plank"),
				cable("cable-crunch", "cable crunch"),
				exerciseBall("exercise-ball-pull-in", "exercise ball pull-in"),
				medicineBall("weighted-crunches", "weighted crunches"),
				bodyweight("hanging-leg-raise", "hanging leg raise").gym(),
				barbell("barbell-ab-rollout-on-knees", "barbell ab rollout - on knees").seasoned(),
				bodyweight("reverse-crunch", "reverse crunch"),
				bodyweight("crunches", "crunches"),
				bodyweight("dead-bug", "dead bug"),
				machine("ab-crunch-machine", "ab crunch machine"),
				bodyweight("3-4-sit-up", "3/4 sit-up"),
			},
		},
		Novice: [][]starterPick{
			{
				bodyweight("plank", "plank"),
				exerciseBall("exercise-ball-crunch", "exercise ball crunch"),
				medicineBall("weighted-crunches", "weighted crunches"),
				bodyweight("dead-bug", "dead bug"),
				machine("ab-crunch-machine", "ab crunch machine"),
				bodyweight("reverse-crunch", "reverse crunch"),
				bodyweight("crunches", "crunches"),
				bodyweight("3-4-sit-up", "3/4 sit-up"),
			},
		}},
	"finisher": {Mixed: true,
		Trained: [][]starterPick{
			{medicineBall("overhead-slam", "overhead slam"), bodyweight("mountain-climbers", "mountain climbers").least(20)},
		}},
}

// starterDay lists its slots in priority order, more of them than a session needs, so a slot the
// catalog or the person's equipment cannot fill is skipped and the next one takes its place.
// Core days close with a core exercise, or a finisher, whatever else fits.
type starterDay struct {
	Name  string
	Core  bool
	Slots []string
	// Novice replaces Slots for a new lifter; empty means the same.
	Novice []string
}

// Whole-body and upper/lower days cover squat, hinge, push and pull; big lifts come before small
// ones (ACSM 2009, exercise order). A new lifter's leg days open on a squat or a leg press, moves they
// know from sight, and hinge later: a pull-through is a hard first thing to be handed.
var (
	fullBodyA = sessionOf("Full body A", true, "squat", "push", "row", "hinge", "press", "pulldown", "biceps")
	fullBodyB = sessionOf("Full body B", true, "hinge", "press", "pulldown", "lunge", "incline", "row", "triceps").
			forNew("squat", "press", "pulldown", "hinge", "incline", "row", "triceps")
	fullBodyC = sessionOf("Full body C", true, "push", "squat", "pulldown", "glute", "row", "lateral", "triceps")

	upperA = sessionOf("Upper A", false, "push", "row", "press", "pulldown", "triceps", "biceps", "core", "core")
	upperB = sessionOf("Upper B", false, "pulldown", "incline", "row", "lateral", "reardelt", "triceps", "biceps", "core", "core")
	upperC = sessionOf("Upper C", false, "push", "pulldown", "press", "row", "biceps", "triceps", "core", "core")
	lowerA = sessionOf("Lower A", true, "squat", "hinge", "lunge", "hamstring", "calves", "glute")
	lowerB = sessionOf("Lower B", true, "hinge", "squat", "glute", "quad", "calves", "hamstring").
		forNew("squat", "hinge", "glute", "quad", "calves", "hamstring")
	lowerC = sessionOf("Lower C", true, "squat", "hinge", "hamstring", "lunge", "calves", "glute")

	pushA = sessionOf("Push A", false, "push", "press", "incline", "lateral", "triceps", "triceps", "core")
	pullA = sessionOf("Pull A", false, "row", "pulldown", "reardelt", "biceps", "row", "biceps", "shrug", "core")
	legsA = sessionOf("Legs A", true, lowerA.Slots...)
	pushB = sessionOf("Push B", false, "press", "incline", "push", "triceps", "lateral", "triceps", "core")
	pullB = sessionOf("Pull B", false, "pulldown", "row", "biceps", "reardelt", "biceps", "row", "shrug", "core")
	legsB = sessionOf("Legs B", true, lowerB.Slots...)
)

func sessionOf(name string, core bool, slots ...string) starterDay {
	return starterDay{Name: name, Core: core, Slots: slots}
}
func (d starterDay) forNew(slots ...string) starterDay { d.Novice = slots; return d }
func (d starterDay) named(name string) starterDay      { d.Name = name; return d }

// starterSplits is the week by day count. Splitting by muscle needs loads for each part, and the
// volume it adds is for people who already train, so a new lifter and anyone with only bands, balls,
// kettlebells or their own weight alternates upper and lower days instead.
var starterSplits = map[int]struct{ Trained, Simple []starterDay }{
	2: {Simple: []starterDay{fullBodyA, fullBodyB}},
	3: {Simple: []starterDay{fullBodyA, fullBodyB, fullBodyC}},
	4: {Simple: []starterDay{upperA, lowerA, upperB, lowerB}},
	5: {
		Trained: []starterDay{pushA.named("Push"), pullA.named("Pull"), legsA.named("Legs"), upperB.named("Upper"), lowerB.named("Lower")},
		Simple:  []starterDay{upperA, lowerA, fullBodyC.named("Full body"), upperB, lowerB},
	},
	6: {
		Trained: []starterDay{pushA, pullA, legsA, pushB, pullB, legsB},
		Simple:  []starterDay{upperA, lowerA, upperB, lowerB, upperC, lowerC},
	},
}

type starterScheme struct{ Sets, Reps, Rest int }

// starterPrescription is a goal and level's schemes: the first two lifts of the day, the other compound
// lifts, and the accessories, with the number of exercises in a day.
type starterPrescription struct {
	Main, Compound, Accessory starterScheme
	PerDay                    int
}

// starterPrescriptions follow ACSM 2009 (novices 8-12 reps; heavy work of 1-6 reps with about 3
// minutes' rest once trained; 6-12 for size) and ACSM 2026 (2-3 sets are enough for strength, about 10
// weekly sets per muscle for size). No target weights are written.
var starterPrescriptions = map[string]map[string]starterPrescription{
	"new": {
		"build_muscle":    {starterScheme{3, 10, 90}, starterScheme{3, 10, 90}, starterScheme{2, 12, 60}, 5},
		"get_stronger":    {starterScheme{3, 8, 150}, starterScheme{3, 8, 120}, starterScheme{2, 10, 90}, 5},
		"lose_weight":     {starterScheme{3, 12, 75}, starterScheme{2, 12, 60}, starterScheme{2, 12, 60}, 5},
		"stay_consistent": {starterScheme{2, 10, 90}, starterScheme{2, 10, 90}, starterScheme{2, 12, 60}, 5},
	},
	"some": {
		"build_muscle":    {starterScheme{4, 8, 120}, starterScheme{3, 10, 90}, starterScheme{3, 12, 60}, 6},
		"get_stronger":    {starterScheme{4, 5, 180}, starterScheme{3, 8, 120}, starterScheme{3, 10, 90}, 5},
		"lose_weight":     {starterScheme{3, 12, 75}, starterScheme{3, 12, 60}, starterScheme{2, 15, 45}, 6},
		"stay_consistent": {starterScheme{3, 10, 90}, starterScheme{2, 10, 90}, starterScheme{2, 12, 60}, 5},
	},
	"experienced": {
		"build_muscle":    {starterScheme{4, 8, 120}, starterScheme{4, 10, 90}, starterScheme{3, 12, 60}, 6},
		"get_stronger":    {starterScheme{5, 5, 180}, starterScheme{3, 6, 150}, starterScheme{3, 8, 90}, 5},
		"lose_weight":     {starterScheme{4, 12, 75}, starterScheme{3, 12, 60}, starterScheme{3, 15, 45}, 6},
		"stay_consistent": {starterScheme{3, 8, 90}, starterScheme{3, 10, 90}, starterScheme{2, 12, 60}, 5},
	},
}

// starterHold is the seconds a timed exercise is held.
var starterHold = map[string]int{"new": 20, "some": 40, "experienced": 60}

const starterName = "Starter plan"

// starterNames is the plan's and its days' names in the languages the app speaks, English being the
// key. They are written once, when the plan is made: a program's names are the person's to edit, so
// nothing rewrites them later, and nothing recognises a starter plan by them.
var starterNames = map[string]map[string]string{
	"es": {
		starterName:   "Plan inicial",
		"Full body A": "Cuerpo completo A", "Full body B": "Cuerpo completo B", "Full body C": "Cuerpo completo C", "Full body": "Cuerpo completo",
		"Upper A": "Tren superior A", "Upper B": "Tren superior B", "Upper C": "Tren superior C", "Upper": "Tren superior",
		"Lower A": "Tren inferior A", "Lower B": "Tren inferior B", "Lower C": "Tren inferior C", "Lower": "Tren inferior",
		"Push A": "Empuje A", "Push B": "Empuje B", "Push": "Empuje",
		"Pull A": "Tirón A", "Pull B": "Tirón B", "Pull": "Tirón",
		"Legs A": "Piernas A", "Legs B": "Piernas B", "Legs": "Piernas",
	},
}

// nameStarter puts a built plan's names in the reader's language; one without a table stays English.
func nameStarter(req *models.CreateProgramRequest, locale string) {
	names := starterNames[BaseLanguage(NormalizeLocale(locale))]
	in := func(name string) string {
		if own := names[name]; own != "" {
			return own
		}
		return name
	}
	req.Name = in(req.Name)
	for i := range req.Days {
		req.Days[i].Name = in(req.Days[i].Name)
	}
}

// StarterAnswers is what BuildStarter reads from the request. An absent goal is built as
// build_muscle, an absent experience as new, and no equipment as bodyweight only.
type StarterAnswers struct {
	Goal, Experience string
	DaysPerWeek      int
	Equipment        []string
}

// starterMatch is the catalog row a pick resolved to. Tracking is its type as this user sees it,
// which decides whether a set gets a rep or a time target.
type starterMatch struct {
	ID       int64
	Tracking string
}

type starterResolver func(starterPick) (starterMatch, bool)

type starterBuilder struct {
	have    map[string]bool
	level   string
	goal    string
	rx      starterPrescription
	resolve starterResolver
	// uses counts each exercise over the whole plan, so days take turns.
	uses     map[int64]int
	coreDays int
}

// starterLift is a filled slot.
type starterLift struct {
	pick  starterPick
	match starterMatch
	slot  string
}

// BuildStarter turns the answers into a program request. resolve maps a pick to a catalog exercise;
// a pick it cannot resolve is skipped, as is any slot with nothing eligible. ErrStarterUnavailable if a
// day ends up under minStarterExercises, or the day count has no split.
func BuildStarter(a StarterAnswers, resolve starterResolver) (models.CreateProgramRequest, error) {
	split, ok := starterSplits[a.DaysPerWeek]
	if !ok {
		return models.CreateProgramRequest{}, ErrStarterUnavailable
	}
	b := newStarterBuilder(a, resolve)
	days := split.Simple
	if len(split.Trained) > 0 && b.level != "new" && (b.has("barbell") || b.has("dumbbell") || b.has("machine") || b.has("cable")) {
		days = split.Trained
	}
	req := models.CreateProgramRequest{Name: starterName, Notes: ""}
	for i, d := range days {
		lifts := b.fill(d, i)
		if len(lifts) < minStarterExercises {
			return models.CreateProgramRequest{}, ErrStarterUnavailable
		}
		day := models.CreateProgramDayReq{Name: d.Name}
		for pos, l := range lifts {
			day.Exercises = append(day.Exercises, b.prescribe(l, pos))
		}
		req.Days = append(req.Days, day)
	}
	return req, nil
}

func newStarterBuilder(a StarterAnswers, resolve starterResolver) *starterBuilder {
	b := &starterBuilder{have: map[string]bool{"body-only": true}, level: a.Experience, goal: a.Goal, resolve: resolve, uses: map[int64]int{}}
	for _, e := range a.Equipment {
		b.have[e] = true
	}
	if _, ok := starterPrescriptions[b.level]; !ok {
		b.level = "new"
	}
	if _, ok := starterPrescriptions[b.level][b.goal]; !ok {
		b.goal = "build_muscle"
	}
	b.rx = starterPrescriptions[b.level][b.goal]
	// Five or six sessions a week are more than a new lifter needs (ACSM 2009: two or three), so
	// each is kept short.
	if b.level == "new" && a.DaysPerWeek > 4 {
		b.rx.PerDay = 4
		b.rx.Compound.Sets = 2
	}
	// Keeping the habit is the goal here, so once the week is split the sessions get shorter too.
	if b.level == "new" && b.goal == "stay_consistent" && a.DaysPerWeek > 3 {
		b.rx.PerDay = 4
	}
	return b
}

func (b *starterBuilder) has(equipment string) bool { return b.have[equipment] }

func (b *starterBuilder) owns(p starterPick) bool {
	gym := b.has("machine") || b.has("cable")
	return b.has(p.Equipment) &&
		(p.Needs != needsGym || gym) &&
		(p.Needs != needsBench || gym || b.has("barbell"))
}

// fill picks the exercises of one day, in session order.
func (b *starterBuilder) fill(d starterDay, index int) []starterLift {
	if b.level == "new" && len(d.Novice) > 0 {
		d.Slots = d.Novice
	}
	var lifts []starterLift
	add := func(slot string, capped bool) {
		if l, ok := b.choose(slot, lifts, index, capped); ok {
			lifts = append(lifts, l)
		}
	}
	room := b.rx.PerDay
	if d.Core {
		room--
	}
	for _, slot := range d.Slots {
		if len(lifts) < room {
			add(slot, true)
		}
	}
	if d.Core {
		last := "core"
		if b.goal == "lose_weight" && b.coreDays%2 == 0 {
			last = "finisher"
		}
		b.coreDays++
		if len(lifts) < room {
			add("core", true)
		}
		add(last, true)
	}
	// A thin catalog: anything the person can do beats no plan.
	if len(lifts) < minStarterExercises {
		names := slices.Clone(d.Slots)
		for name := range starterSlots {
			names = append(names, name)
		}
		slices.Sort(names[len(d.Slots):])
		for _, slot := range names {
			if len(lifts) < minStarterExercises {
				add(slot, false)
			}
		}
	}
	for _, l := range lifts {
		b.uses[l.match.ID]++
	}
	return lifts
}

// choose fills one slot with the least used exercise of the first group that offers any not already
// in the day.
func (b *starterBuilder) choose(name string, day []starterLift, index int, capped bool) (starterLift, bool) {
	slot := starterSlots[name]
	groups := slot.Trained
	if b.level == "new" && slot.Novice != nil && !b.firstBarbellLift(day, index) {
		groups = slot.Novice
	}
	loaded := false
	for _, group := range groups {
		var open []starterLift
		loadable, kit := false, false
		for _, p := range group {
			loadable = loadable || !p.floor()
			if !b.owns(p) || (p.Seasoned && b.level != "experienced") {
				continue
			}
			if p.Heavy && (b.goal != "get_stronger" || b.level == "new" || len(day) > 0) {
				continue
			}
			if capped && b.level == "new" && p.Equipment == "barbell" && barbellLifts(day) >= barbellCap(slot) {
				continue
			}
			m, ok := b.resolve(p)
			if !ok || m.Tracking == TrackingDistanceTime {
				continue
			}
			kit = kit || !p.floor()
			loaded = loaded || !p.light()
			if slices.ContainsFunc(day, func(l starterLift) bool { return l.match.ID == m.ID }) {
				continue
			}
			open = append(open, starterLift{p, m, name})
		}
		// Strength comes from loads heavy enough for few reps, and the floor has no row, so whoever has a
		// load for either is not given the floor move.
		if !slot.Mixed && ((loadable && !kit) || (loaded && (slot.Pull || b.goal == "get_stronger"))) {
			open = slices.DeleteFunc(open, func(l starterLift) bool { return l.pick.floor() })
		}
		if len(open) > 0 {
			return slices.MinFunc(open, func(x, y starterLift) int { return b.uses[x.match.ID] - b.uses[y.match.ID] }), true
		}
	}
	return starterLift{}, false
}

// firstBarbellLift: a new lifter who wants to get stronger learns one barbell lift a day, as the first
// exercise while fresh, from the second session on.
func (b *starterBuilder) firstBarbellLift(day []starterLift, index int) bool {
	return b.goal == "get_stronger" && b.has("barbell") && index > 0 && len(day) == 0
}

func barbellLifts(day []starterLift) int {
	n := 0
	for _, l := range day {
		if l.pick.Equipment == "barbell" {
			n++
		}
	}
	return n
}

// barbellCap is how many barbell lifts a new lifter's day may hold before this slot takes one: two,
// with the second kept for a pull.
func barbellCap(s starterSlot) int {
	if s.Pull {
		return 2
	}
	return 1
}

// prescribe writes the sets of the exercise at pos in its day.
func (b *starterBuilder) prescribe(l starterLift, pos int) models.CreateProgramExerciseReq {
	scheme := b.rx.Accessory
	if starterSlots[l.slot].Compound {
		scheme = b.rx.Compound
		// A Romanian deadlift is not a lift to grind; only a real deadlift gets the main scheme.
		if pos < 2 && (l.slot != "hinge" || l.pick.Heavy) {
			scheme = b.rx.Main
		}
	}
	if l.pick.Heavy {
		scheme.Sets = min(scheme.Sets, 3)
	}
	if l.pick.light() {
		least := 10
		if b.goal == "get_stronger" {
			least = 8
		}
		scheme.Reps = max(scheme.Reps, least)
		scheme.Rest = min(scheme.Rest, 90)
	}
	timed := l.match.Tracking == TrackingTime || l.match.Tracking == TrackingTimeWeight
	target := max(scheme.Reps, l.pick.Least)
	if timed {
		target = starterHold[b.level]
		scheme.Rest = min(scheme.Rest, 60)
	}
	if l.pick.Max > 0 {
		target = min(target, l.pick.Max)
	}
	ex := models.CreateProgramExerciseReq{ExerciseID: l.match.ID, RestSeconds: scheme.Rest, Sets: make([]models.CreateProgramSetReq, scheme.Sets)}
	for i := range ex.Sets {
		ex.Sets[i].SetNumber = i + 1
		if timed {
			ex.Sets[i].TargetDuration = target
		} else {
			ex.Sets[i].TargetReps = target
		}
	}
	return ex
}
