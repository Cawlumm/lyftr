package stores

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"testing"

	"github.com/Cawlumm/lyftr-backend/models"
)

// stubCatalogPath is the catalog the e2e stack serves: the smallest catalog the app is tested against.
const stubCatalogPath = "../../apps/app/e2e/oedb-stub/catalog.json"

func loadStubCatalog(t *testing.T, conn *sql.DB) int {
	t.Helper()
	raw, err := os.ReadFile(stubCatalogPath)
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Exercises []struct {
			Slug, Equipment, Category string
			MuscleGroup               string `json:"muscle_group"`
			Translation               struct{ Name string }
		}
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	for _, e := range doc.Exercises {
		if _, err := conn.Exec(`INSERT INTO exercises (name, slug, equipment, category, muscle_group) VALUES (?, ?, ?, ?, ?)`,
			e.Translation.Name, e.Slug, e.Equipment, e.Category, e.MuscleGroup); err != nil {
			t.Fatal(err)
		}
	}
	return len(doc.Exercises)
}

func TestStarterTemplatesReferenceOfferedEquipment(t *testing.T) {
	for name, slot := range starterSlots {
		if len(slot.Picks) == 0 {
			t.Errorf("slot %s has no picks", name)
		}
		for _, p := range slot.Picks {
			if p.Equipment != "body-only" && !IsCustomEquipment(p.Equipment) {
				t.Errorf("%s/%s: equipment %q is not in the taxonomy", name, p.Slug, p.Equipment)
			}
			if p.Slug == "" || p.Name == "" {
				t.Errorf("%s: pick %+v needs a slug and a name pattern", name, p)
			}
		}
	}
	for n, days := range starterSplits {
		if len(days) != n {
			t.Errorf("%d-day split has %d days", n, len(days))
		}
		for _, d := range days {
			if len(d.Slots) < 6 {
				t.Errorf("%s lists %d slots: too few to survive skips", d.Name, len(d.Slots))
			}
			for _, u := range d.Slots {
				if _, ok := starterSlots[u.Slot]; !ok {
					t.Errorf("%s uses unknown slot %q", d.Name, u.Slot)
				}
			}
		}
	}
	for goal := range starterSchemes {
		if goal == "" {
			t.Error("empty goal key")
		}
	}
}

// Against the e2e stub (64 exercises: no lat pulldown, leg press, overhead press, push-up or
// plank) the combinations below are the ones that can and cannot be built. A change to a template
// or to the stub that moves one of them fails here.
func TestStarterAgainstStubCatalog(t *testing.T) {
	conn := testDB(t)
	if n := loadStubCatalog(t, conn); n != 64 {
		t.Fatalf("stub holds %d exercises, this test was written for 64", n)
	}
	ps := NewProgramStore(conn)
	uid := newUser(t, conn, "a@example.com")

	cases := []struct {
		equipment []string
		wantOK    bool
	}{
		{[]string{"barbell", "dumbbell"}, true},
		{[]string{"barbell"}, true},
		{[]string{"dumbbell"}, false},
		{[]string{"cable"}, false},
		{[]string{"machine"}, false},
		{nil, false},
	}
	n := 0
	for _, days := range []int{2, 3, 4, 5, 6} {
		for _, goal := range []string{"", "build_muscle", "get_stronger", "lose_weight", "stay_consistent"} {
			for _, c := range cases {
				for _, xp := range []string{"new", "experienced"} {
					n++
					id := fmt.Sprintf("00000000-0000-4000-8000-%012d", n)
					p, created, err := ps.CreateStarter(uid, id, StarterAnswers{Goal: goal, Experience: xp, DaysPerWeek: days, Equipment: c.equipment}, "en")
					label := fmt.Sprintf("days=%d goal=%q eq=%v xp=%s", days, goal, c.equipment, xp)
					if !c.wantOK {
						if !errors.Is(err, ErrStarterUnavailable) {
							t.Errorf("%s: err = %v, want ErrStarterUnavailable", label, err)
						}
						continue
					}
					if err != nil || !created {
						t.Errorf("%s: %v created=%v", label, err, created)
						continue
					}
					if len(p.Days) != days {
						t.Errorf("%s: %d days", label, len(p.Days))
					}
					for _, d := range p.Days {
						if len(d.Exercises) < minStarterExercises || len(d.Exercises) > 6 {
							t.Errorf("%s: %s has %d exercises", label, d.Name, len(d.Exercises))
						}
						seen := map[int64]bool{}
						for _, ex := range d.Exercises {
							if seen[ex.ExerciseID] {
								t.Errorf("%s: %s repeats exercise %d", label, d.Name, ex.ExerciseID)
							}
							seen[ex.ExerciseID] = true
							for _, s := range ex.Sets {
								if s.TargetWeight != 0 {
									t.Errorf("%s: a starter set carries a target weight", label)
								}
							}
						}
					}
				}
			}
		}
	}
}

// A slot the catalog lacks is skipped without an error and the next slot fills the day.
func TestBuildStarterSkipsMissingExercises(t *testing.T) {
	have := map[string]int64{"barbell-squat": 1, "barbell-bench-press-medium-grip": 2, "bent-over-barbell-row": 3, "barbell-curl": 4,
		"romanian-deadlift": 5, "barbell-incline-bench-press-medium-grip": 6}
	resolve := func(p starterPick) (int64, bool) { id, ok := have[p.Slug]; return id, ok }
	req, err := BuildStarter(StarterAnswers{Goal: "build_muscle", DaysPerWeek: 2, Equipment: []string{"barbell"}}, resolve)
	if err != nil {
		t.Fatal(err)
	}
	if len(req.Days[0].Exercises) != 5 || len(req.Days[1].Exercises) != 3 {
		t.Errorf("days hold %d and %d exercises", len(req.Days[0].Exercises), len(req.Days[1].Exercises))
	}
	delete(have, "barbell-curl")
	delete(have, "bent-over-barbell-row")
	if _, err := BuildStarter(StarterAnswers{DaysPerWeek: 2, Equipment: []string{"barbell"}}, resolve); !errors.Is(err, ErrStarterUnavailable) {
		t.Errorf("two exercises: err = %v, want ErrStarterUnavailable", err)
	}
	if _, err := BuildStarter(StarterAnswers{DaysPerWeek: 7}, resolve); !errors.Is(err, ErrStarterUnavailable) {
		t.Errorf("7 days: err = %v", err)
	}
}

func TestBuildStarterSchemes(t *testing.T) {
	build := func(a StarterAnswers) models.CreateProgramRequest {
		req, err := BuildStarter(a, func(p starterPick) (int64, bool) {
			var h int64
			for _, r := range p.Slug {
				h = h*31 + int64(r)
			}
			return h, true
		})
		if err != nil {
			t.Fatal(err)
		}
		return req
	}
	all := []string{"barbell", "dumbbell", "machine", "cable", "e-z-curl-bar", "kettlebells"}
	strong := build(StarterAnswers{Goal: "get_stronger", Experience: "new", DaysPerWeek: 3, Equipment: all})
	first := strong.Days[0].Exercises
	if len(first) != 5 {
		t.Errorf("new lifter gets %d exercises, want 5", len(first))
	}
	if len(first[0].Sets) != 4 || first[0].Sets[0].TargetReps != 5 {
		t.Errorf("get_stronger compound = %d x %d, want 4 x 5", len(first[0].Sets), first[0].Sets[0].TargetReps)
	}
	if got := len(build(StarterAnswers{Experience: "some", DaysPerWeek: 3, Equipment: all}).Days[0].Exercises); got != 6 {
		t.Errorf("experienced gets %d exercises, want 6", got)
	}
	if strong.Name != "Starter plan" || strong.Notes != "" {
		t.Errorf("name %q notes %q", strong.Name, strong.Notes)
	}
}
