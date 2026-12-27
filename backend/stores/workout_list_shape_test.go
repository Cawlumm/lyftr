package stores

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"math/rand"
	"testing"

	"github.com/Cawlumm/lyftr-backend/models"
)

// oneAtATime is the way the list was read before it was batched: a query per workout for its
// exercises, and one per exercise for its sets. It is the reference for the answer's bytes.
func oneAtATime(t *testing.T, db *sql.DB, workoutID int64, locale string, instructions bool) []models.WorkoutExercise {
	t.Helper()
	join, args := translationJoin(locale)
	trackCols, trackJoin := ResolvedTrackingTypeSQL(workoutOwnerSQL)
	rows, err := db.Query(`SELECT we.id, we.workout_id, we.exercise_id, we.order_index, we.notes, we.rest_seconds, we.superset_group,
		`+localizedName+`, `+catalogName+`, `+localizedInstructions+`, e.muscle_group, e.category, e.equipment, e.image_url, e.image_url_end, e.owner_user_id IS NOT NULL, COALESCE(e.photo_id, ''),
		`+trackCols+`
		FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id`+join+trackJoin+`
		WHERE we.workout_id = ? ORDER BY we.order_index`, append(args, workoutID)...)
	if err != nil {
		t.Fatal(err)
	}
	var out []models.WorkoutExercise
	for rows.Next() {
		var we models.WorkoutExercise
		var group sql.NullInt64
		var raw, imageEnd string
		if err := rows.Scan(&we.ID, &we.WorkoutID, &we.ExerciseID, &we.OrderIndex, &we.Notes, &we.RestSeconds, &group,
			&we.Exercise.Name, &we.Exercise.CatalogName, &raw, &we.Exercise.MuscleGroup, &we.Exercise.Category,
			&we.Exercise.Equipment, &we.Exercise.ImageURL, &imageEnd, &we.Exercise.IsCustom, &we.Exercise.PhotoID,
			&we.Exercise.TrackingType, &we.Exercise.TrackingTypeOverridden); err != nil {
			t.Fatal(err)
		}
		we.SupersetGroup, we.Exercise.ID = nullableInt(group), we.ExerciseID
		if instructions {
			json.Unmarshal([]byte(raw), &we.Exercise.Instructions)
			we.Exercise.ImageURLEnd = imageEnd
		}
		out = append(out, we)
	}
	rows.Close()
	for i := range out {
		sets, err := db.Query(`SELECT id, workout_exercise_id, set_number, reps, weight, duration, distance, rpe, is_warmup, COALESCE(client_id, '')
			FROM sets WHERE workout_exercise_id = ? ORDER BY set_number`, out[i].ID)
		if err != nil {
			t.Fatal(err)
		}
		for sets.Next() {
			var st models.Set
			if err := sets.Scan(&st.ID, &st.WorkoutExerciseID, &st.SetNumber, &st.Reps, &st.Weight, &st.Duration, &st.Distance, &st.RPE, &st.IsWarmup, &st.ClientID); err != nil {
				t.Fatal(err)
			}
			out[i].Sets = append(out[i].Sets, st)
		}
		sets.Close()
	}
	return out
}

// shapeData fills two users with made-up workouts: none, one or several exercises, none or
// several sets, supersets, custom exercises with photos, translations, a tracking override,
// client ids, rows stored out of order and ties in their order numbers.
func shapeData(t *testing.T, db *sql.DB) (users []int64) {
	t.Helper()
	r := rand.New(rand.NewSource(11))
	ins := func(q string, a ...any) int64 {
		res, err := db.Exec(q, a...)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	for u := range 3 {
		users = append(users, ins(`INSERT INTO users (email, password_hash) VALUES (?, 'x')`, fmt.Sprintf("u%d@made-up.invalid", u)))
	}
	var lifts []int64
	for i := range 8 {
		id := ins(`INSERT INTO exercises (name, muscle_group, category, equipment, instructions, image_url, image_url_end) VALUES (?, 'chest', 'strength', 'barbell', ?, ?, ?)`,
			fmt.Sprintf("Lift %d", i), []string{`["a","b"]`, `[]`}[i%2], []string{"", "https://made-up.invalid/a.jpg"}[i%2], []string{"", "https://made-up.invalid/b.jpg"}[i%2])
		if i < 4 {
			ins(`INSERT INTO exercise_translations (exercise_id, locale, name, description) VALUES (?, 'es', ?, 'uno')`, id, fmt.Sprintf("Ejercicio %d", i))
		}
		lifts = append(lifts, id)
	}
	lifts = append(lifts, ins(`INSERT INTO exercises (name, muscle_group, category, owner_user_id, photo_id) VALUES ('Mine', 'back', 'strength', ?, ?)`,
		users[0], "0123456789abcdef0123456789abcdef"))
	ins(`INSERT INTO exercise_tracking_overrides (user_id, exercise_id, tracking_type) VALUES (?, ?, 'duration')`, users[0], lifts[1])

	// users[2] has no workouts at all.
	for n := range 100 {
		wid := ins(`INSERT INTO workouts (user_id, name, notes, duration, started_at, tz_offset_minutes) VALUES (?, ?, ?, ?, ?, ?)`,
			users[n%2], fmt.Sprintf("Day %d", n%3), []string{"", "note"}[n%2], 600+n, fmt.Sprintf("2026-01-%02d 10:%02d:00+00:00", 1+n%28, n%60), -300)
		for x := range []int{0, 1, 3, 6}[n%4] {
			var group any
			if x < 2 && n%5 == 0 {
				group = 1
			}
			we := ins(`INSERT INTO workout_exercises (workout_id, exercise_id, order_index, notes, rest_seconds, superset_group) VALUES (?, ?, ?, ?, ?, ?)`,
				wid, lifts[r.Intn(len(lifts))], (5-x)/2, []string{"", "slow"}[x%2], 30*x, group)
			for s := range r.Intn(5) {
				var client any
				if s == 1 {
					client = fmt.Sprintf("c-%d-%d", we, s)
				}
				ins(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight, duration, distance, rpe, is_warmup, client_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					we, (4-s)/2, r.Intn(12), float64(r.Intn(200))+0.5, r.Intn(2)*30, float64(r.Intn(2))*100, float64(r.Intn(3)), s == 0, client)
			}
		}
	}
	return users
}

func TestWorkoutList_SameBytesAsOneAtATime(t *testing.T) {
	db := testDB(t)
	users := shapeData(t, db)
	store := NewWorkoutStore(db)
	filters := []WorkoutFilter{{Limit: 100}, {Limit: 7, Offset: 3}, {Limit: 100, Query: "day 1"}, {Limit: 100, Query: "nothing"}, {Limit: 100, Offset: 500}, {Limit: 1}}
	asJSON := func(v any) []byte {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	compared := 0
	for _, uid := range users {
		for _, locale := range []string{"en", "es"} {
			for _, f := range filters {
				got, err := store.List(uid, f, locale)
				if err != nil {
					t.Fatal(err)
				}
				want := append([]models.Workout{}, got...)
				for i := range want {
					want[i].Exercises = oneAtATime(t, db, want[i].ID, locale, false)
					compared += len(want[i].Exercises)
				}
				if g, w := asJSON(got), asJSON(want); !bytes.Equal(g, w) {
					t.Fatalf("user %d %s %+v\n got %s\nwant %s", uid, locale, f, g, w)
				}
			}
			all, err := store.List(uid, WorkoutFilter{Limit: 100}, locale)
			if err != nil {
				t.Fatal(err)
			}
			for _, lw := range all {
				got, err := store.Get(uid, lw.ID, locale)
				if err != nil {
					t.Fatal(err)
				}
				want := got
				want.Exercises = oneAtATime(t, db, lw.ID, locale, true)
				if g, w := asJSON(got), asJSON(want); !bytes.Equal(g, w) {
					t.Fatalf("get %d %s\n got %s\nwant %s", lw.ID, locale, g, w)
				}
			}
		}
	}
	if compared < 500 {
		t.Fatalf("only %d exercises compared; the made-up data is too thin", compared)
	}
	empty, err := store.List(users[2], WorkoutFilter{Limit: 100}, "en")
	if err != nil {
		t.Fatal(err)
	}
	if string(asJSON(empty)) != "[]" {
		t.Errorf("no workouts = %s, want []", asJSON(empty))
	}
}
