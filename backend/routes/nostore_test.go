package routes

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// An answer that says nothing about caching is up to whatever stands in front: Firebase Hosting keeps a
// 404 for minutes. So everything says no-store, the unknown paths too, unless it is meant to be kept.
func TestNoAnswerMayBeKept(t *testing.T) {
	a := newPhonesAPI(t)
	token, _ := a.register("a@example.com")
	for _, c := range []struct{ method, path, token string }{
		{"GET", "/health", ""},
		{"GET", "/api/v1/info", ""},
		{"POST", "/api/v1/auth/login", ""},
		{"GET", "/api/v1/me/sign-in", token},
		{"GET", "/api/v1/me/sign-in", ""},
		{"GET", "/api/v1/export", token},
		{"GET", "/api/v1/workouts", token},
		{"GET", "/nothing", ""},
	} {
		req := httptest.NewRequest(c.method, c.path, http.NoBody)
		if c.token != "" {
			req.Header.Set("Authorization", "Bearer "+c.token)
		}
		w := httptest.NewRecorder()
		a.r.ServeHTTP(w, req)
		if got := w.Header().Get("Cache-Control"); got != "no-store" {
			t.Error(c.method, c.path, w.Code, "Cache-Control =", got)
		}
	}
}
