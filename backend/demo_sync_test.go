package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/oedb"
	"github.com/Cawlumm/lyftr-backend/seed"
	"github.com/Cawlumm/lyftr-backend/stores"
)

func demoSyncTestDB(t *testing.T) *sql.DB {
	t.Helper()
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "demo.db"))
	config.Load()
	db.Connect()
	t.Cleanup(func() { db.DB.Close() })
	return db.DB
}

func demoStubSnapshotServer(t *testing.T, allow *atomic.Bool) *httptest.Server {
	t.Helper()
	raw, err := os.ReadFile("../apps/app/e2e/oedb-stub/catalog.json")
	if err != nil {
		t.Fatal(err)
	}
	var cat struct {
		Exercises []json.RawMessage `json:"exercises"`
	}
	if err := json.Unmarshal(raw, &cat); err != nil {
		t.Fatal(err)
	}
	enBody, err := json.Marshal(map[string]any{
		"exercises": cat.Exercises,
		"total":     len(cat.Exercises),
	})
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(enBody)
	shaHex := hex.EncodeToString(sum[:])
	enFile := "exercises.en." + shaHex[:16] + ".json"

	now := time.Now().UTC().Format(time.RFC3339)
	manifest, err := json.Marshal(map[string]any{
		"schema_version": 1,
		"generated_at":   now,
		"published_at":   now,
		"source":         "test-stub",
		"locales": []map[string]any{
			{"code": "en", "file": enFile, "total": len(cat.Exercises), "sha256": shaHex},
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !allow.Load() {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/manifest.json":
			w.Write(manifest)
		case "/" + enFile:
			w.Write(enBody)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func demoWorkoutCount(t *testing.T, conn *sql.DB) int {
	t.Helper()
	var n int
	if err := conn.QueryRow(`SELECT COUNT(*) FROM workouts w JOIN users u ON u.id = w.user_id WHERE u.email = ?`, seed.DemoEmail).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func waitUntil(t *testing.T, timeout time.Duration, check func() bool, msg string) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if check() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal(msg)
}

func TestRunStartupSync_FillsEmptyDemoAfterLaterDownload(t *testing.T) {
	conn := demoSyncTestDB(t)
	seed.DemoUser(conn)

	var allow atomic.Bool
	srv := demoStubSnapshotServer(t, &allow)

	ex := stores.NewExerciseStore(conn)
	ex.UseSnapshot(oedb.NewSnapshot([]string{srv.URL}, "test"))

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		runStartupSync(ctx, conn, ex, true, false, 15*time.Millisecond)
	}()
	defer func() { cancel(); <-done }()

	// Wait until the first failed catalog attempt has been recorded, confirming demo stayed empty.
	waitUntil(t, 30*time.Second, func() bool {
		st, err := ex.CacheStatus()
		return err == nil && st.LastAttemptAt != nil
	}, "expected initial catalog sync attempt")
	if got := demoWorkoutCount(t, conn); got != 0 {
		t.Fatalf("demo workouts after failed catalog download = %d, want 0", got)
	}

	// Bring the catalog online; a retry must populate the empty demo without a restart.
	allow.Store(true)
	waitUntil(t, 30*time.Second, func() bool {
		return demoWorkoutCount(t, conn) > 0
	}, "empty demo was not filled after a later catalog download succeeded")
}

func TestRunStartupSync_LeavesPopulatedDemoAlone(t *testing.T) {
	conn := demoSyncTestDB(t)
	seed.DemoUser(conn)

	var uid int64
	if err := conn.QueryRow(`SELECT id FROM users WHERE email = ?`, seed.DemoEmail).Scan(&uid); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`INSERT INTO workouts (user_id, name, started_at) VALUES (?, 'Existing Workout', CURRENT_TIMESTAMP)`, uid); err != nil {
		t.Fatal(err)
	}

	var allow atomic.Bool
	allow.Store(true)
	srv := demoStubSnapshotServer(t, &allow)

	ex := stores.NewExerciseStore(conn)
	ex.UseSnapshot(oedb.NewSnapshot([]string{srv.URL}, "test"))

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		runStartupSync(ctx, conn, ex, true, false, 15*time.Millisecond)
	}()
	defer func() { cancel(); <-done }()

	waitUntil(t, 30*time.Second, func() bool {
		st, err := ex.CacheStatus()
		return err == nil && st.LastSyncedAt != nil
	}, "expected catalog sync to complete")
	if got := demoWorkoutCount(t, conn); got != 1 {
		t.Fatalf("populated demo workout count = %d, want 1 (untouched)", got)
	}
}

func TestRunStartupSync_DemoModeOffDoesNothing(t *testing.T) {
	conn := demoSyncTestDB(t)
	// Even with a leftover demo account, DEMO_MODE=false must never seed workouts into it.
	seed.DemoUser(conn)

	var allow atomic.Bool
	allow.Store(true)
	srv := demoStubSnapshotServer(t, &allow)

	ex := stores.NewExerciseStore(conn)
	ex.UseSnapshot(oedb.NewSnapshot([]string{srv.URL}, "test"))

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		runStartupSync(ctx, conn, ex, false, false, 15*time.Millisecond)
	}()
	defer func() { cancel(); <-done }()

	waitUntil(t, 30*time.Second, func() bool {
		st, err := ex.CacheStatus()
		return err == nil && st.LastSyncedAt != nil
	}, "expected catalog sync to complete")
	if got := demoWorkoutCount(t, conn); got != 0 {
		t.Fatalf("demo workouts with DEMO_MODE off = %d, want 0", got)
	}
}
