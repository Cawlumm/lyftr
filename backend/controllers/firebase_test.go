package controllers

import (
	"slices"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/firebaseauth"
	"github.com/Cawlumm/lyftr-backend/firebaseauth/firebasetest"
	"github.com/Cawlumm/lyftr-backend/social"
	"github.com/Cawlumm/lyftr-backend/social/socialtest"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/golang-jwt/jwt/v5"
)

// Every test here has Firebase in its name: CI runs them again against Google's Auth emulator.

// setupFirebase is a server with ACCOUNT_LOGIN=firebase. Account 7 is Person@example.com with the password
// "old password".
func setupFirebase(t *testing.T) *firebasetest.Google {
	t.Helper()
	setupTestDB(t)
	db.DB.SetMaxOpenConns(1)
	g := firebasetest.New(t)
	config.C.JWTSecret = "test-secret-test-secret-test-secret-1"
	config.C.AccountLogin, config.C.Firebase = config.LoginFirebase, g.Config
	th = NewHandler(th.s)
	th.google = firebaseauth.New(g.Config, g)
	if _, err := db.DB.Exec(`INSERT INTO users (id, email, password_hash) VALUES (7, 'Person@example.com', ?)`, accounts.NoPassword()); err != nil {
		t.Fatal(err)
	}
	id, err := th.google.Create(t.Context(), "Person@example.com", "old password")
	if err == nil {
		err = th.accounts.Join(t.Context(), 7, storedHash(t, 7), th.passwordWith(id, "Person@example.com"))
	}
	if err != nil {
		t.Fatal(err)
	}
	g.Forget()
	return g
}

func register(t *testing.T, body map[string]any) (int, map[string]any) {
	t.Helper()
	c, w := newContext(0, "POST", "/x", body)
	c.Request.RemoteAddr = home + ":1"
	th.Register(c)
	return w.Code, decodeResponse(t, w)
}

func account(email, password string) map[string]any {
	return map[string]any{"email": email, "password": password}
}

func gets(t *testing.T, email, password string, want int) {
	t.Helper()
	if code, body := loginRequestFrom(home, email, password); code != want {
		t.Fatalf("sign in as %s = %d %s, want %d", email, code, body, want)
	}
}

// session is what a sign-up or sign-in answered with.
func session(t *testing.T, body map[string]any) (access, refresh string, uid int64) {
	t.Helper()
	d := body["data"].(map[string]any)
	return d["token"].(string), d["refresh_token"].(string), int64(d["user"].(map[string]any)["id"].(float64))
}

func TestFirebaseSignUpAndSignIn(t *testing.T) {
	g := setupFirebase(t)
	code, body := register(t, account("new@example.com", "password-1"))
	if code != 201 {
		t.Fatal(code, body)
	}
	_, refresh, uid := session(t, body)
	if refreshWith(t, refresh) != 200 {
		t.Fatal("the session cannot be renewed")
	}
	if accounts.HasPassword(storedHash(t, uid)) {
		t.Fatal("a password is kept here")
	}
	gets(t, "NEW@example.com", "password-1", 200)
	gets(t, "new@example.com", "password-2", 401)
	gets(t, "Person@example.com", "old password", 200)

	// The demo of the methods: the password is one, and no provider.
	_, body = call(t, uid, "sign-in", nil)
	if d := body["data"].(map[string]any); d["password"] != true || len(d["social"].([]any)) != 0 {
		t.Fatal(d)
	}

	g.Forget()
	code, body = register(t, account("New@example.com", "password-9"))
	wants(t, "an address in use", code, body, 409, "EMAIL_TAKEN")
	if len(g.Calls()) != 0 {
		t.Fatal(g.Calls())
	}
}

func TestFirebaseIsNotAskedWhatTheRulesRefuse(t *testing.T) {
	g := setupFirebase(t)
	b := account("new@example.com", "password-1")
	try := func(status int, id string) {
		t.Helper()
		code, body := register(t, b)
		wants(t, id, code, body, status, id)
		if len(g.Calls()) != 0 {
			t.Fatalf("%s: Google was asked %v", id, g.Calls())
		}
	}
	config.C.Registration = config.RegistrationClosed
	try(403, "REGISTRATION_CLOSED")
	config.C.Registration, config.C.InviteCode = config.RegistrationOpen, "an-invite-code-1234"
	try(403, "INVITE_CODE_INVALID")
	b["invite_code"] = "an-invite-code-1234"
	config.C.TermsURL, config.C.PrivacyURL = "https://example.com/t", "https://example.com/p"
	try(422, "CONSENT_REQUIRED")
}

func TestFirebaseSignInTellsNothingAboutTheAddress(t *testing.T) {
	g := setupFirebase(t)
	// A user of Google's without an account here answers like any other refusal.
	if _, err := th.google.Create(t.Context(), "left@example.com", "password-1"); err != nil {
		t.Fatal(err)
	}
	var first string
	for _, at := range [][2]string{{"person@example.com", "wrong"}, {"nobody@example.com", "wrong"}, {"left@example.com", "password-1"}} {
		start := time.Now()
		code, body := loginRequestFrom(home, at[0], at[1])
		if code != 401 || time.Since(start) < signInFloor {
			t.Fatal(at, code, body, time.Since(start))
		}
		if first == "" {
			first = body
		} else if body != first {
			t.Fatal("another answer:", body)
		}
	}
	g.Down(true)
	code, body := loginRequestFrom(home, "person@example.com", "old password")
	if code != 503 {
		t.Fatal(code, body)
	}
}

// Google counts wrong passwords too and may shut the address for everybody, so ours refuses first.
func TestFirebaseIsNotAskedPastOurLimit(t *testing.T) {
	g := setupFirebase(t)
	for range 5 {
		gets(t, "person@example.com", "wrong", 401)
	}
	g.Forget()
	gets(t, "person@example.com", "wrong", 429)
	gets(t, "person@example.com", "old password", 429)
	if len(g.Calls()) != 0 {
		t.Fatal(g.Calls())
	}
}

// Without an answer of Google's nothing was learnt, so it is no try at the password.
func TestFirebaseOutageCostsNoTries(t *testing.T) {
	g := setupFirebase(t)
	g.Down(true)
	for range 7 {
		gets(t, "person@example.com", "old password", 503)
	}
	g.Down(false)
	gets(t, "person@example.com", "old password", 200)
}

// What Google accepts and this database does not keep is removed again.
func TestFirebaseHalfASignUpLeavesNothing(t *testing.T) {
	g := setupFirebase(t)
	if _, err := db.DB.Exec(`CREATE TRIGGER no_accounts BEFORE INSERT ON users BEGIN SELECT RAISE(ABORT, 'disk'); END`); err != nil {
		t.Fatal(err)
	}
	code, body := register(t, account("new@example.com", "password-1"))
	if code < 500 {
		t.Fatal(code, body)
	}
	if got := g.Users(t); !slices.Equal(got, []string{"person@example.com"}) {
		t.Fatal(got)
	}
	if _, err := db.DB.Exec(`DROP TRIGGER no_accounts`); err != nil {
		t.Fatal(err)
	}
	if code, body = register(t, account("new@example.com", "password-1")); code != 201 {
		t.Fatal(code, body)
	}
}

// A user of Google's that was left behind, without an account here, is nobody's: the next sign-up with its
// address has it, with the password of that sign-up.
func TestFirebaseSignUpTakesOverALeftover(t *testing.T) {
	g := setupFirebase(t)
	if _, err := th.google.Create(t.Context(), "left@example.com", "password-1"); err != nil {
		t.Fatal(err)
	}
	if code, body := register(t, account("left@example.com", "another password")); code != 201 {
		t.Fatal(code, body)
	}
	gets(t, "left@example.com", "another password", 200)
	gets(t, "left@example.com", "password-1", 401)
	if got := g.Users(t); !slices.Equal(got, []string{"left@example.com", "person@example.com"}) {
		t.Fatal(got)
	}
}

func TestFirebaseNewPasswordEndsEverySession(t *testing.T) {
	setupFirebase(t)
	code, body := register(t, account("new@example.com", "password-1"))
	if code != 201 {
		t.Fatal(code, body)
	}
	_, refresh, uid := session(t, body)
	was := tokenVersion(t, uid)

	code, body = call(t, uid, "password", map[string]any{"current_password": "wrong", "new_password": "password-2"})
	wants(t, "a wrong current one", code, body, 401, "WRONG_CURRENT_PASSWORD")
	code, body = call(t, uid, "password", map[string]any{"current_password": "password-1", "new_password": "password-2"})
	if code != 200 || tokenVersion(t, uid) != was+2 || refreshWith(t, refresh) != 401 {
		t.Fatal(code, body)
	}
	gets(t, "new@example.com", "password-1", 401)
	gets(t, "new@example.com", "password-2", 200)
}

// Google refuses, so the old password is still the password: the other devices have ended, which happens
// before Google is asked, and the device that asked keeps a session (firebase_change_test.go). This used to
// move the version a second time and answer that signing in was not possible, which signed the owner out too
// and left open whether the password had changed.
func TestFirebaseDownWhileSettingAPassword(t *testing.T) {
	g := setupFirebase(t)
	was := tokenVersion(t, 7)
	g.Fail("accounts:update", "INTERNAL_ERROR")
	code, body := call(t, 7, "password", map[string]any{"current_password": "old password", "new_password": "password-2"})
	wants(t, "no Google", code, body, 503, "PASSWORD_NOT_CHANGED")
	if tokenVersion(t, 7) != was+1 {
		t.Fatal("the sessions go on")
	}
	gets(t, "person@example.com", "old password", 200)
	g.Fail("accounts:update", "")
	if code, body = call(t, 7, "password", map[string]any{"current_password": "old password", "new_password": "password-2"}); code != 200 {
		t.Fatal(code, body)
	}
	gets(t, "person@example.com", "password-2", 200)
}

func TestFirebaseSignInFollowsANewAddress(t *testing.T) {
	g := setupFirebase(t)
	if code, body := register(t, account("taken@example.com", "password-1")); code != 201 {
		t.Fatal(code, body)
	}
	move := func(to string) (int, map[string]any) {
		return call(t, 7, "email", map[string]any{"email": to, "current_password": "old password"})
	}
	code, body := move("taken@example.com")
	wants(t, "another account's", code, body, 409, "EMAIL_TAKEN")

	// A leftover at the new address is in nobody's way.
	if _, err := th.google.Create(t.Context(), "moved@example.com", "password-1"); err != nil {
		t.Fatal(err)
	}
	if code, body = move("moved@example.com"); code != 200 {
		t.Fatal(code, body)
	}
	gets(t, "moved@example.com", "old password", 200)
	gets(t, "person@example.com", "old password", 401)
	if got := g.Users(t); !slices.Equal(got, []string{"moved@example.com", "taken@example.com"}) {
		t.Fatal(got)
	}
	all, err := th.accounts.Identities(t.Context(), 7)
	if err != nil || len(all) != 1 || all[0].Email != "moved@example.com" {
		t.Fatal(all, err)
	}

	g.Fail("accounts:update", "INTERNAL_ERROR")
	code, body = move("again@example.com")
	wants(t, "no Google", code, body, 503, "SIGN_IN_UNAVAILABLE")
	if storedEmail(t, 7) != "moved@example.com" {
		t.Fatal(storedEmail(t, 7))
	}
}

// askLink asks for the mail at a moment and waits until it is sent.
func askLink(t *testing.T, email, language string, now time.Time) (int, string) {
	t.Helper()
	th.reset.wait = 0
	th.now = func() time.Time { return now }
	defer func() { th.now = time.Now }()
	c, w := newContext(0, "POST", "/x", map[string]string{"email": email, "lang": language})
	c.Request.RemoteAddr = home + ":1234"
	th.ForgotPassword(c)
	th.FinishMail()
	return w.Code, w.Body.String()
}

func byLink(t *testing.T, code, password string) (int, map[string]any) {
	t.Helper()
	c, w := newContext(0, "POST", "/x", map[string]string{"code": code, "new_password": password})
	c.Request.RemoteAddr = home + ":1"
	th.ResetByLink(c)
	return w.Code, decodeResponse(t, w)
}

func TestFirebaseResetByLink(t *testing.T) {
	g := setupFirebase(t)
	_, body := loginAnswer(t, "person@example.com", "old password")
	access, refresh, uid := session(t, body)
	was := tokenVersion(t, uid)

	if code, answer := askLink(t, "PERSON@example.com", "es", time.Now()); code != 200 {
		t.Fatal(code, answer)
	}
	link := g.Code(t, "person@example.com")
	if link == "" {
		t.Fatal("no mail")
	}
	code, got := byLink(t, "made-up", "password-2")
	wants(t, "a made-up code", code, got, 400, "RESET_CODE_INVALID")
	if tokenVersion(t, uid) != was {
		t.Fatal("a wrong code ended sessions")
	}
	code, got = byLink(t, link, "password-2")
	if code != 200 || got["data"].(map[string]any)["token"] != nil {
		t.Fatal(code, got)
	}
	// The auth middleware holds an access token to this number.
	claims, err := utils.ValidateToken(access)
	if err != nil || tokenVersion(t, uid) == was || claims.TokenVersion != was || refreshWith(t, refresh) != 401 {
		t.Fatal("the sessions go on", err)
	}
	gets(t, "person@example.com", "old password", 401)
	gets(t, "person@example.com", "password-2", 200)
	code, got = byLink(t, link, "password-3")
	wants(t, "a second time", code, got, 400, "RESET_CODE_INVALID")
}

func TestFirebaseForgotTellsNothingAboutTheAddress(t *testing.T) {
	g := setupFirebase(t)
	th.reset.wait = 200 * time.Millisecond
	var first string
	for _, email := range []string{"person@example.com", "nobody@example.com"} {
		c, w := newContext(0, "POST", "/x", map[string]string{"email": email})
		c.Request.RemoteAddr = home + ":1234"
		start := time.Now()
		th.ForgotPassword(c)
		if w.Code != 200 || time.Since(start) < th.reset.wait {
			t.Fatal(w.Code, time.Since(start))
		}
		if first == "" {
			first = w.Body.String()
		} else if w.Body.String() != first {
			t.Fatal(w.Body.String())
		}
	}
	th.FinishMail()
	// Google is asked for nobody but an account.
	if got := g.Calls(); !slices.Equal(got, []string{"accounts:lookup", "accounts:sendOobCode"}) {
		t.Fatal(got)
	}
}

func TestFirebaseMailIsLimited(t *testing.T) {
	g := setupFirebase(t)
	now := time.Now()
	for n := range 2 {
		if code, _ := askLink(t, "person@example.com", "", now); code != 200 {
			t.Fatal(n, code)
		}
	}
	g.Forget()
	if code, _ := askLink(t, "person@example.com", "", now); code != 429 || len(g.Calls()) != 0 {
		t.Fatal(code, g.Calls())
	}
}

// Somebody who knew the password for a while joins a provider of their own by way of their own address.
func TestFirebaseResetPutsStrangersOut(t *testing.T) {
	g := setupFirebase(t)
	thief := accounts.Identity{Provider: "google", Subject: "thief", Email: "thief@example.com", Added: time.Now()}
	if err := th.accounts.Join(t.Context(), 7, storedHash(t, 7), thief); err != nil {
		t.Fatal(err)
	}
	askLink(t, "person@example.com", "", time.Now())
	if code, body := byLink(t, g.Code(t, "person@example.com"), "the owner's"); code != 200 {
		t.Fatal(code, body)
	}
	if _, err := th.accounts.ByIdentity(t.Context(), "google", "thief"); err != accounts.ErrNone {
		t.Fatal("the stranger is still in:", err)
	}
}

func TestFirebaseInfo(t *testing.T) {
	setupFirebase(t)
	c, w := newContext(0, "GET", "/x", nil)
	th.ServerInfo(c)
	d := decodeResponse(t, w)["data"].(map[string]any)
	if d["password_reset"] != "link" || len(d["social"].([]any)) != 0 {
		t.Fatal(d)
	}
}

func loginAnswer(t *testing.T, email, password string) (int, map[string]any) {
	t.Helper()
	c, w := newContext(0, "POST", "/x", map[string]string{"email": email, "password": password})
	c.Request.RemoteAddr = home + ":1"
	th.Login(c)
	return w.Code, decodeResponse(t, w)
}

// firebaseSignIns is setupFirebase with both providers. The tokens are signed by a stand-in for Apple and
// Google whose signature nobody here checks: that is Google's part.
func firebaseSignIns(t *testing.T) (*firebasetest.Google, *socialtest.Providers) {
	t.Helper()
	g := setupFirebase(t)
	return g, withProviders(t, g)
}

// withProviders offers Apple and Google on a server of setupFirebase.
func withProviders(t *testing.T, g *firebasetest.Google) *socialtest.Providers {
	t.Helper()
	p := g.Providers
	config.C.Social = p.Config
	config.C.Social.GoogleClients = nil
	config.C.FirebaseProviders = []string{"apple", "google"}
	th.social = social.New(config.C.Social, p)
	th.now = func() time.Time { return p.Now }
	return p
}

func TestFirebaseSocialMakesOneAccount(t *testing.T) {
	g, p := firebaseSignIns(t)
	uid := in(t, proof(p, "google", "s", "g@example.com"), true)
	if got := in(t, proof(p, "google", "s", "g@example.com"), false); got != uid {
		t.Fatal("another account")
	}
	if got := g.Users(t); !slices.Equal(got, []string{"g@example.com", "person@example.com"}) {
		t.Fatal(got)
	}
	_, body := call(t, uid, "sign-in", nil)
	if d := body["data"].(map[string]any); d["password"] != false || len(d["social"].([]any)) != 1 {
		t.Fatal(d)
	}
}

func TestFirebaseSocialTokenWorksOnceAndNonceIsHashed(t *testing.T) {
	g, p := firebaseSignIns(t)
	one := proof(p, "apple", "s", "x@example.com")
	uid := in(t, one, true)
	code, body := socialSignIn(t, one)
	wants(t, "a second time", code, body, 401, "SOCIAL_SIGN_IN_INVALID")

	g.Forget()
	wrong := proof(p, "apple", "s", "x@example.com")
	wrong["nonce"] = rawNonce + "another one"
	code, body = socialSignIn(t, wrong)
	wants(t, "another nonce", code, body, 401, "SOCIAL_SIGN_IN_INVALID")
	code, body = socialSignIn(t, proof(p, "apple", "s", "x@example.com", func(m jwt.MapClaims) { m["aud"] = "com.example.other" }))
	wants(t, "another app", code, body, 401, "SOCIAL_SIGN_IN_INVALID")
	code, body = socialSignIn(t, proof(p, "apple", "s", "x@example.com", func(m jwt.MapClaims) { m["exp"] = p.Now.Add(-time.Minute).Unix() }))
	wants(t, "run out", code, body, 401, "SOCIAL_SIGN_IN_INVALID")

	// Also after the account and Google's user have gone: the token is the same one.
	if code, body = call(t, uid, "delete", map[string]any{"social": proof(p, "apple", "s", "x@example.com")}); code != 200 {
		t.Fatal(code, body)
	}
	if err := th.google.Delete(t.Context(), subjectAtGoogle(t, p, "x@example.com")); err != nil {
		t.Fatal(err)
	}
	code, body = socialSignIn(t, one)
	wants(t, "after deleting", code, body, 401, "SOCIAL_SIGN_IN_INVALID")
}

func TestFirebaseSocialNeverJoinsByAddressAlone(t *testing.T) {
	g, p := firebaseSignIns(t)
	one := proof(p, "google", "s", "PERSON@example.com")
	code, body := socialSignIn(t, one)
	wants(t, "an address with a password", code, body, 409, "SOCIAL_ACCOUNT_EXISTS")
	if m := body["params"].(map[string]any)["methods"].([]any); len(m) != 1 || m[0] != "password" {
		t.Fatal(m)
	}
	if got := g.Users(t); !slices.Equal(got, []string{"person@example.com"}) {
		t.Fatal("the refused one is left at Google:", got)
	}
	one["password"] = "wrong"
	code, body = socialSignIn(t, one)
	wants(t, "the wrong password", code, body, 401, "INVALID_CREDENTIALS")
	one["password"] = "old password"
	if got := in(t, one, false); got != 7 {
		t.Fatal(got)
	}
	if got := in(t, proof(p, "google", "s", "person@example.com"), false); got != 7 {
		t.Fatal(got)
	}
	gets(t, "person@example.com", "old password", 200)
}

func TestFirebaseSocialHoldsToTheRulesOfRegister(t *testing.T) {
	g, p := firebaseSignIns(t)
	one := proof(p, "google", "s", "g@example.com")
	try := func(status int, id string) {
		t.Helper()
		code, body := socialSignIn(t, one)
		wants(t, id, code, body, status, id)
		if got := g.Users(t); !slices.Equal(got, []string{"person@example.com"}) {
			t.Fatal(id, "left a user:", got)
		}
	}
	config.C.Registration = config.RegistrationClosed
	try(403, "REGISTRATION_CLOSED")
	config.C.Registration, config.C.TermsURL, config.C.PrivacyURL = config.RegistrationOpen, "https://example.com/t", "https://example.com/p"
	try(422, "CONSENT_REQUIRED")
	one["consent"] = true
	in(t, one, true)

	config.C.FirebaseProviders = []string{"google"}
	g.Forget()
	code, body := socialSignIn(t, proof(p, "apple", "s", "a@example.com"))
	wants(t, "a provider that is off", code, body, 404, "SOCIAL_NOT_OFFERED")
	if len(g.Calls()) != 0 {
		t.Fatal(g.Calls())
	}
}

func TestFirebaseSocialFirstPasswordAndItsRemoval(t *testing.T) {
	g, p := firebaseSignIns(t)
	uid := in(t, proof(p, "apple", "s", "x@example.com"), true)
	code, body := call(t, uid, "password", map[string]any{"new_password": "first password", "social": proof(p, "apple", "stranger", "o@example.com")})
	wants(t, "a stranger's", code, body, 403, "SOCIAL_OTHER_ACCOUNT")
	if got := g.Users(t); !slices.Equal(got, []string{"person@example.com", "x@example.com"}) {
		t.Fatal("the stranger is left at Google:", got)
	}
	if code, body = call(t, uid, "password", map[string]any{"new_password": "first password", "social": proof(p, "apple", "s", "x@example.com")}); code != 200 {
		t.Fatal(code, body)
	}
	gets(t, "x@example.com", "first password", 200)
	if got := in(t, proof(p, "apple", "s", "x@example.com"), false); got != uid {
		t.Fatal("the provider is gone")
	}
}

// subjectAtGoogle is the id of the user that Apple's sign-in made for an address.
func subjectAtGoogle(t *testing.T, p *socialtest.Providers, email string) string {
	t.Helper()
	id, _, err := th.google.SignInIDP(t.Context(), "apple", p.Token("apple", "s", email, rawNonce, nil), rawNonce)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func TestFirebaseDeletedIsGoneOnBothSides(t *testing.T) {
	g := setupFirebase(t)
	leave := func(password string, uid int64) {
		t.Helper()
		code, body := call(t, uid, "delete", map[string]any{"current_password": password})
		if code != 200 || body["data"].(map[string]any)["deleted"] != true {
			t.Fatal(code, body)
		}
		if _, err := th.accounts.ByID(t.Context(), uid); err != accounts.ErrNone {
			t.Fatal(err)
		}
	}
	code, body := register(t, account("new@example.com", "password-1"))
	if code != 201 {
		t.Fatal(code, body)
	}
	_, _, uid := session(t, body)
	code, body = call(t, uid, "delete", map[string]any{"current_password": "wrong"})
	wants(t, "a wrong password", code, body, 401, "WRONG_CURRENT_PASSWORD")

	g.Fail("accounts:delete", "INTERNAL_ERROR")
	leave("password-1", uid)
	gets(t, "new@example.com", "password-1", 401)
	if err := th.accounts.FinishDeletes(t.Context()); err == nil || len(g.Users(t)) != 2 {
		t.Fatal(err, g.Users(t))
	}
	g.Fail("accounts:delete", "")
	if err := th.accounts.FinishDeletes(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := g.Users(t); !slices.Equal(got, []string{"person@example.com"}) {
		t.Fatal(got)
	}
	leave("old password", 7)
	if got := g.Users(t); len(got) != 0 {
		t.Fatal(got)
	}
}

// Signing up again before Google's user is removed removes it first, and the deletion that is finished later
// leaves the new one. While Google cannot remove it, the sign-up waits: it is not taken over.
func TestFirebaseSignUpAgainBeforeTheDeletionIsFinished(t *testing.T) {
	g := setupFirebase(t)
	g.Fail("accounts:delete", "INTERNAL_ERROR")
	if code, body := call(t, 7, "delete", map[string]any{"current_password": "old password"}); code != 200 {
		t.Fatal(code, body)
	}
	code, body := register(t, account("person@example.com", "old password"))
	wants(t, "while it cannot be removed", code, body, 503, "SIGN_IN_UNAVAILABLE")
	g.Fail("accounts:delete", "")
	if code, body = register(t, account("person@example.com", "old password")); code != 201 {
		t.Fatal(code, body)
	}
	if err := th.accounts.FinishDeletes(t.Context()); err != nil {
		t.Fatal(err)
	}
	gets(t, "person@example.com", "old password", 200)
}

// An identity that a new password takes away leaves no user at Google.
func TestFirebaseUnlinkedIsRemovedAtGoogle(t *testing.T) {
	g, p := firebaseSignIns(t)
	join := proof(p, "google", "s", "person@example.com")
	join["password"] = "old password"
	in(t, join, false)
	if code, body := call(t, 7, "email", map[string]any{"email": "moved@example.com", "current_password": "old password"}); code != 200 {
		t.Fatal(code, body)
	}
	code, body := call(t, 7, "password", map[string]any{"current_password": "old password", "new_password": "password-2"})
	if code != 200 {
		t.Fatal(code, body)
	}
	if got := g.Users(t); !slices.Equal(got, []string{"moved@example.com"}) {
		t.Fatal(got)
	}
	gets(t, "moved@example.com", "password-2", 200)
}
