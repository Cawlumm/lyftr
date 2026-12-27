// Package socialtest is an Apple and a Google that never leave the test.
package socialtest

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/social"
	"github.com/golang-jwt/jwt/v5"
)

// Post is a form that was sent to Apple.
type Post struct {
	URL  string
	Form url.Values
}

// Providers signs tokens and is the http.RoundTripper on which their addresses are.
type Providers struct {
	Config social.Config
	Now    time.Time
	Key    *rsa.PrivateKey
	KeyID  string

	Fetched int  // how often the keys were asked for
	Down    bool // nobody answers
	Refuse  bool // Apple takes no code
	Posts   []Post
}

func New(t *testing.T) *Providers {
	t.Helper()
	apple, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	p := &Providers{Now: time.Now().Truncate(time.Second), Config: social.Config{
		AppleClients: []string{"com.example.web", "com.example.app"}, AppleTeam: "TEAM123456", AppleKeyID: "KEY1234567", AppleKey: apple,
		GoogleClients: []string{"1-web.apps.googleusercontent.com"},
	}}
	p.Turn(t)
	return p
}

// Turn puts another signing key in the place of the one before.
func (p *Providers) Turn(t *testing.T) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	p.Key, p.KeyID = key, "key-"+rand.Text()
}

// Client is the app the tokens of a provider are for.
func (p *Providers) Client(provider string) string {
	if provider == social.Google {
		return p.Config.GoogleClients[0]
	}
	return p.Config.AppleClients[1]
}

func (p *Providers) Claims(provider, subject, email, nonce string) jwt.MapClaims {
	h := sha256.Sum256([]byte(nonce))
	iss := "https://appleid.apple.com"
	if provider == social.Google {
		iss = "https://accounts.google.com"
	}
	return jwt.MapClaims{
		"iss": iss, "aud": p.Client(provider), "sub": subject, "email": email, "email_verified": true,
		"nonce": hex.EncodeToString(h[:]), "iat": p.Now.Unix(), "exp": p.Now.Add(time.Hour).Unix(),
	}
}

// Token is what the app gets when somebody signs in. change may alter what it says.
func (p *Providers) Token(provider, subject, email, nonce string, change func(jwt.MapClaims)) string {
	m := p.Claims(provider, subject, email, nonce)
	if change != nil {
		change(m)
	}
	t := jwt.NewWithClaims(jwt.SigningMethodRS256, m)
	t.Header["kid"] = p.KeyID
	s, err := t.SignedString(p.Key)
	if err != nil {
		panic(err)
	}
	return s
}

func (p *Providers) RoundTrip(r *http.Request) (*http.Response, error) {
	answer := func(status int, v any) (*http.Response, error) {
		b, _ := json.Marshal(v)
		return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(string(b))), Request: r}, nil
	}
	to := r.URL.String()
	switch to {
	case "https://appleid.apple.com/auth/keys", "https://www.googleapis.com/oauth2/v3/certs":
		p.Fetched++
		if p.Down {
			return nil, errors.New("no network")
		}
		b64 := base64.RawURLEncoding.EncodeToString
		return answer(200, map[string]any{"keys": []any{map[string]string{
			"kty": "RSA", "kid": p.KeyID, "use": "sig", "alg": "RS256",
			"n": b64(p.Key.N.Bytes()), "e": b64(big.NewInt(int64(p.Key.E)).Bytes()),
		}}})
	case "https://appleid.apple.com/auth/token", "https://appleid.apple.com/auth/revoke":
		if p.Down {
			return nil, errors.New("no network")
		}
		body, _ := io.ReadAll(r.Body)
		form, _ := url.ParseQuery(string(body))
		p.Posts = append(p.Posts, Post{to, form})
		if p.Refuse {
			return answer(400, struct {
				Error string `json:"error"`
			}{"invalid_grant"})
		}
		if strings.HasSuffix(to, "/token") {
			return answer(200, map[string]string{"access_token": "a", "refresh_token": "refresh-of-" + form.Get("code"), "id_token": "x"})
		}
		return &http.Response{StatusCode: 200, Header: http.Header{}, Body: http.NoBody, Request: r}, nil
	}
	return nil, errors.New("a test asked for " + to)
}
