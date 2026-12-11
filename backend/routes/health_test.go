package routes

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
)

func TestHealthReports503WhenDBUnreachable(t *testing.T) {
	a := newAPI(t)
	get := func() *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		a.r.ServeHTTP(w, httptest.NewRequest("GET", "/health", nil))
		return w
	}

	w := get()
	if w.Code != http.StatusOK || w.Body.String() != `{"status":"ok"}` {
		t.Fatalf("healthy = %d %s", w.Code, w.Body.String())
	}

	if err := db.DB.Close(); err != nil {
		t.Fatal(err)
	}
	w = get()
	if w.Code != http.StatusServiceUnavailable || w.Body.String() != `{"status":"unavailable"}` {
		t.Fatalf("closed DB = %d %s, want 503 unavailable", w.Code, w.Body.String())
	}
}

// A long import or export holds SQLite's only connection. The probe then runs out of time
// waiting for it, which must not read as "down": a restart would kill the import.
func TestHealthStaysOKWhileTheOnlyConnectionIsBusy(t *testing.T) {
	a := newAPI(t)
	db.DB.SetMaxOpenConns(1)
	conn, err := db.DB.Conn(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()

	w := httptest.NewRecorder()
	a.r.ServeHTTP(w, httptest.NewRequest("GET", "/health", nil))
	if w.Code != http.StatusOK || w.Body.String() != `{"status":"ok"}` {
		t.Fatalf("busy = %d %s, want 200 ok", w.Code, w.Body.String())
	}
}
