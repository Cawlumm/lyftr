package controllers

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/social"
	"github.com/Cawlumm/lyftr-backend/social/socialtest"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/golang-jwt/jwt/v5"
)

// signIns is a server that takes both providers. Account 7 is Person@example.com with a password, and mail
// goes to the box.
func signIns(t *testing.T) (*socialtest.Providers, *postbox) {
	t.Helper()
	box := setupReset(t)
	p := socialtest.New(t)
	config.C.Social = p.Config
	th.social = social.New(p.Config, p)
	th.now = func() time.Time { return p.Now }
	return p, box
}

const rawNonce = "0123456789abcdef0123456789abcdef"

var nonces int

// proof is a new sign-in with a provider.
func proof(p *socialtest.Providers, provider, subject, email string, change ...func(jwt.MapClaims)) map[string]any {
	nonces++
	nonce := rawNonce + strings.Repeat("x", nonces%100)
	return map[string]any{"provider": provider, "nonce": nonce, "id_token": p.Token(provider, subject, email, nonce, func(m jwt.MapClaims) {
		for _, fn := range change {
			fn(m)
		}
	})}
}

func socialSignIn(t *testing.T, body map[string]any) (int, map[string]any) {
	t.Helper()
	c, w := newContext(0, "POST", "/x", body)
	c.Request.RemoteAddr = home + ":1"
	th.SocialSignIn(c)
	return w.Code, decodeResponse(t, w)
}

func call(t *testing.T, uid int64, h string, body map[string]any) (int, map[string]any) {
	t.Helper()
	c, w := newContext(uid, "POST", "/x", body)
	switch h {
	case "password":
		th.ChangePassword(c)
	case "email":
		th.ChangeEmail(c)
	case "delete":
		th.DeleteAccount(c)
	case "sign-in":
		th.SignInMethods(c)
	}
	return w.Code, decodeResponse(t, w)
}

func wants(t *testing.T, what string, code int, body map[string]any, status int, id string) {
	t.Helper()
	if got, _ := body["code"].(string); code != status || got != id {
		t.Fatalf("%s = %d %v, want %d %s", what, code, body, status, id)
	}
}

// in signs in and gives the account's id.
func in(t *testing.T, body map[string]any, created bool) int64 {
	t.Helper()
	code, got := socialSignIn(t, body)
	d, _ := got["data"].(map[string]any)
	if code != 200 || d["created"] != created || d["token"] == "" || d["refresh_token"] == "" {
		t.Fatalf("sign in = %d %v, want created %v", code, got, created)
	}
	user := d["user"].(map[string]any)
	if refreshWith(t, d["refresh_token"].(string)) != 200 {
		t.Fatal("the session cannot be renewed")
	}
	return int64(user["id"].(float64))
}

func TestSocialSignInMakesOneAccount(t *testing.T) {
	p, _ := signIns(t)
	a := in(t, proof(p, "apple", "s1", "x1@privaterelay.appleid.com"), true)
	if b := in(t, proof(p, "apple", "s1", "x1@privaterelay.appleid.com"), false); b != a {
		t.Fatal("another account")
	}
	// Who the person is decides, whatever address comes with it.
	if b := in(t, proof(p, "apple", "s1", "person@example.com"), false); b != a {
		t.Fatal("another account")
	}
	if b := in(t, proof(p, "apple", "s1", "", func(m jwt.MapClaims) { delete(m, "email") }), false); b != a {
		t.Fatal("another account")
	}
	if b := in(t, proof(p, "google", "s1", "g@example.com"), true); b == a {
		t.Fatal("two providers, one subject: one account")
	}
	// Such an account has no password that works.
	for _, guess := range []string{"none:", "x", accounts.NoPassword(), storedHash(t, a)} {
		if code, _ := loginRequest(t, "x1@privaterelay.appleid.com", guess); code != 401 {
			t.Fatalf("%q got in: %d", guess, code)
		}
	}
}

func TestSocialSignInWorksOnce(t *testing.T) {
	p, _ := signIns(t)
	one := proof(p, "google", "s", "g@example.com")
	uid := in(t, one, true)
	code, body := socialSignIn(t, one)
	wants(t, "a second time", code, body, 401, "SOCIAL_SIGN_IN_INVALID")
	code, body = call(t, uid, "delete", map[string]any{"social": one})
	wants(t, "for something else", code, body, 401, "SOCIAL_SIGN_IN_INVALID")
}

func TestSocialSignInNeverJoinsByAddressAlone(t *testing.T) {
	p, box := signIns(t)
	one := proof(p, "google", "s", "PERSON@example.com")
	code, body := socialSignIn(t, one)
	wants(t, "an address with a password", code, body, 409, "SOCIAL_ACCOUNT_EXISTS")
	if m := body["params"].(map[string]any)["methods"].([]any); len(m) != 1 || m[0] != "password" {
		t.Fatal(m)
	}
	with := func(password string) map[string]any {
		b := map[string]any{"password": password}
		for k, v := range one {
			b[k] = v
		}
		return b
	}
	code, body = socialSignIn(t, with("wrong"))
	wants(t, "the wrong password", code, body, 401, "INVALID_CREDENTIALS")
	if _, err := th.accounts.ByIdentity(t.Context(), "google", "s"); err != accounts.ErrNone {
		t.Fatal("joined all the same:", err)
	}
	// By mail, with the same sign-in still good.
	if code, _ := ask(t, "person@example.com", p.Now); code != 200 {
		t.Fatal(code)
	}
	th.now = func() time.Time { return p.Now }
	if code, _ := reset("person@example.com", box.code(), "new password"); code != 200 {
		t.Fatal(code)
	}
	if uid := in(t, with("new password"), false); uid != 7 {
		t.Fatalf("account %d", uid)
	}
	if uid := in(t, proof(p, "google", "s", "person@example.com"), false); uid != 7 {
		t.Fatalf("account %d", uid)
	}
	if code, _ := loginRequest(t, "person@example.com", "new password"); code != 200 {
		t.Fatal("the password no longer works:", code)
	}

	// An account without a password says which provider it has.
	in(t, proof(p, "apple", "other", "o@example.com"), true)
	code, body = socialSignIn(t, proof(p, "google", "o", "o@example.com"))
	wants(t, "an address with a provider", code, body, 409, "SOCIAL_ACCOUNT_EXISTS")
	if m := body["params"].(map[string]any)["methods"].([]any); len(m) != 1 || m[0] != "apple" {
		t.Fatal(m)
	}
}

// Passwords can be guessed here as at sign-in, so the same tries are counted.
func TestJoiningIsLimitedAsSigningIn(t *testing.T) {
	p, _ := signIns(t)
	for n := range 6 {
		b := proof(p, "google", "s", "person@example.com")
		b["password"] = "wrong"
		code, _ := socialSignIn(t, b)
		if want := map[bool]int{true: 401, false: 429}[n < 5]; code != want {
			t.Fatalf("try %d = %d", n, code)
		}
	}
	if code, _ := loginRequestFrom(home, "person@example.com", "old password"); code != 429 {
		t.Fatal("signing in counts apart:", code)
	}
}

func TestSocialSignInHoldsToTheRulesOfRegister(t *testing.T) {
	p, _ := signIns(t)
	one := proof(p, "google", "s", "g@example.com")
	try := func(status int, id string) {
		t.Helper()
		code, body := socialSignIn(t, one)
		wants(t, id, code, body, status, id)
	}
	config.C.Registration = config.RegistrationClosed
	try(403, "REGISTRATION_CLOSED")
	config.C.Registration = config.RegistrationFirstUser
	try(403, "REGISTRATION_CLOSED")
	config.C.Registration, config.C.InviteCode = config.RegistrationOpen, "an-invite-code-1234"
	try(403, "INVITE_CODE_INVALID")
	one["invite_code"] = "an-invite-code-1234"
	config.C.TermsURL, config.C.PrivacyURL = "https://example.com/t", "https://example.com/p"
	try(422, "CONSENT_REQUIRED")
	one["consent"] = true
	in(t, one, true)
	if at := consentAt(t, "g@example.com"); !at.Valid {
		t.Fatal("the consent was not kept")
	}
	// Whoever has an account needs none of them.
	config.C.Registration = config.RegistrationClosed
	in(t, proof(p, "google", "s", "g@example.com"), false)
}

func TestTheFirstAccountCanBeASocialOne(t *testing.T) {
	p, _ := signIns(t)
	if _, err := db.DB.Exec(`DELETE FROM users`); err != nil {
		t.Fatal(err)
	}
	config.C.Registration = config.RegistrationFirstUser
	in(t, proof(p, "google", "s", "g@example.com"), true)
	code, body := socialSignIn(t, proof(p, "google", "other", "o@example.com"))
	wants(t, "a second one", code, body, 403, "REGISTRATION_CLOSED")
}

func TestSocialSignInNeedsAConfirmedAddress(t *testing.T) {
	p, _ := signIns(t)
	for name, change := range map[string]func(jwt.MapClaims){
		"unconfirmed": func(m jwt.MapClaims) { m["email_verified"] = "false" },
		"none":        func(m jwt.MapClaims) { delete(m, "email") },
		"nonsense":    func(m jwt.MapClaims) { m["email"] = "nonsense" },
	} {
		code, body := socialSignIn(t, proof(p, "apple", "s", "person@example.com", change))
		wants(t, name, code, body, 422, "SOCIAL_EMAIL_MISSING")
	}
}

func TestSocialSignInWhenItCannotBeChecked(t *testing.T) {
	p, _ := signIns(t)
	p.Down = true
	code, body := socialSignIn(t, proof(p, "apple", "s", "a@example.com"))
	wants(t, "no keys", code, body, 503, "SOCIAL_PROVIDER_UNREACHABLE")
	p.Config.GoogleClients = nil
	th.social = social.New(p.Config, p)
	p.Config.GoogleClients = []string{"1-web.apps.googleusercontent.com"}
	code, body = socialSignIn(t, proof(p, "google", "s", "a@example.com"))
	wants(t, "a provider that is off", code, body, 404, "SOCIAL_NOT_OFFERED")
	th.social = nil
	code, body = call(t, 7, "delete", map[string]any{"social": proof(p, "apple", "s", "a@example.com")})
	wants(t, "a server without any", code, body, 404, "SOCIAL_NOT_OFFERED")
	short := proof(p, "apple", "s", "a@example.com")
	short["nonce"] = "short"
	code, body = socialSignIn(t, short)
	wants(t, "a short nonce", code, body, 422, "VALIDATION_FAILED")
}

func TestAnAccountWithoutAPassword(t *testing.T) {
	p, _ := signIns(t)
	uid := in(t, proof(p, "apple", "s", "x@privaterelay.appleid.com"), true)
	again := func() map[string]any { return proof(p, "apple", "s", "x@privaterelay.appleid.com") }
	in(t, proof(p, "google", "stranger", "stranger@example.com"), true)

	_, body := call(t, uid, "sign-in", nil)
	d := body["data"].(map[string]any)
	linked := d["social"].([]any)
	if d["password"] != false || len(linked) != 1 || linked[0].(map[string]any)["provider"] != "apple" || linked[0].(map[string]any)["email"] != "x@privaterelay.appleid.com" {
		t.Fatal(d)
	}

	for _, what := range []string{"password", "email", "delete"} {
		with := func(proof any, more ...string) map[string]any {
			b := map[string]any{"new_password": "first password", "email": "moved@example.com"}
			if proof != nil {
				b["social"] = proof
			}
			if len(more) > 0 {
				b["current_password"] = more[0]
			}
			return b
		}
		code, body := call(t, uid, what, with(nil))
		wants(t, what+" without anything", code, body, 422, "VALIDATION_FAILED")
		code, body = call(t, uid, what, with(nil, storedHash(t, uid)))
		wants(t, what+" with a password", code, body, 401, "WRONG_CURRENT_PASSWORD")
		code, body = call(t, uid, what, with(proof(p, "google", "stranger", "stranger@example.com")))
		wants(t, what+" with a stranger's", code, body, 403, "SOCIAL_OTHER_ACCOUNT")
		code, body = call(t, uid, what, with(proof(p, "google", "new", "x@privaterelay.appleid.com")))
		wants(t, what+" with somebody unknown", code, body, 403, "SOCIAL_OTHER_ACCOUNT")
		code, body = call(t, uid, what, with(proof(p, "apple", "s", "x@privaterelay.appleid.com", func(m jwt.MapClaims) { m["iat"] = p.Now.Add(-11 * time.Minute).Unix() })))
		wants(t, what+" with an old one", code, body, 401, "SOCIAL_SIGN_IN_INVALID")
		p.Now = p.Now.Add(time.Hour) // the tries above count as guesses
	}

	if code, body := call(t, uid, "email", map[string]any{"email": "moved@example.com", "social": again()}); code != 200 || storedEmail(t, uid) != "moved@example.com" {
		t.Fatal(code, body)
	}
	if got := in(t, again(), false); got != uid {
		t.Fatal("the new address lost the account")
	}
	was := tokenVersion(t, uid)
	if code, body := call(t, uid, "password", map[string]any{"new_password": "first password", "social": again()}); code != 200 || tokenVersion(t, uid) != was+1 {
		t.Fatal(code, body)
	}
	if code, _ := loginRequest(t, "moved@example.com", "first password"); code != 200 {
		t.Fatal(code)
	}
	if code, body := call(t, uid, "delete", map[string]any{"social": again()}); code != 200 {
		t.Fatal(code, body)
	}
	if got := in(t, again(), true); got == uid {
		t.Fatal("the account is still there")
	}
}

// Somebody makes an account with a provider of their own, and moves it to an address that is not theirs.
// Its owner takes the account over by mail: then the first one must be out.
func TestAResetByMailPutsStrangersOut(t *testing.T) {
	p, box := signIns(t)
	uid := in(t, proof(p, "google", "stranger", "stranger@example.com"), true)
	if code, body := call(t, uid, "email", map[string]any{"email": "owner@example.com", "social": proof(p, "google", "stranger", "stranger@example.com")}); code != 200 {
		t.Fatal(code, body)
	}
	if code, _ := ask(t, "owner@example.com", p.Now); code != 200 {
		t.Fatal(code)
	}
	th.now = func() time.Time { return p.Now }
	if code, body := reset("owner@example.com", box.code(), "the owner's"); code != 200 {
		t.Fatal(code, body)
	}
	if got := in(t, proof(p, "google", "stranger", "stranger@example.com"), true); got == uid {
		t.Fatal("the stranger is still in")
	}

	// The provider of the owner stays, also after a reset of a first password.
	mine := in(t, proof(p, "apple", "me", "me@example.com"), true)
	ask(t, "me@example.com", p.Now)
	th.now = func() time.Time { return p.Now }
	if code, body := reset("me@example.com", box.code(), "a first one"); code != 200 {
		t.Fatal(code, body)
	}
	if got := in(t, proof(p, "apple", "me", "me@example.com"), false); got != mine {
		t.Fatal("the owner lost their way in")
	}
	if code, _ := loginRequest(t, "me@example.com", "a first one"); code != 200 {
		t.Fatal(code)
	}
}

func TestDeletingTellsApple(t *testing.T) {
	p, _ := signIns(t)
	leave := func(uid int64, body map[string]any, revoked any, posts int) {
		t.Helper()
		p.Posts = nil
		code, got := call(t, uid, "delete", body)
		if d, _ := got["data"].(map[string]any); code != 200 || d["deleted"] != true || d["apple_revoked"] != revoked || len(p.Posts) != posts {
			t.Fatalf("%d %v after %d posts", code, got, len(p.Posts))
		}
		if _, err := th.accounts.ByID(t.Context(), uid); err != accounts.ErrNone {
			t.Fatal(err)
		}
	}
	again := func(code string) map[string]any {
		b := proof(p, "apple", "s", "x@example.com")
		b["authorization_code"] = code
		return map[string]any{"social": b}
	}
	uid := in(t, proof(p, "apple", "s", "x@example.com"), true)
	leave(uid, again("code"), true, 2)
	if p.Posts[0].Form.Get("client_id") != "com.example.app" {
		t.Fatal("not the app the person signed in to")
	}
	// The account goes also when Apple cannot be told.
	uid = in(t, proof(p, "apple", "s", "x@example.com"), true)
	leave(uid, again(""), false, 0)
	uid = in(t, proof(p, "apple", "s", "x@example.com"), true)
	p.Refuse = true
	leave(uid, again("code"), false, 1)
	uid = in(t, proof(p, "google", "s", "x@example.com"), true)
	leave(uid, map[string]any{"social": proof(p, "google", "s", "x@example.com")}, nil, 0)
	leave(7, map[string]any{"current_password": "old password"}, nil, 0)
}

func TestTheDemoAccountCannotBeJoined(t *testing.T) {
	p, _ := signIns(t)
	config.C.DemoMode = true
	hash, _ := utils.HashPassword("password123")
	if _, err := th.s.User.Create(config.DemoEmail, hash, nil); err != nil {
		t.Fatal(err)
	}
	b := proof(p, "google", "s", config.DemoEmail)
	b["password"] = "password123"
	code, body := socialSignIn(t, b)
	wants(t, "join", code, body, 403, "DEMO_ACCOUNT_PROTECTED")
}

func TestExportHasTheProviders(t *testing.T) {
	p, _ := signIns(t)
	uid := in(t, proof(p, "apple", "s", "x@example.com"), true)
	export := func() map[string]any {
		c, w := newContext(uid, "GET", "/x", nil)
		th.ExportData(c)
		return decodeResponse(t, w)
	}
	// The name at the payment company, once there is one: an export makes none.
	file := export()
	if file["shop_id"] != nil {
		t.Fatal(file["shop_id"])
	}
	if a := file["account"].(map[string]any); a["email"] != "x@example.com" || a["created_at"] == nil || a["consent_at"] != nil || len(a) != 2 {
		t.Fatal(a)
	}
	if _, err := db.DB.Exec(`UPDATE users SET consent_at = '2026-01-31 09:00:00' WHERE id = ?`, uid); err != nil {
		t.Fatal(err)
	}
	if a := export()["account"].(map[string]any); a["consent_at"] != "2026-01-31T09:00:00Z" {
		t.Fatal(a)
	}
	mine, err := th.s.Accounts.ShopID(context.Background(), uid)
	if file := export(); err != nil || file["shop_id"] != mine {
		t.Fatal(err, file["shop_id"], mine)
	}
	got := export()["linked_sign_ins"].([]any)
	if len(got) != 1 {
		t.Fatal(got)
	}
	one := got[0].(map[string]any)
	if one["provider"] != "apple" || one["subject"] != "s" || one["email"] != "x@example.com" || one["added_at"] == nil {
		t.Fatal(one)
	}
	_, info := func() (int, map[string]any) {
		c, w := newContext(0, "GET", "/x", nil)
		th.ServerInfo(c)
		return w.Code, decodeResponse(t, w)
	}()
	if on := info["data"].(map[string]any)["social"].([]any); !slices.Equal(on, []any{"apple", "google"}) {
		t.Fatal(on)
	}
}

func loginRequestFrom(ip, email, password string) (int, string) {
	c, w := newContext(0, "POST", "/x", map[string]string{"email": email, "password": password})
	c.Request.RemoteAddr = ip + ":1"
	th.Login(c)
	return w.Code, w.Body.String()
}

// Somebody who knew the password for a while joins a provider account of their own, by way of their own
// address. The owner's new password must put them out.
func TestANewPasswordPutsStrangersOut(t *testing.T) {
	p, _ := signIns(t)
	move := func(to string) {
		t.Helper()
		if code, body := call(t, 7, "email", map[string]any{"email": to, "current_password": "old password"}); code != 200 {
			t.Fatal(code, body)
		}
	}
	thief := func() map[string]any { return proof(p, "google", "thief", "thief@example.com") }
	move("thief@example.com")
	join := thief()
	join["password"] = "old password"
	if got := in(t, join, false); got != 7 {
		t.Fatal(got)
	}
	move("person@example.com")
	if code, body := changePassword(t, 7, "old password", "the owner's"); code != 200 {
		t.Fatal(code, body)
	}
	if code, body := call(t, 7, "password", map[string]any{"new_password": "the thief's", "social": thief()}); code != 403 {
		t.Fatal(code, body)
	}
	if got := in(t, thief(), true); got == 7 {
		t.Fatal("the thief is still in")
	}
}

// late is a store where the first lookups of an identity come just before another request makes the account.
type late struct {
	accounts.Store
	misses int
}

func (l *late) ByIdentity(ctx context.Context, provider, subject string) (models.User, error) {
	if l.misses > 0 {
		l.misses--
		return models.User{}, accounts.ErrNone
	}
	return l.Store.ByIdentity(ctx, provider, subject)
}

// blind also misses the address once.
type blind struct{ late }

func (b *blind) ByEmail(context.Context, string) (models.User, error) {
	return models.User{}, accounts.ErrNone
}

func TestTwoFirstSignInsAtOnce(t *testing.T) {
	p, _ := signIns(t)
	st := th.accounts
	uid := in(t, proof(p, "google", "s", "g@example.com"), true)
	for name, slow := range map[string]accounts.Store{"before the address": &late{st, 1}, "after it": &blind{late{st, 1}}} {
		th.accounts = slow
		if got := in(t, proof(p, "google", "s", "g@example.com"), false); got != uid {
			t.Fatal(name, got)
		}
	}
	// A refusal that stored nothing leaves the sign-in good.
	th.accounts = &blind{late{st, 0}}
	one := proof(p, "google", "other", "g@example.com")
	code, body := socialSignIn(t, one)
	wants(t, "an address in use", code, body, 409, "EMAIL_TAKEN")
	th.accounts = st
	code, body = socialSignIn(t, one)
	wants(t, "again", code, body, 409, "SOCIAL_ACCOUNT_EXISTS")
	if spent, err := st.Spent(t.Context(), p.Now, th.once(social.Person{Provider: "google", Subject: "other", Expires: p.Now.Add(time.Hour), Nonce: hashed(one["nonce"].(string))})); spent || err != nil {
		t.Fatal("it was used up", err)
	}
}

func hashed(nonce string) string {
	h := sha256.Sum256([]byte(nonce))
	return hex.EncodeToString(h[:])
}

// A sign-in that was used already makes no account, and does not count as one.
func TestARefusedSocialSignUpIsGivenBack(t *testing.T) {
	p, _ := signIns(t)
	config.C.SignupDailyLimit = 4 // two at once
	one := proof(p, "google", "s", "g@example.com")
	uid := in(t, one, true)
	code, body := call(t, uid, "delete", map[string]any{"social": proof(p, "google", "s", "g@example.com")})
	wants(t, "delete", code, body, 200, "")
	for range 3 {
		code, body = socialSignIn(t, one)
		wants(t, "used already", code, body, 401, "SOCIAL_SIGN_IN_INVALID")
	}
	in(t, proof(p, "google", "other", "h@example.com"), true)
}
