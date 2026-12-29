package controllers

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/firebaseauth/firebasetest"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

// reaches tells what the middleware in front of every account route answers to an access token.
func reaches(t *testing.T, access string) int {
	t.Helper()
	r := gin.New()
	r.GET("/x", middleware.Auth(th.TokenVersions()), func(c *gin.Context) { c.Status(http.StatusOK) })
	req := httptest.NewRequest("GET", "/x", nil)
	req.Header.Set("Authorization", "Bearer "+access)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w.Code
}

// signedInDuring signs in with the old password while change is on its way to Google, and wants what that
// gave to be worth nothing afterwards.
func signedInDuring(t *testing.T, g *firebasetest.Google, method string, change func()) {
	t.Helper()
	var access, refresh string
	g.Before(method, func(*http.Request) {
		code, body := loginAnswer(t, "person@example.com", "old password")
		if code != 200 {
			t.Fatal("the old password works until Google has the new one:", code, body)
		}
		access, refresh, _ = session(t, body)
	})
	change()
	if access == "" {
		t.Fatal("Google was not asked", method)
	}
	if got := reaches(t, access); got != 401 || refreshWith(t, refresh) != 401 {
		t.Fatal("the old password's session outlives the new one:", got)
	}
}

func TestFirebaseNoSessionOfTheOldPasswordOutlivesAChange(t *testing.T) {
	g := setupFirebase(t)
	signedInDuring(t, g, "accounts:update", func() {
		code, body := call(t, 7, "password", map[string]any{"current_password": "old password", "new_password": "password-2"})
		if code != 200 {
			t.Fatal(code, body)
		}
		// The device that made the change stays signed in.
		if d := body["data"].(map[string]any); reaches(t, d["token"].(string)) != 200 || refreshWith(t, d["refresh_token"].(string)) != 200 {
			t.Fatal("signed out")
		}
	})
}

// The order in a reset: ours first, then Google's, then ours again. Swapping the first two fails here.
func TestFirebaseNoSessionOfTheOldPasswordOutlivesAReset(t *testing.T) {
	g := setupFirebase(t)
	askLink(t, "person@example.com", "", time.Now())
	link := g.Code(t, "person@example.com")
	was := tokenVersion(t, 7)
	late := ""
	// The first call checks the code, the second uses it.
	g.Before("accounts:resetPassword", func(*http.Request) {
		if tokenVersion(t, 7) != was {
			t.Fatal("sessions ended before the code was checked")
		}
		g.Before("accounts:resetPassword", func(*http.Request) {
			if tokenVersion(t, 7) == was {
				t.Fatal("the password changes at Google before the sessions end here")
			}
			code, body := loginAnswer(t, "person@example.com", "old password")
			if code != 200 {
				t.Fatal(code, body)
			}
			_, late, _ = session(t, body)
		})
	})
	if code, body := byLink(t, link, "password-2"); code != 200 {
		t.Fatal(code, body)
	}
	if late == "" || refreshWith(t, late) != 401 {
		t.Fatal("the old password's session outlives the reset")
	}
}

// A sign-in that is still being checked while the password changes is born ended.
func TestFirebaseSignInOvertakenByAChangeIsDead(t *testing.T) {
	g := setupFirebase(t)
	g.Before("accounts:signInWithPassword", func(*http.Request) {
		if err := th.accounts.EndSessions(t.Context(), 7); err != nil {
			t.Fatal(err)
		}
	})
	code, body := loginAnswer(t, "person@example.com", "old password")
	if code != 200 {
		t.Fatal(code, body)
	}
	access, refresh, _ := session(t, body)
	if reaches(t, access) != 401 || refreshWith(t, refresh) != 401 {
		t.Fatal("the session is of the new version")
	}
}

// A password set at Google past this server ends the sessions at the next refresh.
func TestFirebasePasswordChangedAtGoogleEndsSessions(t *testing.T) {
	g := setupFirebase(t)
	old, err := jwt.NewWithClaims(jwt.SigningMethodHS256, utils.Claims{UserID: 7, Email: "Person@example.com", Type: "refresh", TokenVersion: tokenVersion(t, 7),
		RegisteredClaims: jwt.RegisteredClaims{IssuedAt: jwt.NewNumericDate(time.Now().Add(-time.Hour)), ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour))}}).
		SignedString([]byte(config.C.JWTSecret))
	if err != nil {
		t.Fatal(err)
	}
	aged(t)
	// Google out of reach ends nothing: only an answer may.
	g.Down(true)
	if got := refreshWith(t, old); got != 200 {
		t.Fatal("signed out without an answer:", got)
	}
	g.Down(false)
	id, err := th.passwordUser(t.Context(), 7)
	if err != nil {
		t.Fatal(err)
	}
	if err := th.google.SetPassword(t.Context(), id, "set elsewhere"); err != nil {
		t.Fatal(err)
	}
	was := tokenVersion(t, 7)
	if got := refreshWith(t, old); got != 401 || tokenVersion(t, 7) == was {
		t.Fatal("the session goes on:", got)
	}
	// A session from after that is renewed.
	_, body := loginAnswer(t, "person@example.com", "set elsewhere")
	if _, refresh, _ := session(t, body); refreshWith(t, refresh) != 200 {
		t.Fatal("a new session is refused")
	}
}

func TestFirebaseLostAnswerToANewAddress(t *testing.T) {
	g := setupFirebase(t)
	move := func() (int, map[string]any) {
		return call(t, 7, "email", map[string]any{"email": "moved@example.com", "current_password": "old password"})
	}
	g.Lose("accounts:update")
	code, body := move()
	wants(t, "no answer", code, body, 503, "SIGN_IN_UNAVAILABLE")
	// Google moved. It is moved back at once, before any sign-in could do it.
	if got := g.Users(t); !slices.Equal(got, []string{"person@example.com"}) {
		t.Fatal(got)
	}
	gets(t, "person@example.com", "old password", 200)
}

// Where it could not be moved back either, the next sign-in does that.
func TestFirebaseAddressLeftAtGoogleIsPutBackAtSignIn(t *testing.T) {
	g := setupFirebase(t)
	id, err := th.passwordUser(t.Context(), 7)
	if err == nil {
		err = th.google.SetEmail(t.Context(), id, "moved@example.com")
	}
	if err != nil {
		t.Fatal(err)
	}
	gets(t, "moved@example.com", "old password", 401)
	gets(t, "person@example.com", "wrong", 401)
	gets(t, "person@example.com", "old password", 200)
	if got := g.Users(t); !slices.Equal(got, []string{"person@example.com"}) {
		t.Fatal(got)
	}
}

func TestFirebaseLostAnswerToASignUp(t *testing.T) {
	g := setupFirebase(t)
	g.Lose("accounts")
	code, body := register(t, account("new@example.com", "password-1"))
	wants(t, "no answer", code, body, 503, "SIGN_IN_UNAVAILABLE")
	// Also with another password.
	if code, body = register(t, account("new@example.com", "password-2")); code != 201 {
		t.Fatal(code, body)
	}
	gets(t, "new@example.com", "password-2", 200)
	gets(t, "new@example.com", "password-1", 401)
}

// Whoever made a user that no account holds may still be signed in to it at Google, so a sign-up does not
// take it over: it goes, and the account gets one of its own.
func TestFirebaseSignUpKeepsNoStrangersUser(t *testing.T) {
	setupFirebase(t)
	strangers, err := th.google.Create(t.Context(), "new@example.com", "strangers password")
	if err != nil {
		t.Fatal(err)
	}
	code, body := register(t, account("new@example.com", "password-1"))
	if code != 201 {
		t.Fatal(code, body)
	}
	_, _, uid := session(t, body)
	if _, there, err := th.google.User(t.Context(), strangers); err != nil || there {
		t.Fatal("the stranger's user is still there", err)
	}
	if id, err := th.passwordUser(t.Context(), uid); err != nil || id == "" || id == strangers {
		t.Fatal("the account holds", id, err)
	}
	gets(t, "new@example.com", "password-1", 200)
}

// Cut off between removing what was left and making the new user, a sign-up works when it is sent again.
func TestFirebaseSignUpCutOffAtALeftoverIsRepaired(t *testing.T) {
	g := setupFirebase(t)
	for _, lost := range []string{"accounts:delete", "accounts"} {
		email := strings.TrimPrefix(lost, "accounts:") + "@example.com"
		if _, err := th.google.Create(t.Context(), email, "strangers password"); err != nil {
			t.Fatal(err)
		}
		if lost == "accounts" {
			// The first call of this method is the one that finds the address taken.
			g.Before("accounts:delete", func(*http.Request) { g.Lose("accounts") })
		} else {
			g.Lose(lost)
		}
		code, body := register(t, account(email, "password-1"))
		wants(t, lost+" got no answer", code, body, 503, "SIGN_IN_UNAVAILABLE")
		if code, body = register(t, account(email, "password-2")); code != 201 {
			t.Fatal(lost, code, body)
		}
		gets(t, email, "password-2", 200)
	}
}

// Two sign-ups for one address at once: the second must not take or remove what the first is making.
func TestFirebaseSimultaneousSignUps(t *testing.T) {
	g := setupFirebase(t)
	second := 0
	g.Before("accounts", func(*http.Request) {
		// The second arrives once the first has made its user and has no account yet.
		if _, err := th.google.Create(t.Context(), "new@example.com", "password-1"); err != nil {
			t.Fatal(err)
		}
		second, _ = register(t, account("new@example.com", "password-2"))
	})
	register(t, account("new@example.com", "password-1"))
	if second != 503 {
		t.Fatal("the second went on:", second)
	}
}

// One refused sign-in with a provider must not remove the user that another one stores at the same moment.
func TestFirebaseSimultaneousProviderSignIns(t *testing.T) {
	g, p := firebaseSignIns(t)
	config.C.TermsURL, config.C.PrivacyURL = "https://example.com/t", "https://example.com/p"
	agreed := proof(p, "google", "s", "g@example.com")
	agreed["consent"] = true
	second := 0
	g.Before("accounts:delete", func(*http.Request) { second, _ = socialSignIn(t, agreed) })
	code, body := socialSignIn(t, proof(p, "google", "s", "g@example.com"))
	wants(t, "no consent", code, body, 422, "CONSENT_REQUIRED")
	if second != 503 {
		t.Fatal(second)
	}
}

func TestFirebaseUsersAccountHoldsAsPasswordStays(t *testing.T) {
	g, p := firebaseSignIns(t)
	id, _, err := th.google.SignInIDP(t.Context(), "google", p.Token("google", "s", "x@example.com", rawNonce, nil), rawNonce)
	if err == nil {
		err = th.accounts.Join(t.Context(), 7, storedHash(t, 7), th.passwordWith(id, "Person@example.com"))
	}
	if err != nil {
		t.Fatal(err)
	}
	before := len(g.Users(t))
	config.C.Registration = config.RegistrationClosed
	socialSignIn(t, proof(p, "google", "s", "x@example.com"))
	if len(g.Users(t)) != before {
		t.Fatal("an account's password user was removed")
	}
}

// The account says it has a password and Google has no such user: the mail to set one still works.
func TestFirebaseResetMakesAMissingUserAgain(t *testing.T) {
	g := setupFirebase(t)
	id, err := th.passwordUser(t.Context(), 7)
	if err == nil {
		err = th.google.Delete(t.Context(), id)
	}
	if err != nil {
		t.Fatal(err)
	}
	askLink(t, "person@example.com", "", time.Now())
	if code, body := byLink(t, g.Code(t, "person@example.com"), "password-2"); code != 200 {
		t.Fatal(code, body)
	}
	gets(t, "person@example.com", "password-2", 200)
}

// deadlined is a mail server that keeps how long it was given.
type deadlined struct{ left time.Duration }

func (d *deadlined) Send(ctx context.Context, _, _, _ string) error {
	if until, ok := ctx.Deadline(); ok {
		d.left = time.Until(until)
	}
	return nil
}

// The mail is sent within the time every request for one takes, for a host that stops working after it: one
// deadline holds Google and the mail server together.
func TestFirebaseMailIsSentBeforeTheAnswer(t *testing.T) {
	g, _ := setupOwnMail(t, 200)
	var google time.Time
	g.Before("accounts:sendOobCode", func(r *http.Request) {
		google, _ = r.Context().Deadline()
		time.Sleep(200 * time.Millisecond)
	})
	smtp := &deadlined{}
	th.reset.mailer = smtp
	askLink(t, "person@example.com", "", time.Now())
	if google.IsZero() || time.Until(google) >= linkTime {
		t.Fatal("Google:", google)
	}
	if smtp.left <= 0 || smtp.left >= linkTime-200*time.Millisecond {
		t.Fatal("the mail server is given this after Google took its share:", smtp.left)
	}
}

func TestFirebaseSocialTokensGoogleRefuses(t *testing.T) {
	g, p := firebaseSignIns(t)
	g.Fail("accounts:signInWithIdp", "INVALID_IDP_RESPONSE") // another app's, or signed by nobody
	code, body := socialSignIn(t, proof(p, "google", "s", "g@example.com"))
	wants(t, "Google's refusal", code, body, 401, "SOCIAL_SIGN_IN_INVALID")
	if userCount(t) != 1 {
		t.Fatal("an account was made")
	}
}

func TestFirebaseUnverifiedAddressJoinsNothing(t *testing.T) {
	_, p := firebaseSignIns(t)
	code, body := socialSignIn(t, proof(p, "google", "s", "person@example.com", func(m jwt.MapClaims) { m["email_verified"] = false }))
	if code == 200 || code == 201 {
		t.Fatal(code, body)
	}
	if _, err := th.accounts.ByIdentity(t.Context(), "google", "s"); err != accounts.ErrNone || userCount(t) != 1 {
		t.Fatal("joined or made:", err)
	}
}

func TestFirebaseRefusedLinkTakesItsTime(t *testing.T) {
	setupFirebase(t)
	start := time.Now()
	code, body := byLink(t, "made-up", "password-2")
	wants(t, "a made-up code", code, body, 400, "RESET_CODE_INVALID")
	if time.Since(start) < resetFloor {
		t.Fatal(time.Since(start))
	}
}

// What the page asks before anybody types: whose link it is, partly hidden, or that it does not work.
func TestFirebaseLinkCheck(t *testing.T) {
	g := setupFirebase(t)
	check := func(code string) (int, map[string]any) {
		t.Helper()
		c, w := newContext(0, "POST", "/x", map[string]string{"code": code})
		th.CheckLink(c)
		return w.Code, decodeResponse(t, w)
	}
	askLink(t, "person@example.com", "", time.Now())
	link := g.Code(t, "person@example.com")
	code, body := check(link)
	if code != 200 || body["data"].(map[string]any)["email"] != "P…@example.com" {
		t.Fatal(code, body)
	}
	code, body = check("made-up")
	wants(t, "a made-up code", code, body, 400, "RESET_CODE_INVALID")
	if code, got := byLink(t, link, "password-2"); code != 200 {
		t.Fatal("asking used the code up:", code, got)
	}
	code, body = check(link)
	wants(t, "a used one", code, body, 400, "RESET_CODE_INVALID")
	if strings.Contains(maskedAddress("a@b.c"), "a@b.c") || maskedAddress("") != "" || maskedAddress("éa@b.c") != "é…@b.c" {
		t.Fatal(maskedAddress("éa@b.c"))
	}
}

func TestFirebasePagePictureIsTheApps(t *testing.T) {
	app, err := os.ReadFile("../../apps/app/assets/brand/mascot-key.webp")
	if err != nil || !bytes.Equal(app, mascotKey) {
		t.Fatal("controllers/mascot-key.webp is not the app's picture", err)
	}
}

// aged puts the account's password back an hour, as one that was stored a while ago.
func aged(t *testing.T) {
	t.Helper()
	if _, err := db.DB.Exec(`UPDATE social_identities SET added_at = added_at - 3600`); err != nil {
		t.Fatal(err)
	}
}

// begunAnHourAgo is the refresh token of a device that signed in an hour ago.
func begunAnHourAgo(t *testing.T) string {
	t.Helper()
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, utils.Claims{UserID: 7, Email: "Person@example.com", Type: "refresh", TokenVersion: tokenVersion(t, 7),
		RegisteredClaims: jwt.RegisteredClaims{IssuedAt: jwt.NewNumericDate(time.Now().Add(-time.Hour)), ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour))}}).
		SignedString([]byte(config.C.JWTSecret))
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func held(t *testing.T, address string) {
	t.Helper()
	release, err := th.claimAddress(t.Context(), address)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(release)
}

// While another request is at work on the address, a change of password does nothing at all.
func TestFirebaseBusyPasswordChangeEndsNothing(t *testing.T) {
	g := setupFirebase(t)
	old, was := begunAnHourAgo(t), tokenVersion(t, 7)
	held(t, "person@example.com")
	code, body := call(t, 7, "password", map[string]any{"current_password": "old password", "new_password": "password-2"})
	wants(t, "busy", code, body, 503, "SIGN_IN_UNAVAILABLE")
	if tokenVersion(t, 7) != was || refreshWith(t, old) != 200 || slices.Contains(g.Calls(), "accounts:update") {
		t.Fatal("something changed", g.Calls())
	}
}

// A change of address takes the claim on the new one and on the old one.
func TestFirebaseBusyAddressIsNotMoved(t *testing.T) {
	for _, address := range []string{"moved@example.com", "person@example.com"} {
		g := setupFirebase(t)
		held(t, address)
		code, body := call(t, 7, "email", map[string]any{"email": "moved@example.com", "current_password": "old password"})
		wants(t, address, code, body, 503, "SIGN_IN_UNAVAILABLE")
		if storedEmail(t, 7) != "Person@example.com" || slices.Contains(g.Calls(), "accounts:update") {
			t.Fatal(address, g.Calls())
		}
	}
}

// A user is not removed while a sign-up with its address may be taking it over.
func TestFirebaseForgettingWaitsForTheAddress(t *testing.T) {
	g := setupFirebase(t)
	g.Fail("accounts:delete", "INTERNAL_ERROR")
	if code, body := call(t, 7, "delete", map[string]any{"current_password": "old password"}); code != 200 {
		t.Fatal(code, body)
	}
	g.Fail("accounts:delete", "")
	held(t, "person@example.com")
	if err := th.accounts.FinishDeletes(t.Context()); err == nil || len(g.Users(t)) != 1 {
		t.Fatal(err, g.Users(t))
	}
}

// Anybody may ask for a mail. Where that makes the missing user again, nobody is signed out for it.
func TestFirebaseStrangersMailSignsNobodyOut(t *testing.T) {
	g := setupFirebase(t)
	aged(t)
	old := begunAnHourAgo(t)
	id, err := th.passwordUser(t.Context(), 7)
	if err == nil {
		err = th.google.Delete(t.Context(), id)
	}
	if err != nil {
		t.Fatal(err)
	}
	askLink(t, "person@example.com", "", time.Now())
	if len(g.Users(t)) != 1 || refreshWith(t, old) != 200 {
		t.Fatal("the owner was signed out", g.Users(t))
	}
}

// A password set at Google ends the sessions once: the next old device does not end the new one too.
func TestFirebaseSignInAfterAPasswordSetElsewhereStays(t *testing.T) {
	g := setupFirebase(t)
	aged(t)
	old := begunAnHourAgo(t)
	id, err := th.passwordUser(t.Context(), 7)
	if err == nil {
		err = th.google.SetPassword(t.Context(), id, "set elsewhere")
	}
	if err != nil {
		t.Fatal(err)
	}
	code, body := loginAnswer(t, "person@example.com", "set elsewhere")
	if code != 200 {
		t.Fatal(g.Calls(), body)
	}
	access, refresh, _ := session(t, body)
	if refreshWith(t, old) != 401 {
		t.Fatal("the old device goes on")
	}
	if reaches(t, access) != 200 || refreshWith(t, refresh) != 200 {
		t.Fatal("the new session ended with it")
	}
}

// Past the floor, a wrong password would tell by its time that the address has an account: its check asks
// Google more than one for an address without.
func TestFirebaseSignInTakesAsLongForAnyAddress(t *testing.T) {
	g := setupFirebase(t)
	took := func(email string) time.Duration {
		slow := func(*http.Request) { time.Sleep(700 * time.Millisecond) }
		g.Before("accounts:signInWithPassword", slow)
		g.Before("accounts:lookup", slow)
		start := time.Now()
		gets(t, email, "wrong", 401)
		return time.Since(start)
	}
	known, unknown := took("person@example.com"), took("nobody@example.com")
	if d := known - unknown; d > 300*time.Millisecond || d < -300*time.Millisecond {
		t.Fatal(known, unknown)
	}
}
