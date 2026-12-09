package importer

import (
	"os"
	"strings"
	"testing"
)

func TestEveryAliasNamesACatalogSlug(t *testing.T) {
	raw, err := os.ReadFile("testdata/catalog_slugs.txt")
	if err != nil {
		t.Fatal(err)
	}
	slugs := map[string]bool{}
	for _, s := range strings.Fields(string(raw)) {
		slugs[s] = true
	}
	seen := map[string]bool{}
	for _, a := range aliases {
		if !slugs[a.Slug] {
			t.Errorf("alias %q: slug %q is not in the catalog", a.Name, a.Slug)
		}
		k := normKey(a.Name)
		if seen[k] {
			t.Errorf("alias %q appears twice", a.Name)
		}
		seen[k] = true
	}
	if len(aliases) < 80 {
		t.Errorf("only %d aliases", len(aliases))
	}
}

func catalog() []Candidate {
	return []Candidate{
		{ID: 1, Name: "Barbell Bench Press - Medium Grip", Slug: "barbell-bench-press-medium-grip", Equipment: "barbell"},
		{ID: 2, Name: "Dumbbell Bench Press", Slug: "dumbbell-bench-press", Equipment: "dumbbell"},
		{ID: 3, Name: "Barbell Curl", Slug: "barbell-curl", Equipment: "barbell"},
		{ID: 4, Name: "Pullups", Slug: "pullups", Equipment: "body-only"},
		{ID: 5, Name: "Calf Raise, Machine", Slug: "x", Equipment: "machine"},
		{ID: 6, Name: "Barbell Shrug", Slug: "barbell-shrug", Equipment: "barbell"},
		{ID: 7, Name: "Plank", Slug: "plank", Equipment: "body-only"},
		{ID: 8, Name: "Bench Press (Barbell)", Equipment: "barbell", Custom: true},
		{ID: 9, Name: "Cable Row", Slug: "y", Equipment: "cable"},
		{ID: 10, Name: "Cable Rear Delt Fly", Slug: "cable-rear-delt-fly", Equipment: "cable"},
	}
}

func TestFind(t *testing.T) {
	m := NewMatcher(catalog())
	for _, tc := range []struct {
		in   string
		id   int64
		how  string
		none bool
	}{
		{"Bench Press (Dumbbell)", 2, "alias", false},
		{"Pull Up", 4, "alias", false},
		{"Curl (Barbell)", 3, "normalised", false},
		{"Calf Raise (Machine)", 5, "exact", false},
		{"Row (Cable)", 9, "normalised", false},
		{"  plank ", 7, "exact", false},
		{"CABLE row", 9, "exact", false},
		{"Shrug (Barbell)", 6, "alias", false},
		{"Rear Delt Fly (Cable)", 10, "alias", false},
		{"Zercher Hold (Barbell)", 0, "", true},
		{"", 0, "", true},
	} {
		got, ok := m.Find(tc.in)
		if ok == tc.none || ok && (got.ID != tc.id || got.How != tc.how) {
			t.Errorf("Find(%q) = %+v, %v, want id %d how %s none=%v", tc.in, got, ok, tc.id, tc.how, tc.none)
		}
	}
}

func TestACustomOfTheSameNameBeatsTheAlias(t *testing.T) {
	got, ok := NewMatcher(catalog()).Find("Bench Press (Barbell)")
	if !ok || got.ID != 8 || got.How != "custom" {
		t.Errorf("got %+v, want the user's own exercise", got)
	}
}

func TestAnAliasWhoseSlugIsNotHeldFallsThrough(t *testing.T) {
	m := NewMatcher([]Candidate{{ID: 1, Name: "Chin Up Variation", Slug: "other"}})
	if got, ok := m.Find("Chin Up"); ok {
		t.Errorf("matched %+v with no chin-up held", got)
	}
}

func TestSuggest(t *testing.T) {
	m := NewMatcher(catalog())
	s := m.Suggest("Incline Bench Press (Barbell)")
	has := false
	for _, x := range s {
		has = has || x.ID == 1
	}
	if len(s) == 0 || len(s) > 3 || !has {
		t.Errorf("suggestions = %+v", s)
	}
	if got := m.Suggest("Qwertyuiop"); len(got) != 0 || got == nil {
		t.Errorf("no-hit suggestions = %#v, want empty non-nil", got)
	}
}

func TestGuessNew(t *testing.T) {
	for in, want := range map[string]Guess{
		"Zercher Curl (Barbell)":   {"biceps", "strength", "barbell"},
		"Rear Delt Row (Cable)":    {"middle-back", "strength", "cable"},
		"Treadmill Running":        {"quadriceps", "cardio", "other"},
		"Hip Thrust (Machine)":     {"glutes", "strength", "machine"},
		"Something Unheard Of":     {"", "strength", "body-only"},
		"Skull Crusher (Dumbbell)": {"triceps", "strength", "dumbbell"},
	} {
		if got := GuessNew(in); got != want {
			t.Errorf("GuessNew(%q) = %+v, want %+v", in, got, want)
		}
	}
}

func TestFindLabelsAnAliasWhoseTargetIsTheSameNameExact(t *testing.T) {
	m := NewMatcher(catalog())
	if got, ok := m.Find("Plank"); !ok || got.ID != 7 || got.How != "exact" {
		t.Errorf("Plank = %+v, want exact", got)
	}
	if got, ok := m.Find("Side Plank"); ok && got.How == "exact" {
		t.Errorf("Side Plank = %+v, a different name is not exact", got)
	}
}
