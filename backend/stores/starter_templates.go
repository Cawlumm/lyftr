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

type starterScheme struct{ Sets, Reps, Rest int }

// starterPrescription is a goal and level's schemes: the first two lifts of the day, the other compound
// lifts, and the accessories, with the number of exercises in a day.
type starterPrescription struct {
	Main, Compound, Accessory starterScheme
	PerDay                    int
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
