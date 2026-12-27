package social_test

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/social"
	"github.com/Cawlumm/lyftr-backend/social/socialtest"
	"github.com/golang-jwt/jwt/v5"
)

var ctx = context.Background()

const nonce = "0123456789abcdef0123456789abcdef"

func check(p *socialtest.Providers, c *social.Client, provider string, change func(jwt.MapClaims)) (social.Person, error) {
	return c.Check(ctx, provider, p.Token(provider, "sub", "a@example.com", nonce, change), nonce, p.Now)
}

func TestCheck(t *testing.T) {
	p := socialtest.New(t)
	c := social.New(p.Config, p)
	for _, provider := range []string{social.Apple, social.Google} {
		who, err := check(p, c, provider, nil)
		if err != nil || who.Provider != provider || who.Subject != "sub" || who.Email != "a@example.com" || who.Client != p.Client(provider) || !who.Issued.Equal(p.Now) {
			t.Fatalf("%s: %+v %v", provider, who, err)
		}
		for name, change := range map[string]func(jwt.MapClaims){
			"another app":    func(c jwt.MapClaims) { c["aud"] = "com.example.other" },
			"two apps":       func(m jwt.MapClaims) { m["aud"] = []string{p.Client(provider), "com.example.other"} },
			"no app":         func(c jwt.MapClaims) { delete(c, "aud") },
			"another issuer": func(c jwt.MapClaims) { c["iss"] = "https://accounts.example.com" },
			"the other provider": func(c jwt.MapClaims) {
				c["iss"] = map[string]string{social.Apple: "https://accounts.google.com", social.Google: "https://appleid.apple.com"}[provider]
			},
			"run out":               func(c jwt.MapClaims) { c["exp"] = p.Now.Add(-time.Second).Unix() },
			"without an end":        func(c jwt.MapClaims) { delete(c, "exp") },
			"without a beginning":   func(c jwt.MapClaims) { delete(c, "iat") },
			"another nonce":         func(c jwt.MapClaims) { c["nonce"] = strings.Repeat("0", 64) },
			"the nonce itself":      func(c jwt.MapClaims) { c["nonce"] = nonce },
			"without a nonce":       func(c jwt.MapClaims) { delete(c, "nonce") },
			"nobody":                func(c jwt.MapClaims) { delete(c, "sub") },
			"somebody without name": func(c jwt.MapClaims) { c["sub"] = "" },
		} {
			if who, err := check(p, c, provider, change); !errors.Is(err, social.ErrInvalid) {
				t.Errorf("%s, %s: %+v %v", provider, name, who, err)
			}
		}
		for name, verified := range map[string]any{"text": "true", "false": false, "text false": "false", "missing": nil, "a number": 1} {
			who, err := check(p, c, provider, func(c jwt.MapClaims) { c["email_verified"] = verified })
			if err != nil || (who.Email != "") != (name == "text") {
				t.Errorf("%s, email_verified %s: %+v %v", provider, name, who, err)
			}
		}
	}
	if _, err := check(p, c, "facebook", nil); !errors.Is(err, social.ErrOff) {
		t.Error(err)
	}
	only := p.Config
	only.GoogleClients = nil
	if _, err := check(p, social.New(only, p), social.Google, nil); !errors.Is(err, social.ErrOff) {
		t.Error("a provider that is off:", err)
	}
}

func TestATokenMustBeSignedByTheProvider(t *testing.T) {
	p, stranger := socialtest.New(t), socialtest.New(t)
	c := social.New(p.Config, p)
	m := p.Claims(social.Google, "sub", "a@example.com", nonce)
	sign := func(method jwt.SigningMethod, key any) string {
		tok := jwt.NewWithClaims(method, m)
		tok.Header["kid"] = p.KeyID
		s, err := tok.SignedString(key)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	good := p.Token(social.Google, "sub", "a@example.com", nonce, nil)
	parts := strings.Split(good, ".")
	other := strings.Split(p.Token(social.Google, "victim", "a@example.com", nonce, nil), ".")
	for name, token := range map[string]string{
		"a stranger's key":     stranger.Token(social.Google, "sub", "a@example.com", nonce, nil),
		"none":                 sign(jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType),
		"a shared secret":      sign(jwt.SigningMethodHS256, x509.MarshalPKCS1PublicKey(&p.Key.PublicKey)),
		"no signature":         parts[0] + "." + parts[1] + ".",
		"another one's":        parts[0] + "." + other[1] + "." + parts[2],
		"not a token":          "x",
		"the other provider's": p.Token(social.Apple, "sub", "a@example.com", nonce, nil),
	} {
		if who, err := c.Check(ctx, social.Google, token, nonce, p.Now); !errors.Is(err, social.ErrInvalid) {
			t.Errorf("%s: %+v %v", name, who, err)
		}
	}
}

func TestKeysAreKeptAndFetchedAgain(t *testing.T) {
	p := socialtest.New(t)
	c := social.New(p.Config, p)
	at := p.Now
	sign := func(want error, fetched int) {
		t.Helper()
		p.Now = at
		_, err := check(p, c, social.Apple, nil)
		if !errors.Is(err, want) || p.Fetched != fetched {
			t.Fatalf("%v after %d fetches, want %v after %d", err, p.Fetched, want, fetched)
		}
	}
	sign(nil, 1)
	sign(nil, 1)
	p.Turn(t) // the provider brings out another key
	sign(social.ErrInvalid, 1)
	sign(social.ErrInvalid, 1)
	at = at.Add(time.Minute)
	sign(nil, 2)
	at = at.Add(61 * time.Minute)
	sign(nil, 3)
	p.Down = true
	at = at.Add(61 * time.Minute)
	sign(nil, 4) // with the keys from before
	at = at.Add(25 * time.Hour)
	sign(social.ErrUnreachable, 5)
	sign(social.ErrUnreachable, 5)
	p.Down = false
	at = at.Add(9 * time.Second)
	sign(social.ErrUnreachable, 5)
	at = at.Add(time.Second)
	sign(nil, 6)
}

func TestRevokeApple(t *testing.T) {
	p := socialtest.New(t)
	c := social.New(p.Config, p)
	if err := c.RevokeApple(ctx, p.Client(social.Apple), "code", p.Now); err != nil {
		t.Fatal(err)
	}
	if len(p.Posts) != 2 {
		t.Fatalf("%+v", p.Posts)
	}
	ask, end := p.Posts[0], p.Posts[1]
	if ask.URL != "https://appleid.apple.com/auth/token" || ask.Form.Get("grant_type") != "authorization_code" || ask.Form.Get("code") != "code" ||
		end.URL != "https://appleid.apple.com/auth/revoke" || end.Form.Get("token") != "refresh-of-code" || end.Form.Get("token_type_hint") != "refresh_token" || end.Form.Has("code") {
		t.Fatalf("%+v", p.Posts)
	}
	for _, post := range p.Posts {
		var is jwt.RegisteredClaims
		tok, err := jwt.ParseWithClaims(post.Form.Get("client_secret"), &is, func(*jwt.Token) (any, error) { return &p.Config.AppleKey.PublicKey, nil },
			jwt.WithValidMethods([]string{"ES256"}), jwt.WithTimeFunc(func() time.Time { return p.Now }))
		if err != nil || tok.Header["kid"] != "KEY1234567" || is.Issuer != "TEAM123456" || is.Subject != p.Client(social.Apple) ||
			is.Audience[0] != "https://appleid.apple.com" || post.Form.Get("client_id") != is.Subject {
			t.Fatalf("%+v %+v %v", tok, is, err)
		}
	}
	p.Refuse = true
	if err := c.RevokeApple(ctx, p.Client(social.Apple), "secret-code", p.Now); err == nil || strings.Contains(err.Error(), "secret-code") || !strings.Contains(err.Error(), "invalid_grant") {
		t.Fatal(err)
	}
}

func TestRead(t *testing.T) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, _ := x509.MarshalPKCS8PrivateKey(key)
	p8 := string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
	wide, _ := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	der, _ = x509.MarshalPKCS8PrivateKey(wide)
	wrong := string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
	apple := url.Values{"APPLE_CLIENT_IDS": {"com.example.app, com.example.web"}, "APPLE_TEAM_ID": {"T"}, "APPLE_KEY_ID": {"K"}, "APPLE_PRIVATE_KEY": {p8}}
	with := func(name, value string) url.Values {
		v := url.Values{}
		for k := range apple {
			v[k] = apple[k]
		}
		v.Set(name, value)
		return v
	}
	for name, tc := range map[string]struct {
		env url.Values
		on  string
		bad bool
	}{
		"nothing":         {url.Values{}, "", false},
		"apple":           {apple, "apple", false},
		"key on a line":   {with("APPLE_PRIVATE_KEY", strings.ReplaceAll(p8, "\n", `\n`)), "apple", false},
		"both":            {with("GOOGLE_CLIENT_IDS", "1-a.apps.googleusercontent.com"), "apple google", false},
		"google":          {url.Values{"GOOGLE_CLIENT_IDS": {"1-a.apps.googleusercontent.com,"}}, "google", false},
		"no key":          {with("APPLE_PRIVATE_KEY", ""), "", true},
		"no team":         {with("APPLE_TEAM_ID", ""), "", true},
		"only a key":      {url.Values{"APPLE_PRIVATE_KEY": {p8}}, "", true},
		"not a key":       {with("APPLE_PRIVATE_KEY", "AuthKey.p8"), "", true},
		"another curve":   {with("APPLE_PRIVATE_KEY", wrong), "", true},
		"google's typo":   {url.Values{"GOOGLE_CLIENT_IDS": {"1-a"}}, "", true},
		"space for comma": {with("APPLE_CLIENT_IDS", "com.example.app com.example.web"), "", true},
	} {
		c, err := social.Read(tc.env.Get)
		if (err != nil) != tc.bad || strings.Join(c.Providers(), " ") != tc.on {
			t.Errorf("%s: %v %v", name, c.Providers(), err)
		}
		if err != nil && strings.Contains(err.Error(), "PRIVATE KEY-----") {
			t.Errorf("%s: the key is in the error", name)
		}
	}
}
