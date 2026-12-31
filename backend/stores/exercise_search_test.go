package stores

import (
	"reflect"
	"testing"
)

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
