package stores

import (
	"fmt"
	"github.com/Cawlumm/lyftr-backend/oedb"
	"reflect"
	"testing"
)

func TestList_SearchRanksByRelevance(t *testing.T) {
	conn := testDB(t)
	s := NewExerciseStore(conn)
	for _, n := range []string{"Weighted Plank", "Side Plank", "Planking Row", "Plank", "Plank Jack", "Zebra Plank Hold", "Deplanked"} {
		if _, err := conn.Exec(`INSERT INTO exercises (name, muscle_group) VALUES (?, 'core')`, n); err != nil {
			t.Fatal(err)
		}
	}
	got := listedNames(t, s, ExerciseFilter{Limit: 50, Query: "plank"})
	want := []string{"Plank", "Plank Jack", "Planking Row", "Side Plank", "Weighted Plank", "Zebra Plank Hold", "Deplanked"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("ranked = %v, want %v", got, want)
	}
}

func TestList_SearchRanksTheLocalizedName(t *testing.T) {
	conn := testDB(t)
	s := NewExerciseStore(conn)
	materialize(t, s, "en", catalogExercise("u-a", "Zed"), catalogExercise("u-b", "Yak"), catalogExercise("u-c", "Xan"),
		catalogExercise("u-d", "Wen"), catalogExercise("u-e", "Curl Bar"))
	materialize(t, s, "es", served("u-a", "Curl", "es", []string{"Uno."}, "es"), served("u-b", "Curl martillo", "es", []string{"Uno."}, "es"),
		served("u-c", "Barra curl", "es", []string{"Uno."}, "es"), served("u-d", "Rizcurl", "es", []string{"Uno."}, "es"),
		served("u-e", "Barra Z", "es", []string{"Uno."}, "es"))
	got := listedNames(t, s, ExerciseFilter{Limit: 50, Query: "curl", Locale: "es"})
	want := []string{"Curl", "Curl martillo", "Barra curl", "Barra Z", "Rizcurl"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("ranked = %v, want %v", got, want)
	}
}

func TestList_SearchTrimsTheQuery(t *testing.T) {
	conn := testDB(t)
	s := NewExerciseStore(conn)
	for _, n := range []string{"Side Plank", "Plank", "Plank Jack"} {
		if _, err := conn.Exec(`INSERT INTO exercises (name, muscle_group) VALUES (?, 'core')`, n); err != nil {
			t.Fatal(err)
		}
	}
	got := listedNames(t, s, ExerciseFilter{Limit: 50, Query: " plank "})
	want := []string{"Plank", "Plank Jack", "Side Plank"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("ranked = %v, want %v", got, want)
	}
}

func TestList_PagingOverTiedRowsHasNoDuplicatesOrGaps(t *testing.T) {
	conn := testDB(t)
	s := NewExerciseStore(conn)
	var en, es []oedb.Exercise
	for i := 0; i < 7; i++ {
		id := fmt.Sprintf("u-%d", i)
		en = append(en, catalogExercise(id, fmt.Sprintf("Base %d", i)))
		es = append(es, served(id, "Plancha", "es", []string{"Uno."}, "es"))
	}
	materialize(t, s, "en", en...)
	materialize(t, s, "es", es...)
	for _, q := range []string{"", "plancha"} {
		seen := map[int64]bool{}
		for page := 1; page <= 4; page++ {
			got, err := s.List(ExerciseFilter{Limit: 2, Page: page, Query: q, Locale: "es"})
			if err != nil {
				t.Fatal(err)
			}
			for _, e := range got {
				if seen[e.ID] {
					t.Errorf("q=%q: id %d listed twice", q, e.ID)
				}
				seen[e.ID] = true
			}
		}
		if len(seen) != 7 {
			t.Errorf("q=%q: paged %d distinct rows, want 7", q, len(seen))
		}
	}
}
