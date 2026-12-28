package firebaseauth_test

import (
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/firebaseauth"
	"github.com/Cawlumm/lyftr-backend/firebaseauth/firebasetest"
	"github.com/Cawlumm/lyftr-backend/social/socialtest"
	"github.com/golang-jwt/jwt/v5"
)

func is(t *testing.T, what string, err, want error) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Fatalf("%s = %v, want %v", what, err, want)
	}
}

// The same against the stand-in and, with FIREBASE_AUTH_EMULATOR_HOST, against Google's emulator.
func TestEachCallAndItsRefusals(t *testing.T) {
	g := firebasetest.New(t)
	f := firebaseauth.New(g.Config, g)
	ctx := t.Context()

	id, err := f.Create(ctx, "a@example.com", "password-1")
	is(t, "create", err, nil)
	_, err = f.Create(ctx, "A@example.com", "password-2")
	is(t, "create again", err, firebaseauth.ErrEmailExists)

	got, err := f.SignIn(ctx, "a@example.com", "password-1")
	is(t, "sign in", err, nil)
	if got != id {
		t.Fatal("another user")
	}
	_, err = f.SignIn(ctx, "a@example.com", "wrong-password")
	is(t, "a wrong password", err, firebaseauth.ErrCredentials)
	_, err = f.SignIn(ctx, "nobody@example.com", "password-1")
	is(t, "an unknown address", err, firebaseauth.ErrCredentials)

	ids, err := f.PasswordUsers(ctx, "a@example.com")
	is(t, "lookup", err, nil)
	if !slices.Equal(ids, []string{id}) {
		t.Fatal(ids)
	}

	u, there, err := f.User(ctx, id)
	is(t, "one user", err, nil)
	if !there || !u.Password || u.Email != "a@example.com" || u.PasswordChanged.IsZero() {
		t.Fatal(there, u)
	}
	if _, there, err = f.User(ctx, "no-such-user"); there || err != nil {
		t.Fatal(there, err)
	}

	is(t, "a new password", f.SetPassword(ctx, id, "password-2"), nil)
	is(t, "a new address", f.SetEmail(ctx, id, "b@example.com"), nil)
	got, err = f.SignIn(ctx, "b@example.com", "password-2")
	is(t, "sign in after both", err, nil)
	is(t, "nobody", f.SetPassword(ctx, "no-such-user", "password-3"), firebaseauth.ErrNoUser)

	is(t, "mail", f.SendReset(ctx, "b@example.com", "es", "192.0.2.1"), nil)
	is(t, "mail to nobody", f.SendReset(ctx, "nobody@example.com", "", "192.0.2.1"), nil)
	code := g.Code(t, "b@example.com")
	if code == "" || g.Code(t, "nobody@example.com") != "" {
		t.Fatal("the codes are wrong")
	}
	email, err := f.CheckCode(ctx, code)
	is(t, "check", err, nil)
	if email != "b@example.com" {
		t.Fatal(email)
	}
	is(t, "use", f.UseCode(ctx, code, "password-4"), nil)
	is(t, "use again", f.UseCode(ctx, code, "password-5"), firebaseauth.ErrCode)
	_, err = f.CheckCode(ctx, "no-such-code")
	is(t, "a made-up code", err, firebaseauth.ErrCode)
	_, err = f.SignIn(ctx, "b@example.com", "password-4")
	is(t, "the new password", err, nil)

	idp, created, err := f.SignInIDP(ctx, "google", g.Providers.Token("google", "subject-1", "g@example.com", "nonce", nil), "nonce")
	is(t, "google", err, nil)
	again, second, err := f.SignInIDP(ctx, "google", g.Providers.Token("google", "subject-1", "g@example.com", "nonce-2", nil), "nonce-2")
	is(t, "google again", err, nil)
	if !created || second || again != idp || idp == id {
		t.Fatal(created, second, idp, again)
	}
	_, _, err = f.SignInIDP(ctx, "google", "not a token", "nonce")
	is(t, "no token", err, firebaseauth.ErrToken)

	is(t, "delete", f.Delete(ctx, id), nil)
	is(t, "delete again", f.Delete(ctx, id), nil)
	if all := g.Users(t); !slices.Equal(all, []string{"g@example.com"}) {
		t.Fatal(all)
	}
}

// Google takes a token of Apple's once: the app has to ask Apple again after any use of it. The stand-in
// has to refuse as Google does, or a test passes for a flow that fails for people.
func TestAnAppleTokenSignsInOnce(t *testing.T) {
	g := firebasetest.New(t)
	if g.Emulated {
		t.Skip("the emulator takes any token, as often as asked")
	}
	f := firebaseauth.New(g.Config, g)
	token := g.Providers.Token("apple", "subject-1", "a@example.com", "nonce", nil)
	if _, _, err := f.SignInIDP(t.Context(), "apple", token, "nonce"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := f.SignInIDP(t.Context(), "apple", token, "nonce"); !errors.Is(err, firebaseauth.ErrToken) {
		t.Fatalf("a second sign-in with the same token: %v, want ErrToken", err)
	}
	if _, _, err := f.SignInIDP(t.Context(), "apple", g.Providers.Token("apple", "subject-1", "a@example.com", "nonce-2", nil), "nonce-2"); err != nil {
		t.Fatalf("a new token: %v", err)
	}
}

// As Google, and unlike its emulator, the stand-in takes no token that the provider did not sign.
func TestABadlySignedTokenIsRefused(t *testing.T) {
	g := firebasetest.New(t)
	if g.Emulated {
		t.Skip("the emulator takes any")
	}
	f := firebaseauth.New(g.Config, g)
	unsigned, err := jwt.NewWithClaims(jwt.SigningMethodNone, jwt.MapClaims{"sub": "s"}).SignedString(jwt.UnsafeAllowNoneSignatureType)
	if err != nil {
		t.Fatal(err)
	}
	shared, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": "s"}).SignedString([]byte("any"))
	if err != nil {
		t.Fatal(err)
	}
	other := socialtest.New(t).Token("google", "s", "g@example.com", "nonce", nil)
	for name, bad := range map[string]string{"another key": other, "no signature": unsigned, "a shared secret": shared} {
		_, _, err := f.SignInIDP(t.Context(), "google", bad, "nonce")
		is(t, name, err, firebaseauth.ErrToken)
	}
	if all := g.Users(t); len(all) != 0 {
		t.Fatal(all)
	}
}

// What the stand-in only can show: the answers the emulator never gives.
func TestWhenGoogleFails(t *testing.T) {
	g := firebasetest.New(t)
	f := firebaseauth.New(g.Config, g)
	for code, want := range map[string]error{
		"TOO_MANY_ATTEMPTS_TRY_LATER : Too many failed login attempts.": firebaseauth.ErrBlocked,
		"USER_DISABLED":                         firebaseauth.ErrCredentials,
		"WEAK_PASSWORD : Password should be...": firebaseauth.ErrWeak,
		"OPERATION_NOT_ALLOWED":                 firebaseauth.ErrUnreachable,
		"EXPIRED_OOB_CODE":                      firebaseauth.ErrCode,
	} {
		g.Fail("accounts:signInWithPassword", code)
		_, err := f.SignIn(t.Context(), "a@example.com", "password-1")
		is(t, code, err, want)
	}
	g.Down(true)
	_, err := f.SignIn(t.Context(), "a@example.com", "password-1")
	is(t, "no network", err, firebaseauth.ErrUnreachable)
}

type via func(*http.Request) (*http.Response, error)

func (v via) RoundTrip(r *http.Request) (*http.Response, error) { return v(r) }

// No API key is needed. One that is set goes with what Google's own apps call, and with nothing else.
func TestEachCallAndItsKey(t *testing.T) {
	for _, key := range []string{"", "a-key"} {
		g := firebasetest.New(t)
		if g.Emulated {
			t.Skip("the emulator takes any")
		}
		g.Config.APIKey = key
		sent := map[string]http.Header{}
		f := firebaseauth.New(g.Config, via(func(r *http.Request) (*http.Response, error) {
			sent[r.URL.Path] = r.Header.Clone()
			return g.RoundTrip(r)
		}))
		_, err := f.Create(t.Context(), "a@example.com", "password-1")
		is(t, "create", err, nil)
		_, err = f.SignIn(t.Context(), "a@example.com", "password-1")
		is(t, "sign in", err, nil)
		is(t, "mail", f.SendReset(t.Context(), "a@example.com", "es", "192.0.2.1"), nil)
		for path, h := range sent {
			if strings.HasPrefix(path, "/computeMetadata") {
				continue
			}
			app := strings.HasSuffix(path, "accounts:signInWithPassword") || strings.HasSuffix(path, "accounts:sendOobCode")
			withKey := key != "" && app
			if (h.Get("X-Goog-Api-Key") == key && key != "") != withKey || (h.Get("Authorization") != "") == withKey {
				t.Fatal(key, path, h.Get("Authorization") != "", h.Get("X-Goog-Api-Key") != "")
			}
		}
	}
}

// No error may repeat the key, the token, the address or the password.
func TestErrorsHoldNothingSecret(t *testing.T) {
	c := firebaseauth.Config{Project: "demo-lyftr", APIKey: "secret-key"}
	for name, answer := range map[string]via{
		"no answer": func(r *http.Request) (*http.Response, error) { return nil, errors.New("dial failed") },
		"a sentence": func(r *http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: 400, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(`{"error":{"message":"secret@example.com is secret-password"}}`))}, nil
		},
	} {
		_, err := firebaseauth.New(c, answer).SignIn(t.Context(), "secret@example.com", "secret-password")
		if err == nil || strings.Contains(err.Error(), "secret") {
			t.Fatal(name, err)
		}
	}
}

// The code alone comes back, of an answer whose link holds Google's address and key too.
func TestResetCode(t *testing.T) {
	g := firebasetest.New(t)
	f := firebaseauth.New(g.Config, g)
	_, err := f.Create(t.Context(), "a@example.com", "password-1")
	is(t, "create", err, nil)

	code, err := f.ResetCode(t.Context(), "a@example.com", "192.0.2.1")
	is(t, "a code", err, nil)
	if code == "" || code != g.Code(t, "a@example.com") || strings.ContainsAny(code, "?&=/") {
		t.Fatal(code)
	}
	code, err = f.ResetCode(t.Context(), "nobody@example.com", "192.0.2.1")
	if code != "" || err == nil {
		t.Fatal(code, err)
	}
}
