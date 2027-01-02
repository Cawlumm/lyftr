package routes

import (
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/mail"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/gin-gonic/gin"
)

// newPhonesAPI is a server with PHONES_ONLY on.
func newPhonesAPI(t *testing.T) *api {
	t.Helper()
	a := newAPI(t)
	config.C.PhoneSync, config.C.PhonesOnly = true, true
	config.C.Mail, config.C.MailDailyLimit = mail.Config{Host: "mail.invalid", Port: "587", From: "a@example.com", Security: mail.StartTLS}, 200
	st := stores.New(db.DB)
	a.r = gin.New()
	Setup(a.r, controllers.NewPhones(st.Accounts, st.Sync, st.PhonePhotos))
	return a
}

// A route that is added to a server for phones only must be one its handler can answer without stores.
func TestAServerForPhonesOnlyHasTheseRoutes(t *testing.T) {
	want := map[string]bool{}
	for _, r := range []string{
		"GET /health", "GET /api/v1/info",
		"POST /api/v1/auth/register", "POST /api/v1/auth/login", "POST /api/v1/auth/refresh", "POST /api/v1/auth/logout",
		"POST /api/v1/auth/password/forgot", "POST /api/v1/auth/password/reset",
		"PUT /api/v1/me/password", "PUT /api/v1/me/email", "DELETE /api/v1/me", "DELETE /api/v1/me/sessions", "GET /api/v1/me/sign-in", "GET /api/v1/me/grant",
		"POST /api/v1/sync", "GET /api/v1/export",
		"GET /api/v1/phone-photos", "GET /api/v1/phone-photos/:id", "DELETE /api/v1/phone-photos/:id",
	} {
		want[r] = true
	}
	for _, r := range newPhonesAPI(t).r.Routes() {
		if name := r.Method + " " + r.Path; !want[name] {
			t.Errorf("%s is there", name)
		} else {
			delete(want, name)
		}
	}
	for name := range want {
		t.Errorf("%s is missing", name)
	}
}

func TestAnAccountOnAServerForPhonesOnly(t *testing.T) {
	a := newPhonesAPI(t)
	if code, _ := a.do("GET", "/health", "", nil); code != 200 {
		t.Fatal(code)
	}
	_, info := a.do("GET", "/api/v1/info", "", nil)
	if d := data(info); d["phone_sync"] != true || d["registration_open"] != true || d["custom_exercises"] != nil {
		t.Fatalf("info = %v", d)
	}
	token, refresh := a.register("a@example.com")
	if code, body := a.do("POST", "/api/v1/sync", token, pushOf("p", syncDoc("one", "x"))); code != 200 {
		t.Fatal(code, body)
	}
	if code, body := a.do("GET", "/api/v1/export", token, nil); code != 200 || len(body["phone_documents"].([]any)) != 1 || body["schema_version"] == nil {
		t.Fatal(code, body)
	}
	if code, _ := a.do("GET", "/api/v1/export?format=csv", token, nil); code != 400 {
		t.Fatal(code)
	}
	if code, _ := a.do("DELETE", "/api/v1/me/sessions", token, nil); code != 200 {
		t.Fatal(code)
	}
	if code, _ := a.do("GET", "/api/v1/export", token, nil); code != 401 {
		t.Fatalf("the session goes on: %d", code)
	}
	if code, _ := a.refresh(refresh); code != 401 {
		t.Fatalf("the refresh token goes on: %d", code)
	}
	token, _ = a.login("a@example.com")
	if code, body := a.do("DELETE", "/api/v1/me", token, map[string]string{"current_password": "password123"}); code != 200 {
		t.Fatal(code, body)
	}
}

// A second server on the same database, or the same one after a restart, counts on.
func TestSignInLimitsAreSharedAndOutliveARestart(t *testing.T) {
	a := newAPI(t)
	a.register("a@example.com")
	guess := func() int {
		code, _ := a.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "a@example.com", "password": "wrong-password"})
		return code
	}
	for range 5 {
		if code := guess(); code != 401 {
			t.Fatal(code)
		}
	}
	a.r = gin.New()
	Setup(a.r, controllers.NewHandler(stores.New(db.DB)))
	if code := guess(); code != 429 {
		t.Fatalf("the sixth guess on another server = %d", code)
	}
	var plain int
	if err := db.DB.QueryRow(`SELECT COUNT(*) FROM limits WHERE name LIKE '%example%'`).Scan(&plain); err != nil || plain != 0 {
		t.Fatalf("%d addresses stored readable, %v", plain, err)
	}
}
