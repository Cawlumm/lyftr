package stores

import "testing"

// The search matches what a row of the list shows: the workout's name and its exercises', in the
// reader's language too.
func TestWorkoutSearch_exerciseNames(t *testing.T) {
	conn := testDB(t)
	for _, q := range []string{
		`INSERT INTO users (id, email, password_hash) VALUES (1, 'a@lyftr.local', 'x')`,
		`INSERT INTO exercises (id, name, muscle_group, category, equipment) VALUES (1, 'Leg Press', 'quadriceps', 'strength', 'machine'), (2, 'Plank', 'abdominals', 'strength', 'body only')`,
		`INSERT INTO exercise_translations (exercise_id, locale, name) VALUES (1, 'es', 'Prensa de piernas')`,
		`INSERT INTO workouts (id, user_id, name, started_at) VALUES (1, 1, 'Monday', '2026-05-01 10:00:00'), (2, 1, 'Tuesday', '2026-05-02 10:00:00')`,
		`INSERT INTO workout_exercises (workout_id, exercise_id, order_index) VALUES (1, 1, 0), (2, 2, 0)`,
	} {
		if _, err := conn.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	s := NewWorkoutStore(conn)
	for _, c := range []struct{ q, locale string }{{"leg press", "en"}, {"prensa", "es"}, {"leg press", "es"}} {
		rows, err := s.Summaries(1, SummaryFilter{Query: c.q, Limit: 10}, c.locale)
		if err != nil || len(rows) != 1 || rows[0].ID != 1 {
			t.Errorf("summaries %q in %s: %+v, %v", c.q, c.locale, rows, err)
		}
		list, err := s.List(1, WorkoutFilter{Query: c.q, Limit: 10}, c.locale)
		if err != nil || len(list) != 1 || list[0].ID != 1 {
			t.Errorf("list %q in %s: %d rows, %v", c.q, c.locale, len(list), err)
		}
	}
}
