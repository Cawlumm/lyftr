package stores

import (
	"context"
	"encoding/json"
	"os"
	"slices"
	"testing"

	"github.com/Cawlumm/lyftr-backend/oedb"
)

// What the catalog uses: muscle_group and secondary_muscles draw on the same 17.
var (
	catalogMuscles = []string{
		"abdominals", "abductors", "adductors", "biceps", "calves", "chest", "forearms", "glutes",
		"hamstrings", "lats", "lower-back", "middle-back", "neck", "quadriceps", "shoulders", "traps", "triceps",
	}
	catalogEquipment = []string{
		"bands", "barbell", "body-only", "cable", "dumbbell", "e-z-curl-bar", "exercise-ball",
		"foam-roll", "kettlebells", "machine", "medicine-ball", "none", "other",
	}
	catalogCategories = []string{
		"cardio", "olympic-weightlifting", "plyometrics", "powerlifting", "strength", "stretching", "strongman",
	}
)

func sorted(s []string) []string {
	out := slices.Clone(s)
	slices.Sort(out)
	return out
}

func sameSet(t *testing.T, what string, got, want []string) {
	t.Helper()
	if !slices.Equal(sorted(got), sorted(want)) {
		t.Errorf("%s:\n got  %v\n want %v", what, sorted(got), sorted(want))
	}
	if len(slices.Compact(sorted(got))) != len(got) {
		t.Errorf("%s holds a duplicate: %v", what, got)
	}
}

// A custom exercise may use what the catalog uses and nothing else, except equipment "none",
// which the form leaves to body-only.
func TestTaxonomy_CustomSetsAreWhatTheCatalogUses(t *testing.T) {
	sameSet(t, "CustomMuscles", CustomMuscles, catalogMuscles)
	sameSet(t, "CustomEquipment", CustomEquipment, slices.DeleteFunc(slices.Clone(catalogEquipment), func(s string) bool { return s == "none" }))
	sameSet(t, "CustomCategories", CustomCategories, catalogCategories)
}

// The app's form offers what customExerciseTaxonomy.json lists; the server must accept exactly that.
func TestTaxonomy_CustomSetsMatchTheApp(t *testing.T) {
	raw, err := os.ReadFile("../../packages/shared/src/utils/customExerciseTaxonomy.json")
	if err != nil {
		t.Fatal(err)
	}
	var app struct {
		Muscles    []string `json:"muscles"`
		Equipment  []string `json:"equipment"`
		Categories []string `json:"categories"`
	}
	if err := json.Unmarshal(raw, &app); err != nil {
		t.Fatal(err)
	}
	sameSet(t, "muscles", CustomMuscles, app.Muscles)
	sameSet(t, "equipment", CustomEquipment, app.Equipment)
	sameSet(t, "categories", CustomCategories, app.Categories)
}

// The built-in list uses every value above and no other.
func TestTaxonomy_IsWhatTheBuiltInListUses(t *testing.T) {
	list, err := oedb.BuiltIn{}.Load(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var muscles, equipment, categories []string
	for _, e := range list.Exercises["en"] {
		muscles = append(append(muscles, e.MuscleGroup), e.SecondaryMuscles...)
		equipment = append(equipment, e.Equipment)
		categories = append(categories, e.Category)
	}
	sameSet(t, "muscles", slices.Compact(sorted(muscles)), catalogMuscles)
	sameSet(t, "equipment", slices.Compact(sorted(equipment)), catalogEquipment)
	sameSet(t, "categories", slices.Compact(sorted(categories)), catalogCategories)
}
