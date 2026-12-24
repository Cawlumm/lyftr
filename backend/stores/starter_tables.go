package stores

import (
	_ "embed"
	"encoding/json"
)

// starter_plans.json holds what the builder chooses from: exercises, slots, days, splits, schemes and
// names. packages/shared/src/phone/starterPlans.json is a copy of it for the app; a test there fails
// when the two differ.
//
//go:embed starter_plans.json
var starterPlansJSON []byte

type starterTables struct {
	name          string
	names         map[string]map[string]string
	hold          map[string]int
	slots         map[string]starterSlot
	splits        map[int]struct{ Trained, Simple []starterDay }
	prescriptions map[string]map[string]starterPrescription
}

var starterData = mustLoadStarterTables(starterPlansJSON)

var (
	starterSlots = starterData.slots
	// starterSplits is the week by day count. Splitting by muscle needs loads for each part, and the
	// volume it adds is for people who already train, so a new lifter and anyone with only bands,
	// balls, kettlebells or their own weight alternates upper and lower days instead. Whole-body and
	// upper/lower days cover squat, hinge, push and pull; big lifts come before small ones (ACSM 2009,
	// exercise order). A new lifter's leg days open on a squat or a leg press, moves they know from
	// sight, and hinge later: a pull-through is a hard first thing to be handed.
	starterSplits = starterData.splits
	// starterPrescriptions follow ACSM 2009 (novices 8-12 reps; heavy work of 1-6 reps with about 3
	// minutes' rest once trained; 6-12 for size) and ACSM 2026 (2-3 sets are enough for strength,
	// about 10 weekly sets per muscle for size). No target weights are written. Without a pulldown or
	// a bar to hang from, a second row is the nearest thing to a pulldown in the slots.
	starterPrescriptions = starterData.prescriptions
	// starterHold is the seconds a timed exercise is held.
	starterHold = starterData.hold
	starterName = starterData.name
	// starterNames is the plan's and its days' names in the languages the app speaks, English being
	// the key. They are written once, when the plan is made: a program's names are the person's to
	// edit, so nothing rewrites them later, and nothing recognises a starter plan by them.
	starterNames = starterData.names
)

func machine(slug, name string) starterPick {
	return starterPick{Slug: slug, Name: name, Equipment: "machine"}
}

func mustLoadStarterTables(raw []byte) starterTables {
	type splitDay struct{ Day, As string }
	var doc struct {
		Name  string
		Names map[string]map[string]string
		Hold  map[string]int
		Picks map[string]struct {
			Name, Equipment, Needs string
			Seasoned, Heavy        bool
			Max, Least             int
		}
		Slots map[string]struct {
			Compound, Pull, Mixed bool
			Trained, Novice       [][]string
		}
		Days          map[string]starterDay
		Splits        map[int]struct{ Trained, Simple []splitDay }
		Prescriptions map[string]map[string]struct {
			Main, Compound, Accessory starterScheme
			PerDay                    int
		}
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		panic("starter_plans.json: " + err.Error())
	}
	groups := func(in [][]string) [][]starterPick {
		if in == nil {
			return nil
		}
		out := make([][]starterPick, len(in))
		for i, group := range in {
			for _, slug := range group {
				p, ok := doc.Picks[slug]
				if !ok {
					panic("starter_plans.json: unknown pick " + slug)
				}
				out[i] = append(out[i], starterPick{Slug: slug, Name: p.Name, Equipment: p.Equipment, Needs: p.Needs,
					Seasoned: p.Seasoned, Heavy: p.Heavy, Max: p.Max, Least: p.Least})
			}
		}
		return out
	}
	week := func(in []splitDay) []starterDay {
		var out []starterDay
		for _, s := range in {
			d, ok := doc.Days[s.Day]
			if !ok {
				panic("starter_plans.json: unknown day " + s.Day)
			}
			if s.As != "" {
				d.Name = s.As
			}
			out = append(out, d)
		}
		return out
	}
	t := starterTables{name: doc.Name, names: doc.Names, hold: doc.Hold, slots: map[string]starterSlot{},
		splits: map[int]struct{ Trained, Simple []starterDay }{}, prescriptions: map[string]map[string]starterPrescription{}}
	for name, s := range doc.Slots {
		t.slots[name] = starterSlot{Compound: s.Compound, Pull: s.Pull, Mixed: s.Mixed, Trained: groups(s.Trained), Novice: groups(s.Novice)}
	}
	for n, s := range doc.Splits {
		t.splits[n] = struct{ Trained, Simple []starterDay }{week(s.Trained), week(s.Simple)}
	}
	for level, goals := range doc.Prescriptions {
		t.prescriptions[level] = map[string]starterPrescription{}
		for goal, p := range goals {
			t.prescriptions[level][goal] = starterPrescription{Main: p.Main, Compound: p.Compound, Accessory: p.Accessory, PerDay: p.PerDay}
		}
	}
	return t
}
