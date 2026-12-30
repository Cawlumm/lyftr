package stores

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"

	"github.com/Cawlumm/lyftr-backend/oedb"
)

type bundledExercise struct {
	Name   string `json:"name"`
	NameES string `json:"name_es"`
}

// bundledCatalog is the phone's bundled exercise list, apps/app/assets/exercises.json.
func bundledCatalog(t *testing.T) []bundledExercise {
	t.Helper()
	path := filepath.Join("..", "..", "apps", "app", "assets", "exercises.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	var file struct {
		Exercises []bundledExercise `json:"exercises"`
	}
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	if len(file.Exercises) < 800 {
		t.Fatalf("%s holds %d exercises, want the full list", path, len(file.Exercises))
	}
	return file.Exercises
}

func TestList_SearchFindsEverydayQueriesOnTheFullCatalog(t *testing.T) {
	catalog := bundledCatalog(t)
	conn := testDB(t)
	s := NewExerciseStore(conn)
	items := make([]oedb.Exercise, 0, len(catalog))
	for i, e := range catalog {
		items = append(items, catalogExercise(fmt.Sprintf("u-%d", i), e.Name))
	}
	materialize(t, s, "en", items...)

	cases := []struct {
		query string
		first string
		near  []string
	}{
		{"overhead press", "Shoulder Press - With Bands", []string{"Dumbbell Shoulder Press"}},
		{"ohp", "Shoulder Press - With Bands", []string{"Dumbbell Shoulder Press"}},
		{"seated row", "Seated Cable Rows", nil},
		{"pec deck", "Butterfly", nil},
		{"chest fly", "Dumbbell Flyes", []string{"Butterfly"}},
		{"sit up", "Sit-Up", nil},
		{"situp", "3/4 Sit-Up", []string{"Sit-Up"}},
		{"push up", "Push Up to Side Plank", []string{"Push-Up Wide", "Pushups"}},
		{"rdl", "Romanian Deadlift", nil},
		{"curl barbell", "Barbell Curl", nil},
	}
	for _, tc := range cases {
		t.Run(tc.query, func(t *testing.T) {
			got := listedNames(t, s, ExerciseFilter{Limit: 50, Query: tc.query})
			if len(got) == 0 || got[0] != tc.first {
				t.Fatalf("got %v, want %q first", got, tc.first)
			}
			for _, name := range tc.near {
				if !slices.Contains(got, name) {
					t.Errorf("%q not in %v", name, got)
				}
			}
		})
	}
}

func TestList_SearchPagingWithQueryMatchesTheFullResult(t *testing.T) {
	conn := testDB(t)
	s := NewExerciseStore(conn)
	for _, n := range []string{"Weighted Plank", "Side Plank", "Planking Row", "Plank", "Plank Jack", "Zebra Plank Hold", "Deplanked"} {
		if _, err := conn.Exec(`INSERT INTO exercises (name, muscle_group) VALUES (?, 'core')`, n); err != nil {
			t.Fatal(err)
		}
	}
	full := listedNames(t, s, ExerciseFilter{Limit: 50, Query: "plank"})
	if len(full) != 7 {
		t.Fatalf("full = %v, want 7 rows", full)
	}
	var paged []string
	for page := 1; page <= 10; page++ {
		got := listedNames(t, s, ExerciseFilter{Limit: 2, Page: page, Query: "plank"})
		if len(got) == 0 {
			break
		}
		paged = append(paged, got...)
	}
	if !reflect.DeepEqual(paged, full) {
		t.Errorf("paged = %v, want %v", paged, full)
	}
}
