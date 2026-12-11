package controllers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
)

func registerRequest(t *testing.T, email string) int {
	t.Helper()
	c, w := newContext(0, "POST", "/api/v1/auth/register",
		map[string]string{"email": email, "password": "password123"})
	th.Register(c)
	return w.Code
}

func userCount(t *testing.T) int {
	t.Helper()
	var n int
	if err := db.DB.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&n); err != nil {
		t.Fatalf("count users: %v", err)
	}
	return n
}

func TestRegisterOpenCreatesAccounts(t *testing.T) {
	setupTestDB(t)
	setRegistration(t, config.RegistrationOpen)

	if code := registerRequest(t, "first@example.com"); code != http.StatusCreated {
		t.Fatalf("status = %d, want 201", code)
	}
	// Open means open: a second, unrelated person may still sign up.
	if code := registerRequest(t, "second@example.com"); code != http.StatusCreated {
		t.Fatalf("second register status = %d, want 201", code)
	}
	if n := userCount(t); n != 2 {
		t.Errorf("user count = %d, want 2", n)
	}
}

func TestRegisterClosedRejectsAndWritesNothing(t *testing.T) {
	setupTestDB(t)
	setRegistration(t, config.RegistrationClosed)

	c, w := newContext(0, "POST", "/api/v1/auth/register",
		map[string]string{"email": "someone@example.com", "password": "password123"})
	th.Register(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403", w.Code)
	}
	body := decodeResponse(t, w)
	if body["error"] != utils.CodeRegistrationClosed.Message(nil) || body["code"] != "REGISTRATION_CLOSED" {
		t.Errorf("body = %v, want REGISTRATION_CLOSED", body)
	}
	// The rejection must happen before the insert, not merely be reported after one.
	if n := userCount(t); n != 0 {
		t.Errorf("user count = %d, want 0 — a closed instance created an account", n)
	}
}

// A closed instance must not answer differently for a malformed body than for a valid
// one: the reject comes first, so probing register with junk cannot be used to tell a
// closed Lyftr from one that is merely rejecting the payload.
func TestRegisterClosedRejectsBeforeReadingTheBody(t *testing.T) {
	setupTestDB(t)
	setRegistration(t, config.RegistrationClosed)

	c, w := newContext(0, "POST", "/api/v1/auth/register", map[string]string{"email": "not-an-email"})
	th.Register(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403 (got the validation error instead)", w.Code)
	}
}

func TestRegisterFirstUserOpensOnceThenCloses(t *testing.T) {
	setupTestDB(t)
	setRegistration(t, config.RegistrationFirstUser)

	if code := registerRequest(t, "owner@example.com"); code != http.StatusCreated {
		t.Fatalf("owner register status = %d, want 201", code)
	}

	c, w := newContext(0, "POST", "/api/v1/auth/register",
		map[string]string{"email": "scraper@example.com", "password": "password123"})
	th.Register(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("second register status = %d, want 403", w.Code)
	}
	// Identical to the closed message: a caller cannot tell first-user from closed.
	if body := decodeResponse(t, w); body["error"] != utils.CodeRegistrationClosed.Message(nil) || body["code"] != "REGISTRATION_CLOSED" {
		t.Errorf("body = %v, want REGISTRATION_CLOSED", body)
	}
	if n := userCount(t); n != 1 {
		t.Errorf("user count = %d, want 1", n)
	}
}

// Known gap, stated rather than papered over: nothing here proves Register *picks*
// CreateFirst in first-user mode. Swapping that line back to Create leaves every test
// above green, because the handler's pre-check already covers the sequential path and
// the difference only shows under a genuine interleaving — which cannot be produced
// deterministically through the handler. A concurrent version of this test would pass by
// luck as often as not, which is worse than an honest note.
//
// The handler's pre-check is a fast reject, not the guard. Two requests arriving at a
// fresh instance can both see an empty table and both be waved through — which is the
// exact race first-user exists to prevent — so the count is repeated inside the insert
// transaction. This calls the store directly because the interleaving cannot be produced
// through the handler: it is the state CreateFirst sees, not the order of two HTTP calls.
func TestCreateFirstRefusesOnceTheSlotIsTaken(t *testing.T) {
	setupTestDB(t)

	s := stores.New(db.DB)
	if _, err := s.User.CreateFirst("owner@example.com", "hash", nil); err != nil {
		t.Fatalf("first CreateFirst: %v", err)
	}

	_, err := s.User.CreateFirst("scraper@example.com", "hash", nil)
	if !errors.Is(err, stores.ErrRegistrationClosed) {
		t.Fatalf("second CreateFirst err = %v, want ErrRegistrationClosed", err)
	}
	if n := userCount(t); n != 1 {
		t.Errorf("user count = %d, want 1 — the race guard let a second account through", n)
	}
}

// A rejected CreateFirst must not leave a half-written account behind: the users insert
// and the user_settings insert share one transaction with the count.
func TestCreateFirstRollsBackCleanly(t *testing.T) {
	setupTestDB(t)

	s := stores.New(db.DB)
	if _, err := s.User.CreateFirst("owner@example.com", "hash", nil); err != nil {
		t.Fatalf("first CreateFirst: %v", err)
	}
	if _, err := s.User.CreateFirst("scraper@example.com", "hash", nil); err == nil {
		t.Fatal("expected the second CreateFirst to fail")
	}

	var settings int
	if err := db.DB.QueryRow(`SELECT COUNT(*) FROM user_settings`).Scan(&settings); err != nil {
		t.Fatalf("count settings: %v", err)
	}
	if settings != 1 {
		t.Errorf("user_settings rows = %d, want 1", settings)
	}
}

func TestUserCount(t *testing.T) {
	setupTestDB(t)
	s := stores.New(db.DB)

	if n, err := s.User.Count(); err != nil || n != 0 {
		t.Fatalf("Count on an empty table = %d (err %v), want 0", n, err)
	}
	createTestUser(t)
	if n, err := s.User.Count(); err != nil || n != 1 {
		t.Errorf("Count = %d (err %v), want 1", n, err)
	}
}

// Register used to assemble its response from the request, leaving created_at at Go's
// zero time. That serialises as "0001-01-01T00:00:00Z", which is truthy and parses fine,
// so the clients formatted it rather than rejecting it — a brand new account's Settings
// page read "Member since December 1".
func TestRegisterReturnsRealTimestamps(t *testing.T) {
	setupTestDB(t)
	setRegistration(t, config.RegistrationOpen)

	c, w := newContext(0, "POST", "/api/v1/auth/register",
		map[string]string{"email": "timestamps@example.com", "password": "password123"})
	th.Register(c)
	if w.Code != http.StatusCreated {
		t.Fatalf("status = %d, want 201", w.Code)
	}

	body := decodeResponse(t, w)
	data, _ := body["data"].(map[string]any)
	user, _ := data["user"].(map[string]any)
	created, _ := user["created_at"].(string)
	if created == "" {
		t.Fatal("no created_at in the register response")
	}
	ts, err := time.Parse(time.RFC3339, created)
	if err != nil {
		t.Fatalf("created_at %q does not parse: %v", created, err)
	}
	if ts.IsZero() || ts.Year() < 2000 {
		t.Errorf("created_at = %q, want a real timestamp", created)
	}
}

// A sign-in for an address with no account used to return before hashing, while a real
// address paid a full bcrypt round. That is a 12x difference in practice — an oracle for
// which addresses are registered, which is exactly what giving both cases the same
// message is meant to prevent.
//
// Asserted as a ratio rather than an absolute, since bcrypt cost and machine speed both
// move. The bound is loose on purpose: this catches "one path skips bcrypt entirely",
// not micro-variation.
func TestLoginDoesNotLeakAccountExistenceByTiming(t *testing.T) {
	setupTestDB(t)

	const password = "password123"
	c, w := newContext(0, "POST", "/api/v1/auth/register",
		map[string]string{"email": "timing@lyftr.local", "password": password})
	th.Register(c)
	if w.Code != http.StatusCreated {
		t.Fatalf("register status = %d", w.Code)
	}

	attempt := func(email string) time.Duration {
		start := time.Now()
		c, w := newContext(0, "POST", "/api/v1/auth/login",
			map[string]string{"email": email, "password": "definitely-the-wrong-password"})
		th.Login(c)
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("login status = %d, want 401", w.Code)
		}
		return time.Since(start)
	}

	// Median of a handful, so one scheduling hiccup cannot decide the result.
	median := func(email string) time.Duration {
		const n = 5
		var xs []time.Duration
		for i := 0; i < n; i++ {
			xs = append(xs, attempt(email))
		}
		sort.Slice(xs, func(i, j int) bool { return xs[i] < xs[j] })
		return xs[n/2]
	}

	existing := median("timing@lyftr.local")
	missing := median("no-such-account@lyftr.local")

	ratio := float64(existing) / float64(missing)
	if ratio > 3 || ratio < 1.0/3 {
		t.Errorf("existing=%v missing=%v (%.1fx apart) — one path is skipping the password comparison",
			existing, missing, ratio)
	}
}

func loginRequest(t *testing.T, email, password string) (int, map[string]any) {
	t.Helper()
	c, w := newContext(0, "POST", "/api/v1/auth/login",
		map[string]string{"email": email, "password": password})
	th.Login(c)
	return w.Code, decodeResponse(t, w)
}

// seedCollidingAccounts models an install that predates the case-insensitive index:
// the index is dropped and two case variants are inserted directly.
func seedCollidingAccounts(t *testing.T, a, passA, b, passB string) (int64, int64) {
	t.Helper()
	if _, err := db.DB.Exec(`DROP INDEX idx_users_email_nocase`); err != nil {
		t.Fatalf("drop index: %v", err)
	}
	insert := func(email, pass string) int64 {
		hash, err := utils.HashPassword(pass)
		if err != nil {
			t.Fatalf("hash: %v", err)
		}
		res, err := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES (?, ?)`, email, hash)
		if err != nil {
			t.Fatalf("insert %s: %v", email, err)
		}
		id, _ := res.LastInsertId()
		if _, err := db.DB.Exec(`INSERT INTO user_settings (user_id) VALUES (?)`, id); err != nil {
			t.Fatalf("insert settings: %v", err)
		}
		return id
	}
	return insert(a, passA), insert(b, passB)
}

func TestRegisterRejectsAnAddressDifferingOnlyInCase(t *testing.T) {
	setupTestDB(t)
	if code := registerRequest(t, "carter@example.com"); code != http.StatusCreated {
		t.Fatalf("first register = %d, want 201", code)
	}
	c, w := newContext(0, "POST", "/api/v1/auth/register",
		map[string]string{"email": "Carter@Example.COM", "password": "password123"})
	th.Register(c)
	if w.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409", w.Code)
	}
	if body := decodeResponse(t, w); body["error"] != "That email is already registered." || body["code"] != "EMAIL_TAKEN" {
		t.Errorf("body = %v", body)
	}
	if n := userCount(t); n != 1 {
		t.Errorf("users = %d, want 1", n)
	}
}

func TestLoginIgnoresCase(t *testing.T) {
	setupTestDB(t)
	registerAndLogin(t, "Carter@Example.com", "password123")

	code, body := loginRequest(t, "carter@example.com", "password123")
	if code != http.StatusOK {
		t.Fatalf("status = %d, want 200", code)
	}
	data, _ := body["data"].(map[string]any)
	user, _ := data["user"].(map[string]any)
	if user["email"] != "Carter@Example.com" {
		t.Errorf("email = %v, want the stored spelling", user["email"])
	}

	code, body = loginRequest(t, "CARTER@example.com", "wrongpassword1")
	if code != http.StatusUnauthorized || body["error"] != "Invalid email or password." || body["code"] != "INVALID_CREDENTIALS" {
		t.Errorf("wrong password = %d %v, want 401 generic", code, body)
	}
	if _, has := body["params"]; has {
		t.Errorf("params present: %v", body)
	}
	_, unknown := loginRequest(t, "nobody@example.com", "wrongpassword1")
	if fmt.Sprint(unknown) != fmt.Sprint(body) {
		t.Errorf("unknown address %v differs from wrong password %v", unknown, body)
	}
}

func TestLoginOnACollidingInstall(t *testing.T) {
	setupTestDB(t)
	upper, lower := seedCollidingAccounts(t, "Carter@x.com", "password-upper", "carter@x.com", "password-lower")

	check := func(email, pass string, want int64) {
		code, body := loginRequest(t, email, pass)
		if code != http.StatusOK {
			t.Fatalf("%s = %d, want 200", email, code)
		}
		data, _ := body["data"].(map[string]any)
		user, _ := data["user"].(map[string]any)
		if id, _ := user["id"].(float64); int64(id) != want {
			t.Errorf("%s signed in as %v, want %d", email, id, want)
		}
	}
	check("Carter@x.com", "password-upper", upper)
	check("carter@x.com", "password-lower", lower)

	for _, pass := range []string{"password-upper", "password-lower"} {
		if code, _ := loginRequest(t, "CARTER@x.com", pass); code != http.StatusUnauthorized {
			t.Errorf("ambiguous address with %q = %d, want 401", pass, code)
		}
	}
}

func TestRegisterOnACollidingInstallStillRefusesAVariant(t *testing.T) {
	setupTestDB(t)
	seedCollidingAccounts(t, "Carter@x.com", "password-upper", "carter@x.com", "password-lower")

	if code := registerRequest(t, "CARTER@x.com"); code != http.StatusConflict {
		t.Fatalf("status = %d, want 409", code)
	}
	if n := userCount(t); n != 2 {
		t.Errorf("users = %d, want 2", n)
	}
}

const testInviteCode = "correct-horse-battery"

func setAccessOptions(t *testing.T, invite string, terms bool) {
	t.Helper()
	config.C.InviteCode = invite
	if terms {
		config.C.TermsURL = "https://example.com/terms"
		config.C.PrivacyURL = "https://example.com/privacy"
	}
}

func registerWith(extra map[string]any) (int, map[string]any) {
	body := map[string]any{"email": "new@example.com", "password": "password123"}
	for k, v := range extra {
		body[k] = v
	}
	c, w := newContext(0, "POST", "/api/v1/auth/register", body)
	th.Register(c)
	var out map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}

func consentAt(t *testing.T, email string) sql.NullString {
	t.Helper()
	var v sql.NullString
	if err := db.DB.QueryRow(`SELECT consent_at FROM users WHERE email = ?`, email).Scan(&v); err != nil {
		t.Fatalf("read consent_at: %v", err)
	}
	return v
}

func TestRegisterNeedsInviteCodeWhenSet(t *testing.T) {
	for _, mode := range []string{config.RegistrationOpen, config.RegistrationFirstUser} {
		t.Run(mode, func(t *testing.T) {
			setupTestDB(t)
			setRegistration(t, mode)
			setAccessOptions(t, testInviteCode, false)

			code, body := registerWith(nil)
			if code != http.StatusForbidden || body["code"] != "INVITE_CODE_INVALID" {
				t.Fatalf("no code: status %d body %v, want 403 INVITE_CODE_INVALID", code, body)
			}
			if n := userCount(t); n != 0 {
				t.Errorf("user count = %d, want 0", n)
			}
			code, _ = registerWith(map[string]any{"invite_code": "  " + testInviteCode + " "})
			if code != http.StatusCreated {
				t.Fatalf("right code (padded): status %d, want 201", code)
			}
		})
	}
}

func TestRegisterRejectsWrongInviteCode(t *testing.T) {
	setupTestDB(t)
	setAccessOptions(t, testInviteCode, false)

	code, wrong := registerWith(map[string]any{"invite_code": "not-the-code-at-all"})
	_, missing := registerWith(nil)
	if code != http.StatusForbidden || wrong["code"] != "INVITE_CODE_INVALID" {
		t.Fatalf("status %d body %v, want 403 INVITE_CODE_INVALID", code, wrong)
	}
	if wrong["error"] != missing["error"] || wrong["code"] != missing["code"] {
		t.Errorf("wrong and missing differ: %v vs %v", wrong, missing)
	}
	// Refused before the password is looked at, let alone hashed: a password bcrypt would
	// refuse still gets the invite answer.
	long := strings.Repeat("a", 80)
	if _, body := registerWith(map[string]any{"password": long}); body["code"] != "INVITE_CODE_INVALID" {
		t.Errorf("body = %v, want the invite check to run before the password checks", body)
	}
	if n := userCount(t); n != 0 {
		t.Errorf("user count = %d, want 0", n)
	}
}

func TestRegisterNeedsConsentWhenTermsAdvertised(t *testing.T) {
	setupTestDB(t)
	setAccessOptions(t, "", true)

	for name, extra := range map[string]map[string]any{
		"absent": nil,
		"false":  {"consent": false},
	} {
		code, body := registerWith(extra)
		if code != http.StatusUnprocessableEntity || body["code"] != "CONSENT_REQUIRED" {
			t.Fatalf("%s: status %d body %v, want 422 CONSENT_REQUIRED", name, code, body)
		}
	}
	if n := userCount(t); n != 0 {
		t.Errorf("user count = %d, want 0", n)
	}
	if code, _ := registerWith(map[string]any{"consent": true}); code != http.StatusCreated {
		t.Fatalf("with consent: status %d, want 201", code)
	}
}

func TestRegisterStoresConsentTime(t *testing.T) {
	for _, mode := range []string{config.RegistrationOpen, config.RegistrationFirstUser} {
		t.Run(mode, func(t *testing.T) {
			setupTestDB(t)
			setRegistration(t, mode)
			setAccessOptions(t, "", true)

			before := time.Now().UTC().Add(-time.Minute)
			if code, _ := registerWith(map[string]any{"consent": true}); code != http.StatusCreated {
				t.Fatalf("status %d, want 201", code)
			}
			got := consentAt(t, "new@example.com")
			if !got.Valid {
				t.Fatal("consent_at is NULL after a consenting registration")
			}
			var at time.Time
			if err := db.DB.QueryRow(`SELECT consent_at FROM users WHERE email = ?`, "new@example.com").Scan(&at); err != nil {
				t.Fatalf("scan consent_at as time: %v", err)
			}
			if at.Before(before) || at.After(time.Now().Add(time.Minute)) {
				t.Errorf("consent_at = %v, want about now", at)
			}
		})
	}
}

func TestInfoOmitsInviteAndTermsByDefault(t *testing.T) {
	setupTestDB(t)

	c, w := newContext(0, "GET", "/api/v1/info", nil)
	th.ServerInfo(c)
	data := decodeResponse(t, w)["data"].(map[string]any)
	for _, k := range []string{"invite_required", "terms_url", "privacy_url"} {
		if _, ok := data[k]; ok {
			t.Errorf("%s is present on a default server: %v", k, data[k])
		}
	}

	// A client that sends the new fields to a server that asks for neither changes nothing.
	for _, extra := range []map[string]any{nil, {"invite_code": "anything", "consent": true}} {
		email := "a@example.com"
		if extra != nil {
			email = "b@example.com"
		}
		code, _ := registerWith(mergeMaps(extra, map[string]any{"email": email}))
		if code != http.StatusCreated {
			t.Fatalf("register with %v: status %d, want 201", extra, code)
		}
		if consentAt(t, email).Valid {
			t.Errorf("consent_at stored for %s on a server with no terms", email)
		}
	}

	setAccessOptions(t, testInviteCode, true)
	c, w = newContext(0, "GET", "/api/v1/info", nil)
	th.ServerInfo(c)
	data = decodeResponse(t, w)["data"].(map[string]any)
	if data["invite_required"] != true || data["terms_url"] != "https://example.com/terms" || data["privacy_url"] != "https://example.com/privacy" {
		t.Errorf("configured info = %v", data)
	}
}

func mergeMaps(a, b map[string]any) map[string]any {
	out := map[string]any{}
	for k, v := range a {
		out[k] = v
	}
	for k, v := range b {
		out[k] = v
	}
	return out
}
