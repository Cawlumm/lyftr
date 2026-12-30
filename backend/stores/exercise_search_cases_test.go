package stores

import (
	"fmt"
	"testing"

	"github.com/Cawlumm/lyftr-backend/oedb"
)

// The exercise search rule's half of the cases the server and the phone must both answer
// alike; the runner is backend/sharedcases. Run them with:
// go test ./stores -run TestSharedCases -count=1

func TestSharedCases_exerciseSearch(t *testing.T) {
	type exercise struct {
		Name   string `json:"name"`
		NameES string `json:"name_es"`
	}
	type input struct {
		Query     string     `json:"query"`
		Locale    string     `json:"locale"`
		Exercises []exercise `json:"exercises"`
	}
	runSharedCases(t, "exerciseSearch", func(t *testing.T, in input) []string {
		conn := testDB(t)
		s := NewExerciseStore(conn)
		var en, es []oedb.Exercise
		for i, e := range in.Exercises {
			id := fmt.Sprintf("u-%d", i)
			en = append(en, catalogExercise(id, e.Name))
			if e.NameES != "" {
				es = append(es, served(id, e.NameES, "es", []string{"Uno."}, "es"))
			}
		}
		materialize(t, s, "en", en...)
		if len(es) > 0 {
			materialize(t, s, "es", es...)
		}
		got, err := s.List(ExerciseFilter{Query: in.Query, Locale: orDefault(in.Locale, "en"), Limit: 100})
		if err != nil {
			t.Fatal(err)
		}
		names := make([]string, 0, len(got))
		for _, e := range got {
			names = append(names, e.Name)
		}
		return names
	})
}
