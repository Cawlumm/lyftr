package main

import (
	"database/sql"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)

// fly/reset.sh against a throwaway volume holding the data of April, with the snapshot the old
// script restored still beside it.
func TestDemoResetScript(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("a shell script for the Linux demo")
	}
	bin := filepath.Join(t.TempDir(), "lyftr-api")
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatalf("build: %v\n%s", err, out)
	}
	data := t.TempDir()
	live := filepath.Join(data, "lyftr.db")
	seedCopy := filepath.Join(data, "lyftr.seed.db")
	photos := filepath.Join(data, "exercise-photos")

	run := func(demoMode, script string, args ...string) (string, error) {
		cmd := exec.Command(script, args...)
		cmd.Env = append(os.Environ(), "DB_PATH="+live, "LYFTR_BIN="+bin, "DEMO_MODE="+demoMode,
			"ENV=development", "OEDB_CATALOG_URLS=off", "REGISTRATION=open")
		out, err := cmd.CombinedOutput()
		return string(out), err
	}
	reset := func(demoMode string) (string, error) { return run(demoMode, "sh", "../fly/reset.sh") }

	if out, err := reset("true"); err != nil {
		t.Fatalf("on an empty volume: %v\n%s", err, out)
	}
	if _, err := os.Stat(live); err == nil {
		t.Fatal("on an empty volume it created a database")
	}

	// Any command opens the database there is and so creates the schema; this one then finds no account.
	if err := os.WriteFile(live, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	_, _ = run("true", bin, "delete-account", "nobody@example.com")
	d, err := sql.Open("sqlite", live+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	exec1 := func(q string) {
		t.Helper()
		if _, err := d.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	for _, slug := range []string{"barbell-squat", "barbell-bench-press-medium-grip", "barbell-deadlift", "barbell-curl"} {
		exec1(`INSERT INTO exercises (name, slug) VALUES ('` + slug + `', '` + slug + `')`)
	}
	exec1(`INSERT INTO users (email, password_hash) VALUES ('demo@lyftr.local', 'x')`)
	exec1(`INSERT INTO workouts (user_id, name, started_at, tz_offset_minutes) VALUES (1, 'April', '2026-04-26 17:00:00 +0000 UTC', 0)`)
	old := []byte("the April snapshot")
	if err := os.WriteFile(seedCopy, old, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(photos, 0o700); err != nil {
		t.Fatal(err)
	}

	newest := func() string {
		var name string
		if err := d.QueryRow(`SELECT name FROM workouts ORDER BY started_at DESC LIMIT 1`).Scan(&name); err != nil {
			t.Fatal(err)
		}
		return name
	}

	// Not a demo: refused.
	if out, err := reset("false"); err == nil || newest() != "April" {
		t.Fatalf("without DEMO_MODE: err=%v\n%s", err, out)
	}
	// A step fails: the data stays.
	exec1(`CREATE TRIGGER no_food BEFORE INSERT ON food_logs BEGIN SELECT RAISE(ABORT, 'no'); END`)
	if out, err := reset("true"); err == nil || newest() != "April" {
		t.Fatalf("with a failing step: err=%v\n%s", err, out)
	}
	if _, err := os.Stat(photos); err != nil {
		t.Fatal("a failed reset removed the photos")
	}
	exec1(`DROP TRIGGER no_food`)

	if out, err := reset("true"); err != nil {
		t.Fatalf("reset: %v\n%s", err, out)
	}
	var last time.Time
	if err := d.QueryRow(`SELECT started_at FROM workouts ORDER BY started_at DESC LIMIT 1`).Scan(&last); err != nil {
		t.Fatal(err)
	}
	if age := time.Since(last); age < 0 || age > 48*time.Hour || newest() == "April" {
		t.Errorf("newest workout is %s old", age)
	}
	if got, err := os.ReadFile(seedCopy); err != nil || string(got) != string(old) {
		t.Errorf("the old snapshot was touched: %v", err)
	}
	if _, err := os.Stat(photos); !os.IsNotExist(err) {
		t.Error("visitors' photos are still there")
	}
}
