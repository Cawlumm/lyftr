package controllers

import (
	"database/sql"
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	_ "modernc.org/sqlite"
)

// setupFileDB points db.DB at a fresh on-disk database with busy_timeout(0), so a
// contended write lock surfaces as SQLITE_BUSY immediately instead of waiting. It
// also rebuilds the DI handler (th) bound to this DB.
func setupFileDB(t *testing.T) string {
	t.Helper()
	setRegistration(t, config.RegistrationOpen)
	path := filepath.Join(t.TempDir(), "lock.db")
	var err error
	db.DB, err = sql.Open("sqlite", path+"?_pragma=busy_timeout(0)")
	if err != nil {
		t.Fatalf("open file db: %v", err)
	}
	db.DB.SetMaxOpenConns(1)
	if err = db.DB.Ping(); err != nil {
		t.Fatalf("ping file db: %v", err)
	}
	if err = applySchema(); err != nil {
		t.Fatalf("apply schema: %v", err)
	}
	th = NewHandler(stores.New(db.DB))
	t.Cleanup(func() { db.DB.Close() })
	return path
}

// TestRegister_lockedDBReturns503 reproduces issue #25: when the database is
// locked, Register must return a retryable 503 — not a misleading "email already
// registered" (which is what a blanket "any Exec error == duplicate" produced).
func TestRegister_lockedDBReturns503(t *testing.T) {
	path := setupFileDB(t)

	// Hold a write lock on a separate connection so Register's INSERT can't proceed.
	locker, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(0)")
	if err != nil {
		t.Fatalf("open locker: %v", err)
	}
	defer locker.Close()
	tx, err := locker.Begin()
	if err != nil {
		t.Fatalf("begin lock tx: %v", err)
	}
	if _, err := tx.Exec(`INSERT INTO users (email, password_hash) VALUES ('lock@example.com', 'h')`); err != nil {
		t.Fatalf("acquire write lock: %v", err)
	}
	defer tx.Rollback()

	c, w := newContext(0, http.MethodPost, "/api/v1/auth/register",
		map[string]string{"email": "new@example.com", "password": "password123"})
	th.Register(c)

	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("locked DB: expected 503, got %d (%s)", w.Code, w.Body.String())
	}
}

// TestRegister_duplicateEmailReturns409 confirms a genuine duplicate is still a
// conflict, and is now distinguishable from the lock case above.
func TestRegister_duplicateEmailReturns409(t *testing.T) {
	setupTestDB(t)
	createTestUser(t) // inserts test@example.com

	c, w := newContext(0, http.MethodPost, "/api/v1/auth/register",
		map[string]string{"email": "test@example.com", "password": "password123"})
	th.Register(c)

	if w.Code != http.StatusConflict {
		t.Fatalf("duplicate email: expected 409, got %d (%s)", w.Code, w.Body.String())
	}
}

// TestDBErrorClassifiers checks the shared classifier against real modernc errors.
func TestDBErrorClassifiers(t *testing.T) {
	setupTestDB(t)
	createTestUser(t)

	_, err := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES ('test@example.com', 'h')`)
	if err == nil {
		t.Fatal("expected a UNIQUE violation")
	}
	if !utils.IsUniqueViolation(err) {
		t.Errorf("IsUniqueViolation(%v) = false, want true", err)
	}
	if utils.IsLocked(err) {
		t.Errorf("IsLocked(%v) = true, want false", err)
	}
}

// connectDB opens a fresh database with db.Connect, so the test runs on production's
// connection settings, and returns a second connection like Litestream's to the same file.
func connectDB(t *testing.T) *sql.DB {
	t.Helper()
	setRegistration(t, config.RegistrationOpen)
	config.C.DBPath = filepath.Join(t.TempDir(), "connect.db")
	db.Connect()
	th = NewHandler(stores.New(db.DB))
	other, err := sql.Open("sqlite", config.C.DBPath+"?_pragma=busy_timeout(5000)&_txlock=immediate")
	if err != nil {
		t.Fatalf("open second connection: %v", err)
	}
	t.Cleanup(func() { other.Close(); db.DB.Close() })
	return other
}

// Registration reads and then writes in one transaction. A transaction that only takes the
// write lock at its first write is refused at once if another process holds it, without
// waiting for busy_timeout: the 503 seen a second after a start.
func TestRegister_waitsForAnotherWriter(t *testing.T) {
	other := connectDB(t)
	tx, err := other.Begin()
	if err != nil {
		t.Fatalf("take the write lock: %v", err)
	}
	released := make(chan struct{})
	go func() {
		defer close(released)
		time.Sleep(200 * time.Millisecond)
		tx.Rollback()
	}()
	defer func() { <-released }()

	c, w := newContext(0, http.MethodPost, "/api/v1/auth/register",
		map[string]string{"email": "new@example.com", "password": "password123"})
	th.Register(c)

	if w.Code != http.StatusCreated {
		t.Fatalf("status %d, want 201: %s", w.Code, w.Body.String())
	}
}

// A read-only transaction does not queue for the write lock.
func TestCheckOwned_doesNotWaitForAWriter(t *testing.T) {
	other := connectDB(t)
	uid := createTestUser(t)
	ex := newCustomID(t, uid, "Sled Push")
	tx, err := other.Begin()
	if err != nil {
		t.Fatalf("take the write lock: %v", err)
	}
	defer tx.Rollback()

	start := time.Now()
	if err := th.s.Exercise.CheckOwned(uid, ex); err != nil {
		t.Fatalf("CheckOwned under another writer: %v", err)
	}
	if took := time.Since(start); took > 2*time.Second {
		t.Errorf("waited %s for the write lock", took)
	}
}
