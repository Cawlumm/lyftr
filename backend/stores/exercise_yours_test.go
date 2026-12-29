package stores

import "testing"

func TestExerciseListYoursAndBodyPart(t *testing.T) {
	s, conn, a, b := customStore(t)
	ex := func(name, muscle string) int64 {
		res, err := conn.Exec(`INSERT INTO exercises (name, muscle_group) VALUES (?, ?)`, name, muscle)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	older, newer, theirs := ex("Yours Older", "lats"), ex("Yours Newer", "middle-back"), ex("Yours Theirs", "chest")
	ex("Yours Never", "lats")
	did := func(user, exercise int64, at string) {
		res, err := conn.Exec(`INSERT INTO workouts (user_id, name, started_at) VALUES (?, 'w', ?)`, user, at)
		if err != nil {
			t.Fatal(err)
		}
		w, _ := res.LastInsertId()
		if _, err := conn.Exec(`INSERT INTO workout_exercises (workout_id, exercise_id, order_index) VALUES (?, ?, 0)`, w, exercise); err != nil {
			t.Fatal(err)
		}
	}
	did(a, older, "2026-01-01 10:00:00")
	did(a, newer, "2026-02-01 10:00:00")
	did(b, theirs, "2026-03-01 10:00:00")
	mine := mustCreate(t, s, a, "Yours Made")

	names := func(f ExerciseFilter) []string {
		f.Limit, f.UserID = 20, a
		list, err := s.List(f)
		if err != nil {
			t.Fatal(err)
		}
		out := []string{}
		for _, e := range list {
			out = append(out, e.Name)
		}
		return out
	}
	same := func(got []string, want ...string) {
		t.Helper()
		if len(got) != len(want) {
			t.Fatalf("got %v, want %v", got, want)
		}
		for i := range want {
			if got[i] != want[i] {
				t.Fatalf("got %v, want %v", got, want)
			}
		}
	}
	same(names(ExerciseFilter{Yours: true}), "Yours Newer", "Yours Older", mine.Name)
	same(names(ExerciseFilter{Yours: true, Query: "older"}), "Yours Older")
	same(names(ExerciseFilter{MuscleGroup: "lats,middle-back", Query: "Yours"}), "Yours Never", "Yours Newer", "Yours Older")
}
