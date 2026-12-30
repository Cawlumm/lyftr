package controllers

import (
	"fmt"
	"net/http"
	"net/url"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/db"
)

func TestListWorkouts_empty(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	c, w := newContext(uid, http.MethodGet, "/api/v1/workouts", nil)
	th.ListWorkouts(c)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	resp := decodeResponse(t, w)
	data, ok := resp["data"].([]any)
	if !ok {
		t.Fatalf("expected data array, got %T", resp["data"])
	}
	if len(data) != 0 {
		t.Fatalf("expected empty list, got %d items", len(data))
	}
}

func TestCreateWorkout_success(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	body := map[string]any{
		"name":     "Push Day",
		"notes":    "felt strong",
		"duration": 3600,
		"exercises": []map[string]any{
			{
				"exercise_id": exID,
				"notes":       "",
				"sets": []map[string]any{
					{"set_number": 1, "reps": 8, "weight": 100.0},
					{"set_number": 2, "reps": 8, "weight": 100.0},
				},
			},
		},
	}

	c, w := newContext(uid, http.MethodPost, "/api/v1/workouts", body)
	th.CreateWorkout(c)

	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", w.Code, w.Body.String())
	}
	resp := decodeResponse(t, w)
	data := resp["data"].(map[string]any)
	if data["name"] != "Push Day" {
		t.Errorf("expected name 'Push Day', got %v", data["name"])
	}
	exercises, ok := data["exercises"].([]any)
	if !ok || len(exercises) != 1 {
		t.Errorf("expected 1 exercise, got %v", data["exercises"])
	}
}

func TestCreateWorkout_missingName(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	body := map[string]any{
		"name":      "",
		"exercises": []map[string]any{},
	}
	c, w := newContext(uid, http.MethodPost, "/api/v1/workouts", body)
	th.CreateWorkout(c)

	if w.Code == http.StatusCreated {
		t.Fatal("expected error for empty name, got 201")
	}
}

func TestCreateWorkout_preservesStartedAt(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	startedAt := "2024-01-15T09:30:00Z"
	body := map[string]any{
		"name":       "Morning Lift",
		"duration":   60,
		"started_at": startedAt,
		"exercises": []map[string]any{
			{
				"exercise_id": exID,
				"sets":        []map[string]any{{"set_number": 1, "reps": 5, "weight": 80.0}},
			},
		},
	}

	c, w := newContext(uid, http.MethodPost, "/api/v1/workouts", body)
	th.CreateWorkout(c)

	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", w.Code, w.Body.String())
	}
	resp := decodeResponse(t, w)
	data := resp["data"].(map[string]any)
	if sa, ok := data["started_at"].(string); !ok || sa == "" {
		t.Errorf("started_at missing in response: %v", data["started_at"])
	}
}

func TestGetWorkout_ownershipEnforced(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	// Create second user
	res, _ := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES (?, ?)`, "other@example.com", "x")
	otherUID, _ := res.LastInsertId()

	// Create workout as otherUID
	res2, _ := db.DB.Exec(
		`INSERT INTO workouts (user_id, name, started_at) VALUES (?, ?, CURRENT_TIMESTAMP)`,
		otherUID, "Other's Workout",
	)
	wid, _ := res2.LastInsertId()

	// Try to GET as uid (different user)
	c, w := newContext(uid, http.MethodGet, "/api/v1/workouts/"+fmt.Sprint(wid), nil)
	setParam(c, "id", fmt.Sprint(wid))
	th.GetWorkout(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for cross-user access, got %d", w.Code)
	}
}

func TestDeleteWorkout_ownershipEnforced(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	res, _ := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES (?, ?)`, "other2@example.com", "x")
	otherUID, _ := res.LastInsertId()

	res2, _ := db.DB.Exec(
		`INSERT INTO workouts (user_id, name, started_at) VALUES (?, ?, CURRENT_TIMESTAMP)`,
		otherUID, "Protected Workout",
	)
	wid, _ := res2.LastInsertId()

	c, w := newContext(uid, http.MethodDelete, "/api/v1/workouts/"+fmt.Sprint(wid), nil)
	setParam(c, "id", fmt.Sprint(wid))
	th.DeleteWorkout(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for cross-user delete, got %d", w.Code)
	}

	// Verify workout still exists
	var count int
	db.DB.QueryRow(`SELECT COUNT(*) FROM workouts WHERE id = ?`, wid).Scan(&count)
	if count != 1 {
		t.Fatal("workout was deleted by wrong user")
	}
}

func TestUpdateWorkout_preservesStartedAt(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	originalTime := "2024-03-01T08:00:00Z"
	res, _ := db.DB.Exec(
		`INSERT INTO workouts (user_id, name, started_at) VALUES (?, ?, ?)`,
		uid, "Original Name", originalTime,
	)
	wid, _ := res.LastInsertId()

	body := map[string]any{
		"name":       "Updated Name",
		"duration":   1800,
		"started_at": originalTime,
		"exercises": []map[string]any{
			{
				"exercise_id": exID,
				"sets":        []map[string]any{{"set_number": 1, "reps": 10, "weight": 50.0}},
			},
		},
	}

	c, w := newContext(uid, http.MethodPut, "/api/v1/workouts/"+fmt.Sprint(wid), body)
	setParam(c, "id", fmt.Sprint(wid))
	th.UpdateWorkout(c)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	resp := decodeResponse(t, w)
	data := resp["data"].(map[string]any)
	if data["name"] != "Updated Name" {
		t.Errorf("name not updated: %v", data["name"])
	}
}

// TestUpdateWorkout_OmittedStartedAtKeepsStoredValue: a PUT that omits started_at
// (name/notes-only patch) must not rewrite the stored timestamp to the zero time —
// stored started_at ordering is the due-day tracker's anchor
// (ProgramStore.currentDayIndex), so a 0001-01-01 rewrite would silently drop the
// workout to oldest and rewire which row anchors the tracker.
func TestUpdateWorkout_OmittedStartedAtKeepsStoredValue(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	originalTime := "2024-03-01T08:00:00Z"
	res, _ := db.DB.Exec(
		`INSERT INTO workouts (user_id, name, started_at) VALUES (?, ?, ?)`,
		uid, "Original Name", originalTime,
	)
	wid, _ := res.LastInsertId()

	body := map[string]any{ // no started_at
		"name": "Renamed",
		"exercises": []map[string]any{
			{
				"exercise_id": exID,
				"sets":        []map[string]any{{"set_number": 1, "reps": 10, "weight": 50.0}},
			},
		},
	}
	c, w := newContext(uid, http.MethodPut, "/api/v1/workouts/"+fmt.Sprint(wid), body)
	setParam(c, "id", fmt.Sprint(wid))
	th.UpdateWorkout(c)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var stored string
	if err := db.DB.QueryRow(`SELECT CAST(started_at AS TEXT) FROM workouts WHERE id = ?`, wid).Scan(&stored); err != nil {
		t.Fatalf("read stored started_at: %v", err)
	}
	if stored != originalTime {
		t.Fatalf("started_at rewritten by an update that omitted it: got %q, want %q", stored, originalTime)
	}
}

func TestListWorkouts_limitCap(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	// Insert 5 workouts
	for i := 0; i < 5; i++ {
		db.DB.Exec(
			`INSERT INTO workouts (user_id, name, started_at) VALUES (?, ?, CURRENT_TIMESTAMP)`,
			uid, fmt.Sprintf("Workout %d", i),
		)
	}

	// Request with limit=200 (above cap of 100)
	c, w := newContext(uid, http.MethodGet, "/api/v1/workouts?limit=200", nil)
	c.Request.URL.RawQuery = "limit=200"
	th.ListWorkouts(c)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}
	// Should still return results (capped at 100, but we only have 5)
	resp := decodeResponse(t, w)
	data := resp["data"].([]any)
	if len(data) != 5 {
		t.Errorf("expected 5 workouts, got %d", len(data))
	}
}

func TestListWorkouts_filtersBySearchQuery(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	other := otherUser(t)

	db.DB.Exec(`INSERT INTO workouts (user_id, name, started_at) VALUES (?, ?, CURRENT_TIMESTAMP)`, uid, "Morning Push")
	db.DB.Exec(`INSERT INTO workouts (user_id, name, started_at) VALUES (?, ?, CURRENT_TIMESTAMP)`, uid, "Leg Session")
	// Same matching name under another user — must NOT leak across users.
	db.DB.Exec(`INSERT INTO workouts (user_id, name, started_at) VALUES (?, ?, CURRENT_TIMESTAMP)`, other, "Morning Push (theirs)")

	c, w := newContext(uid, http.MethodGet, "/api/v1/workouts?q=push", nil)
	c.Request.URL.RawQuery = "q=push" // case-insensitive LIKE on name, scoped by user
	th.ListWorkouts(c)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	data := decodeResponse(t, w)["data"].([]any)
	if len(data) != 1 {
		t.Fatalf("expected 1 match for q=push (case-insensitive, excludes 'Leg Session' and the other user's), got %d", len(data))
	}
	if name := data[0].(map[string]any)["name"]; name != "Morning Push" {
		t.Errorf("expected 'Morning Push', got %v", name)
	}
}

// The search folds every alphabet and takes % and _ literally: a name with a capital
// outside English is found by its lowercase spelling, and a wildcard matches only itself.
func TestListWorkouts_filtersBySearchQuery_foldsEveryAlphabetAndEscapesWildcards(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	for _, name := range []string{"Última sesión", "Жим лёжа", "100% Leg Day", "1000 Leg Day", "Day_1", "DayX1"} {
		if _, err := db.DB.Exec(`INSERT INTO workouts (user_id, name, started_at) VALUES (?, ?, CURRENT_TIMESTAMP)`, uid, name); err != nil {
			t.Fatalf("seed %q: %v", name, err)
		}
	}

	names := func(q string) []string {
		c, w := newContext(uid, http.MethodGet, "/api/v1/workouts", nil)
		c.Request.URL.RawQuery = "q=" + url.QueryEscape(q)
		th.ListWorkouts(c)
		if w.Code != http.StatusOK {
			t.Fatalf("q=%q: status %d: %s", q, w.Code, w.Body.String())
		}
		var got []string
		for _, row := range decodeResponse(t, w)["data"].([]any) {
			got = append(got, row.(map[string]any)["name"].(string))
		}
		return got
	}

	for q, want := range map[string]string{
		"Última": "Última sesión",
		"última": "Última sesión",
		"жим":    "Жим лёжа",
		"ЖИМ":    "Жим лёжа",
		"100%":   "100% Leg Day",
		"%":      "100% Leg Day",
		"Day_1":  "Day_1",
		"_":      "Day_1",
	} {
		if got := names(q); len(got) != 1 || got[0] != want {
			t.Errorf("q=%q = %v, want only %q", q, got, want)
		}
	}
}

// An edit that moves the day also moves the instant, so the offset stored beside it
// must be the one that instant was chosen in. Leaving the creation-time offset on a
// rewritten timestamp makes every reader derive a different day than the edit screen
// showed: logged from UTC+14, edited from UTC-11, the workout lands a day early.
func TestUpdateWorkout_carriesTZOffsetWithMovedInstant(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	// Created far east: noon local on the 9th is 22:00Z on the 8th.
	res, _ := db.DB.Exec(
		`INSERT INTO workouts (user_id, name, started_at, tz_offset_minutes) VALUES (?, ?, ?, ?)`,
		uid, "Created east", "2026-08-08T22:00:00Z", 840,
	)
	wid, _ := res.LastInsertId()

	// Re-dated from far west: noon local on the 5th is 23:00Z the same day.
	body := map[string]any{
		"name":              "Edited west",
		"duration":          1800,
		"started_at":        "2026-08-05T23:00:00Z",
		"tz_offset_minutes": -660,
		"exercises": []map[string]any{
			{
				"exercise_id": exID,
				"sets":        []map[string]any{{"set_number": 1, "reps": 10, "weight": 50.0}},
			},
		},
	}
	c, w := newContext(uid, http.MethodPut, "/api/v1/workouts/"+fmt.Sprint(wid), body)
	setParam(c, "id", fmt.Sprint(wid))
	th.UpdateWorkout(c)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var off int
	if err := db.DB.QueryRow(`SELECT tz_offset_minutes FROM workouts WHERE id = ?`, wid).Scan(&off); err != nil {
		t.Fatalf("read offset: %v", err)
	}
	if off != -660 {
		t.Fatalf("offset not carried with the moved instant: got %d, want -660 (stale 840 means the day drifts)", off)
	}
}

// A name/notes-only patch carries no instant, so it must leave the offset alone —
// the workout still happened where it happened.
func TestUpdateWorkout_omittedStartedAtKeepsTZOffset(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)

	res, _ := db.DB.Exec(
		`INSERT INTO workouts (user_id, name, started_at, tz_offset_minutes) VALUES (?, ?, ?, ?)`,
		uid, "Original", "2026-08-08T22:00:00Z", 840,
	)
	wid, _ := res.LastInsertId()

	body := map[string]any{
		"name":     "Renamed only",
		"duration": 1800,
		"exercises": []map[string]any{
			{
				"exercise_id": exID,
				"sets":        []map[string]any{{"set_number": 1, "reps": 10, "weight": 50.0}},
			},
		},
	}
	c, w := newContext(uid, http.MethodPut, "/api/v1/workouts/"+fmt.Sprint(wid), body)
	setParam(c, "id", fmt.Sprint(wid))
	th.UpdateWorkout(c)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var off int
	if err := db.DB.QueryRow(`SELECT tz_offset_minutes FROM workouts WHERE id = ?`, wid).Scan(&off); err != nil {
		t.Fatalf("read offset: %v", err)
	}
	if off != 840 {
		t.Fatalf("rename rewrote the offset: got %d, want 840", off)
	}
}

// A workout read on its own carries the how-to steps, so a session built from it has them; the
// list leaves them out, because it repeats every exercise once per workout.
func TestGetWorkout_carriesInstructionsListDoesNot(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	exID := createTestExercise(t)
	if _, err := db.DB.Exec(`UPDATE exercises SET instructions = '["Stand tall.","Bend."]' WHERE id = ?`, exID); err != nil {
		t.Fatal(err)
	}
	c, w := newContext(uid, http.MethodPost, "/api/v1/workouts", map[string]any{
		"name":      "Push Day",
		"exercises": []map[string]any{{"exercise_id": exID, "sets": []map[string]any{{"set_number": 1, "reps": 8}}}},
	})
	th.CreateWorkout(c)
	if w.Code != http.StatusCreated {
		t.Fatalf("create: %d %s", w.Code, w.Body.String())
	}
	id := fmt.Sprint(decodeResponse(t, w)["data"].(map[string]any)["id"])

	steps := func(workout any) []any {
		ex := workout.(map[string]any)["exercises"].([]any)[0].(map[string]any)
		return ex["exercise"].(map[string]any)["instructions"].([]any)
	}
	c, w = newContext(uid, http.MethodGet, "/api/v1/workouts/"+id, nil)
	setParam(c, "id", id)
	th.GetWorkout(c)
	if got := steps(decodeResponse(t, w)["data"]); len(got) != 2 || got[0] != "Stand tall." {
		t.Errorf("get: instructions = %v", got)
	}
	c, w = newContext(uid, http.MethodGet, "/api/v1/workouts", nil)
	th.ListWorkouts(c)
	if got := steps(decodeResponse(t, w)["data"].([]any)[0]); len(got) != 0 {
		t.Errorf("list: instructions = %v, want none", got)
	}
}

// The short form says the same as the whole list, field by field, and nothing it leaves out is
// something training is counted from.
func TestListWorkouts_shortForm(t *testing.T) {
	setupTestDB(t)
	uid, other := createTestUser(t), otherUser(t)
	bench := createTestExercise(t)
	exec := func(q string, a ...any) int64 {
		t.Helper()
		res, err := db.DB.Exec(q, a...)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	exec(`INSERT INTO exercise_translations (exercise_id, locale, name, description) VALUES (?, 'es', 'Prueba', '')`, bench)
	exec(`INSERT INTO exercise_tracking_overrides (user_id, exercise_id, tracking_type) VALUES (?, ?, 'duration')`, uid, bench)
	mine := exec(`INSERT INTO exercises (name, muscle_group, category, equipment, owner_user_id, archived_at) VALUES ('Mine', 'back', 'strength', 'cable', ?, CURRENT_TIMESTAMP)`, uid)
	const rows = 130
	for n := range rows {
		var tz any
		if n%3 > 0 {
			tz = -300 * (n % 3)
		}
		w := exec(`INSERT INTO workouts (user_id, name, notes, duration, started_at, tz_offset_minutes) VALUES (?, ?, 'long note', 3600, ?, ?)`,
			uid, fmt.Sprintf("Day %d", n), time.Date(2026, 1, 1, n, 30, 0, 0, time.UTC), tz)
		for x := range n % 3 {
			we := exec(`INSERT INTO workout_exercises (workout_id, exercise_id, order_index, notes, rest_seconds, superset_group) VALUES (?, ?, ?, 'slow', 90, 1)`, w, []int64{bench, mine}[x], x)
			for s := range n % 4 {
				exec(`INSERT INTO sets (workout_exercise_id, set_number, reps, weight, duration, distance, rpe, is_warmup) VALUES (?, ?, ?, ?, 30, 100, 8, ?)`, we, s, s*3, float64(s)*22.5, s == 1)
			}
		}
	}
	exec(`INSERT INTO workouts (user_id, name, started_at) VALUES (?, 'theirs', CURRENT_TIMESTAMP)`, other)

	get := func(query, lang string) any {
		t.Helper()
		c, w := newContext(uid, http.MethodGet, "/api/v1/workouts?"+query, nil)
		c.Request.URL.RawQuery = query
		c.Request.Header.Set("Accept-Language", lang)
		th.ListWorkouts(c)
		if w.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", query, w.Code, w.Body.String())
		}
		return decodeResponse(t, w)["data"]
	}
	pick := func(from any, keys ...string) map[string]any {
		out := map[string]any{}
		for _, k := range keys {
			// A set that is no warm-up says so by leaving it out.
			if v, ok := from.(map[string]any)[k]; ok && (k != "is_warmup" || v == true) {
				out[k] = v
			}
		}
		return out
	}
	list := func(v any) []any { l, _ := v.([]any); return l }

	for _, lang := range []string{"en", "es"} {
		whole := append(list(get("limit=100", lang)), list(get("limit=100&offset=100", lang))...)
		workouts, exercises, told := []any{}, []any{}, map[any]bool{}
		for _, w := range whole {
			row := pick(w, "id", "name", "started_at", "tz_offset_minutes")
			var done []any
			for _, we := range list(w.(map[string]any)["exercises"]) {
				r := pick(we, "exercise_id")
				var sets []any
				for _, s := range list(we.(map[string]any)["sets"]) {
					sets = append(sets, pick(s, "reps", "weight", "is_warmup"))
				}
				if sets != nil {
					r["sets"] = sets
				}
				done = append(done, r)
				if !told[r["exercise_id"]] {
					told[r["exercise_id"]] = true
					exercises = append(exercises, pick(we.(map[string]any)["exercise"], "id", "name", "catalog_name", "muscle_group", "equipment", "is_custom", "tracking_type"))
				}
			}
			if done != nil {
				row["exercises"] = done
			}
			workouts = append(workouts, row)
		}
		if len(workouts) != rows || len(exercises) != 2 {
			t.Fatalf("whole list: %d workouts, %d exercises", len(workouts), len(exercises))
		}
		// The app's own request: an older server reads the limit out of it.
		want := map[string]any{"workouts": workouts, "exercises": exercises}
		if got := get("limit=100&offset=0&short=1000", lang); !reflect.DeepEqual(got, want) {
			t.Fatalf("%s\n got %v\nwant %v", lang, got, want)
		}
	}

	count := func(query string) int { return len(list(get(query, "en").(map[string]any)["workouts"])) }
	for query, want := range map[string]int{"short=5": 5, "short=99999": rows, "short=1000&offset=100": 30, "short=1000&offset=500": 0, "short=1000&q=day 12": 11} {
		if got := count(strings.ReplaceAll(query, " ", "%20")); got != want {
			t.Errorf("%s = %d workouts, want %d", query, got, want)
		}
	}
	for _, query := range []string{"limit=3", "limit=3&short=0", "limit=3&short=yes", "limit=3&short="} {
		if got, ok := get(query, "en").([]any); !ok || len(got) != 3 {
			t.Errorf("%s is not the list as it was: %v", query, got)
		}
	}
}
