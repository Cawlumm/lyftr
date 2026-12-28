package routes

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/firebaseauth"
)

func TestOwnModeNeverAsksGoogle(t *testing.T) {
	// A Firebase setting left behind changes nothing while ACCOUNT_LOGIN is own.
	a := newSyncAPI(t, func(c *config.Config) {
		c.AccountLogin, c.Firebase = config.LoginOwn, firebaseauth.Config{Project: "demo-lyftr", APIKey: "k", Emulator: "127.0.0.1:1"}
	})
	a.register("a@example.com")
	if token, _ := a.login("a@example.com"); token == "" {
		t.Fatal("no sign-in")
	}
}

func TestTheFirebaseRoutesAndPage(t *testing.T) {
	a := newAPI(t)
	if code, _ := a.do("GET", "/account/action?mode=resetPassword&oobCode=x", "", nil); code != 404 {
		t.Fatal("own mode has the page:", code)
	}
	a = newSyncAPI(t, func(c *config.Config) {
		c.AccountLogin, c.Firebase = config.LoginFirebase, firebaseauth.Config{Project: "demo-lyftr", APIKey: "k", Emulator: "127.0.0.1:1"}
		c.PhonesOnly = true
	})
	w := httptest.NewRecorder()
	a.r.ServeHTTP(w, httptest.NewRequest("GET", "/account/action?mode=resetPassword&oobCode=secret-code", nil))
	policy := w.Header().Get("Content-Security-Policy")
	nonce, _, _ := strings.Cut(policy[strings.Index(policy, "'nonce-")+len("'nonce-"):], "'")
	body := w.Body.String()
	if w.Code != 200 || nonce == "" || strings.Count(body, `nonce="`+nonce+`"`) != 2 || strings.Contains(body, "secret-code") ||
		w.Header().Get("Referrer-Policy") != "no-referrer" || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal(w.Code, policy, w.Header())
	}
	picture := httptest.NewRecorder()
	a.r.ServeHTTP(picture, httptest.NewRequest("GET", "/account/mascot-key.webp", nil))
	if picture.Code != 200 || picture.Header().Get("Content-Type") != "image/webp" || !strings.Contains(policy, "img-src 'self'") {
		t.Fatal(picture.Code, picture.Header(), policy)
	}
	if code, _ := a.do("POST", "/api/v1/auth/password/reset/check", "", map[string]string{"code": "x"}); code != 503 {
		t.Fatal("check", code)
	}
	// The mail routes are there without a mail server, and the reset takes the code of a link.
	if code, _ := a.do("POST", "/api/v1/auth/password/forgot", "", map[string]string{}); code != 422 {
		t.Fatal("forgot", code)
	}
	if code, body := a.do("POST", "/api/v1/auth/password/reset", "", map[string]string{"code": "x", "new_password": "password-1"}); code != 503 {
		t.Fatal("reset", code, body)
	}
}
