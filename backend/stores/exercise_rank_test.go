package stores

import (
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
	materialize(t, s, "en", catalogExercise("uuid-a", "Sit Plank"), catalogExercise("uuid-b", "Front Plank"))
	materialize(t, s, "es", served("uuid-a", "Plancha sentada", "es", []string{"Uno."}, "es"), served("uuid-b", "Plancha frontal", "es", []string{"Uno."}, "es"))
	got := listedNames(t, s, ExerciseFilter{Limit: 50, Query: "plancha", Locale: "es"})
	if len(got) != 2 {
		t.Fatalf("got %v", got)
	}
}
