package routes

import (
	"net/http"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
)

func TestRestoreRoute(t *testing.T) {
	a := newAPI(t)
	access, _ := a.register("restore@example.com")

	post := func(token, body string) int {
		return a.raw("POST", "/api/v1/restore", "203.0.113.9:1", map[string]string{"Authorization": "Bearer " + token}, body).Code
	}
	if code := post("nonsense", `{"schema_version":1}`); code != http.StatusUnauthorized {
		t.Errorf("signed out = %d", code)
	}
	code, body := a.do("POST", "/api/v1/restore", access, map[string]any{"schema_version": 1,
		"weight_logs": []any{map[string]any{"uid": "w", "weight": 180, "logged_on": "2026-03-01", "logged_at": "2026-03-01T12:00:00Z"}}})
	data, _ := body["data"].(map[string]any)
	if code != http.StatusOK || data["counts"].(map[string]any)["weight_logs"].(map[string]any)["added"] != float64(1) {
		t.Fatalf("restore = %d %v", code, body)
	}

	// Over the general 1 MB cap and accepted; over the route's cap refused.
	if code := post(access, `{"schema_version":1,"x":"`+strings.Repeat("a", 2<<20)+`"}`); code != http.StatusOK {
		t.Errorf("2 MB = %d", code)
	}
	w := a.raw("POST", "/api/v1/restore", "203.0.113.9:1", map[string]string{"Authorization": "Bearer " + access}, strings.Repeat(" ", 20<<20+1))
	if w.Code != http.StatusRequestEntityTooLarge || !strings.Contains(w.Body.String(), "RESTORE_TOO_LARGE") {
		t.Errorf("too large = %d %s", w.Code, w.Body)
	}
	if w := a.raw("POST", "/api/v1/weight", "203.0.113.9:1", map[string]string{"Authorization": "Bearer " + access}, `{"notes":"`+strings.Repeat("a", 2<<20)+`"}`); w.Code < 400 {
		t.Errorf("another route took 2 MB: %d", w.Code)
	}
	for body, want := range map[string]string{`hello`: "BODY_NOT_JSON", `{"a":1}`: "RESTORE_NOT_EXPORT"} {
		w := a.raw("POST", "/api/v1/restore", "203.0.113.9:1", map[string]string{"Authorization": "Bearer " + access}, body)
		if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), want) {
			t.Errorf("%q = %d %s", body, w.Code, w.Body)
		}
	}

	w = a.raw("POST", "/api/v1/restore", "203.0.113.9:1", map[string]string{"Authorization": "Bearer " + access},
		`{"schema_version":1,"workouts":[{"name":"W","exercises":[{"exercise":{"oedb_id":"o"}}]}]}`)
	if w.Code != http.StatusServiceUnavailable || !strings.Contains(w.Body.String(), "RESTORE_CATALOG_NOT_READY") {
		t.Errorf("empty catalogue = %d %s", w.Code, w.Body)
	}

	_, info := a.do("GET", "/api/v1/info", "", nil)
	if info["data"].(map[string]any)["account_restore"] != true {
		t.Error("/info does not say the server can restore")
	}
}

func TestRestoreRefusesTheDemoAccount(t *testing.T) {
	a := newAPI(t)
	access, _ := a.register(config.DemoEmail)
	config.C.DemoMode = true
	code, body := a.do("POST", "/api/v1/restore", access, map[string]any{"schema_version": 1})
	wantError(t, "demo", code, body, 403, "DEMO_ACCOUNT_PROTECTED", "The demo account can't be changed or deleted.")
}
