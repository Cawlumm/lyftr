package seed

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
)

// realDB is a throwaway database with the real schema and nothing in it.
func realDB(t *testing.T) *sql.DB {
	t.Helper()
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "demo.db"))
	config.Load()
	db.Connect()
	t.Cleanup(func() { db.DB.Close() })
	return db.DB
}

func addExercise(t *testing.T, d *sql.DB, slug, category string) {
	t.Helper()
	kind := "weight_reps"
	switch {
	case category == "cardio":
		kind = "distance_time"
	case slug == "plank":
		kind = "time"
	}
	if _, err := d.Exec(`INSERT INTO exercises (name, slug, category, tracking_type) VALUES (?, ?, ?, ?)`, slug, slug, category, kind); err != nil {
		t.Fatal(err)
	}
}

func fullCatalog(t *testing.T, d *sql.DB) {
	t.Helper()
	raw, err := os.ReadFile("../stores/testdata/oedb_catalog.tsv")
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(strings.TrimSpace(strings.ReplaceAll(string(raw), "\r", "")), "\n") {
		f := strings.Split(line, "\t")
		addExercise(t, d, f[0], f[2])
	}
}

// stubCatalog is the e2e stack's, the smallest the app is tested against: no cardio, no cables.
func stubCatalog(t *testing.T, d *sql.DB) {
	t.Helper()
	raw, err := os.ReadFile("../../apps/app/e2e/oedb-stub/catalog.json")
	if err != nil {
		t.Fatal(err)
	}
	var c struct {
		Exercises []struct{ Slug, Category string } `json:"exercises"`
	}
	if err := json.Unmarshal(raw, &c); err != nil {
		t.Fatal(err)
	}
	for _, e := range c.Exercises {
		addExercise(t, d, e.Slug, e.Category)
	}
}

func num(t *testing.T, d *sql.DB, query string, args ...any) int {
	t.Helper()
	var n int
	if err := d.QueryRow(query, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	return n
}

func strs(t *testing.T, d *sql.DB, query string, args ...any) []string {
	t.Helper()
	rows, err := d.Query(query, args...)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			t.Fatal(err)
		}
		out = append(out, s)
	}
	return out
}

// workoutDays is each workout's day where it happened, as the apps work it out.
func workoutDays(t *testing.T, d *sql.DB) []string {
	t.Helper()
	rows, err := d.Query(`SELECT started_at, tz_offset_minutes FROM workouts ORDER BY started_at`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var at time.Time
		var offset int
		if err := rows.Scan(&at, &offset); err != nil {
			t.Fatal(err)
		}
		out = append(out, at.UTC().Add(time.Duration(offset)*time.Minute).Format("2006-01-02"))
	}
	return out
}

// checkFresh holds the data to what a visitor in any zone from Honolulu to Kiribati may see:
// nothing from their future, a weigh-in from today or yesterday, a workout not long ago with today's
// still to do, food today, a week part done.
func checkFresh(t *testing.T, d *sql.DB, now time.Time) {
	t.Helper()
	workouts := workoutDays(t, d)
	weighIns := strs(t, d, `SELECT logged_on FROM weight_logs ORDER BY logged_on`)
	for _, table := range []string{`SELECT started_at FROM workouts`, `SELECT logged_at FROM weight_logs`, `SELECT logged_at FROM food_logs`} {
		rows, err := d.Query(table)
		if err != nil {
			t.Fatal(err)
		}
		for rows.Next() {
			var at time.Time
			if err := rows.Scan(&at); err != nil {
				t.Fatal(err)
			}
			if at.After(now) {
				t.Errorf("%s: %s is after now (%s)", table, at, now)
			}
		}
		rows.Close()
	}

	for _, hours := range []float64{-10, -7, -5, 0, 2, 5.5, 9, 12, 14} {
		local := now.In(time.FixedZone("v", int(hours*3600)))
		today := local.Format("2006-01-02")
		yesterday := local.AddDate(0, 0, -1).Format("2006-01-02")
		if last := weighIns[len(weighIns)-1]; last != today && last != yesterday {
			t.Errorf("UTC%+v: last weigh-in is %s, today is %s", hours, last, today)
		}
		last := workouts[len(workouts)-1]
		if twoAgo := local.AddDate(0, 0, -2).Format("2006-01-02"); last < twoAgo {
			t.Errorf("UTC%+v: last workout is %s, today is %s", hours, last, today)
		}
		// Only on the demo's own Monday is today's workout done already.
		if last == today && now.In(demoLocation).Weekday() != time.Monday {
			t.Errorf("UTC%+v: today's workout (%s) is done, nothing waits for a visitor", hours, today)
		}
		if n := num(t, d, `SELECT COUNT(*) FROM food_logs WHERE logged_on = ?`, today); n < 3 {
			t.Errorf("UTC%+v: %d food entries today (%s)", hours, n, today)
		}
		monday := local.AddDate(0, 0, -((int(local.Weekday()) + 6) % 7)).Format("2006-01-02")
		done := 0
		for _, day := range workouts {
			if day >= monday {
				done++
			}
		}
		if done >= demoDaysPerWeek {
			t.Errorf("UTC%+v: %d workouts this week, none left to do", hours, done)
		}
		// The demo's own week, which is the visitor's unless theirs began since, always has one.
		own := now.In(demoLocation)
		if own.AddDate(0, 0, -((int(own.Weekday())+6)%7)).Format("2006-01-02") == monday && done == 0 {
			t.Errorf("UTC%+v: nothing done this week", hours)
		}
	}
}

func TestResetDemoIsFreshWheneverItRuns(t *testing.T) {
	d := realDB(t)
	fullCatalog(t, d)
	var instants []time.Time
	// The turn of the year, and each day of a week, through the hours at which some zone's date turns.
	for _, hour := range []int{0, 5, 9, 10, 11, 15, 23} {
		instants = append(instants, time.Date(2026, 12, 31, hour, 0, 0, 0, time.UTC), time.Date(2027, 1, 1, hour, 0, 0, 0, time.UTC))
		for day := 1; day <= 7; day++ {
			instants = append(instants, time.Date(2028, 3, day, hour, 0, 0, 0, time.UTC))
		}
	}
	for _, now := range instants {
		t.Run(now.Format("2006-01-02T15Z"), func(t *testing.T) {
			if err := ResetDemo(d, nil, now); err != nil {
				t.Fatal(err)
			}
			checkFresh(t, d, now)
		})
	}
}

func TestResetDemoFillsEveryPage(t *testing.T) {
	d := realDB(t)
	fullCatalog(t, d)
	now := time.Date(2027, 1, 1, 12, 0, 0, 0, time.UTC)
	if err := ResetDemo(d, nil, now); err != nil {
		t.Fatal(err)
	}
	days := workoutDays(t, d)
	if eightWeeks := now.AddDate(0, 0, -56).Format("2006-01-02"); days[0] > eightWeeks {
		t.Errorf("first workout %s, want eight weeks or more", days[0])
	}
	for what, check := range map[string]struct {
		query    string
		min, max int
	}{
		"program days":           {`SELECT COUNT(*) FROM program_days WHERE is_rest_day = 0`, 4, 4},
		"exercises in a day":     {`SELECT MAX(c) FROM (SELECT COUNT(*) c FROM program_exercises GROUP BY program_day_id)`, 4, 7},
		"workouts":               {`SELECT COUNT(*) FROM workouts`, 30, 40},
		"linked to their day":    {`SELECT COUNT(*) FROM workouts WHERE program_day_id IS NULL`, 0, 0},
		"supersets":              {`SELECT COUNT(*) FROM workout_exercises WHERE superset_group IS NOT NULL`, 2, 1000},
		"timed sets":             {`SELECT COUNT(*) FROM sets WHERE duration > 0 AND distance = 0`, 1, 1000},
		"cardio sets":            {`SELECT COUNT(*) FROM sets WHERE duration > 0 AND distance > 0`, 1, 1000},
		"weigh-ins":              {`SELECT COUNT(*) FROM weight_logs`, 60, 90},
		"days of food":           {`SELECT COUNT(DISTINCT logged_on) FROM food_logs`, 21, 31},
		"onboarded with targets": {`SELECT COUNT(*) FROM user_settings WHERE onboarded_at IS NOT NULL AND days_per_week = 4 AND calorie_target = 2400`, 1, 1},
	} {
		if n := num(t, d, check.query); n < check.min || n > check.max {
			t.Errorf("%s = %d, want %d to %d", what, n, check.min, check.max)
		}
	}
	// It gets heavier.
	first, last := 0, 0
	const top = `SELECT CAST(MAX(s.weight) AS INTEGER) FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
		JOIN exercises e ON e.id = we.exercise_id JOIN workouts w ON w.id = we.workout_id
		WHERE e.slug = 'barbell-squat' AND w.started_at = (SELECT %s(w2.started_at) FROM workouts w2 WHERE w2.name = 'Lower A')`
	first, last = num(t, d, strings.Replace(top, "%s", "MIN", 1)), num(t, d, strings.Replace(top, "%s", "MAX", 1))
	if last <= first {
		t.Errorf("squat went from %d to %d lbs", first, last)
	}
}

func TestResetDemoWithASmallCatalog(t *testing.T) {
	d := realDB(t)
	stubCatalog(t, d)
	now := time.Date(2027, 1, 1, 12, 0, 0, 0, time.UTC)
	if err := ResetDemo(d, nil, now); err != nil {
		t.Fatal(err)
	}
	checkFresh(t, d, now)
	if n := num(t, d, `SELECT COUNT(*) FROM program_days`); n != 4 {
		t.Errorf("program days = %d, want 4", n)
	}
	// The triceps superset has lost a member, so the one left is on its own.
	if n := num(t, d, `SELECT COUNT(*) FROM (SELECT 1 FROM program_exercises WHERE superset_group IS NOT NULL
		GROUP BY program_day_id, superset_group HAVING COUNT(*) < 2)`); n != 0 {
		t.Errorf("supersets of one = %d", n)
	}
}

func TestResetDemoClearsVisitorsAndKeepsTheCatalog(t *testing.T) {
	d := realDB(t)
	fullCatalog(t, d)
	DemoUser(d)
	for _, q := range []string{
		`UPDATE users SET token_version = 3, password_hash = 'taken', is_admin = 1`,
		`INSERT INTO users (email, password_hash) VALUES ('visitor@example.com', 'x')`,
		`INSERT INTO exercises (name, owner_user_id) SELECT 'Mine', id FROM users WHERE email = 'visitor@example.com'`,
		`INSERT INTO food_logs (user_id, name) SELECT id, 'April leftovers' FROM users`,
		`INSERT INTO catalog_sync (id, last_attempt_at) VALUES (1, '2026-12-22T00:00:00Z')`,
	} {
		if _, err := d.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	demoID := num(t, d, `SELECT id FROM users WHERE email = ?`, DemoEmail)
	catalog := strings.Join(strs(t, d, `SELECT id || ':' || slug FROM exercises WHERE owner_user_id IS NULL ORDER BY id`), ",")

	for range 2 {
		if err := ResetDemo(d, nil, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	if got := strs(t, d, `SELECT email FROM users`); len(got) != 1 || got[0] != DemoEmail {
		t.Errorf("accounts = %v", got)
	}
	if n := num(t, d, `SELECT COUNT(*) FROM users WHERE id = ? AND token_version = 3 AND is_admin = 0`, demoID); n != 1 {
		t.Error("the demo account did not keep its id and token version, or is still an admin")
	}
	if n := num(t, d, `SELECT COUNT(*) FROM food_logs WHERE name IN ('April leftovers')`); n != 0 {
		t.Errorf("old food entries = %d", n)
	}
	if got := strings.Join(strs(t, d, `SELECT id || ':' || slug FROM exercises ORDER BY id`), ","); got != catalog {
		t.Error("the catalog or its ids changed, or a visitor's exercise is left")
	}
	if n := num(t, d, `SELECT COUNT(*) FROM catalog_sync`); n != 1 {
		t.Errorf("catalog_sync rows = %d, want it kept", n)
	}
}

func TestResetDemoFailingChangesNothing(t *testing.T) {
	now := time.Now()
	const everything = `SELECT (SELECT COUNT(*) FROM users) || '/' || (SELECT MAX(id) FROM workouts) || '/' ||
		(SELECT COUNT(*) FROM sets) || '/' || (SELECT COUNT(*) FROM food_logs)`
	for name, sabotage := range map[string]string{
		// The last step of the build.
		"a failing insert": `CREATE TRIGGER no_food BEFORE INSERT ON food_logs BEGIN SELECT RAISE(ABORT, 'no'); END`,
		"an empty catalog": `UPDATE exercises SET upstream_missing_at = CURRENT_TIMESTAMP`,
	} {
		t.Run(name, func(t *testing.T) {
			d := realDB(t)
			fullCatalog(t, d)
			if err := ResetDemo(d, nil, now); err != nil {
				t.Fatal(err)
			}
			before := strs(t, d, everything)[0]
			if _, err := d.Exec(sabotage); err != nil {
				t.Fatal(err)
			}
			if err := ResetDemo(d, nil, now); err == nil {
				t.Fatal("reset succeeded")
			}
			if after := strs(t, d, everything)[0]; after != before {
				t.Errorf("data went from %s to %s", before, after)
			}
		})
	}
}
