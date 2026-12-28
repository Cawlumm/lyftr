// Package social checks what Apple and Google say about somebody who signs in with them, and tells Apple
// when such an account is deleted. docs/guides/demo-and-registration.md names the pages of both that say
// what must be checked.
package social

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// answerTime is how long a provider may take.
const answerTime = 5 * time.Second

const (
	Apple  = "apple"
	Google = "google"
)

var (
	// ErrInvalid means the token proves nothing: signing in with the provider again may help.
	ErrInvalid = errors.New("social: the token is not valid")
	// ErrUnreachable means the provider's keys could not be had, so nothing is known about the token.
	ErrUnreachable = errors.New("social: the provider cannot be reached")
	// ErrOff means this server does not take the provider.
	ErrOff = errors.New("social: the provider is not switched on")
)

// Config is which apps' sign-ins the server takes. The zero Config is none.
type Config struct {
	AppleClients, GoogleClients []string
	AppleTeam, AppleKeyID       string
	AppleKey                    *ecdsa.PrivateKey
}

// Providers are those that are switched on.
func (c Config) Providers() []string {
	on := []string{}
	if len(c.AppleClients) > 0 {
		on = append(on, Apple)
	}
	if len(c.GoogleClients) > 0 {
		on = append(on, Google)
	}
	return on
}

// Read reads the settings. Apple half set is an error: without its key the server could take people in and
// not tell Apple when they leave, which Apple asks for.
func Read(env func(string) string) (Config, error) {
	var c Config
	var err error
	list := func(name string) []string {
		var ids []string
		for _, id := range strings.Split(env(name), ",") {
			if id = strings.TrimSpace(id); id == "" {
				continue
			}
			if strings.ContainsAny(id, " \t\r\n\"'") {
				err = fmt.Errorf("%s must be client ids with commas between them, got %q", name, id)
			}
			ids = append(ids, id)
		}
		return ids
	}
	c.AppleClients, c.GoogleClients = list("APPLE_CLIENT_IDS"), list("GOOGLE_CLIENT_IDS")
	if err != nil {
		return Config{}, err
	}
	for _, id := range c.GoogleClients {
		if !strings.HasSuffix(id, ".apps.googleusercontent.com") {
			return Config{}, fmt.Errorf("GOOGLE_CLIENT_IDS: %q does not end in .apps.googleusercontent.com", id)
		}
	}
	c.AppleTeam, c.AppleKeyID = strings.TrimSpace(env("APPLE_TEAM_ID")), strings.TrimSpace(env("APPLE_KEY_ID"))
	key := strings.TrimSpace(env("APPLE_PRIVATE_KEY"))
	set := 0
	for _, is := range []bool{len(c.AppleClients) > 0, c.AppleTeam != "", c.AppleKeyID != "", key != ""} {
		if is {
			set++
		}
	}
	switch set {
	case 0:
		return c, nil
	case 4:
	default:
		return Config{}, errors.New("APPLE_CLIENT_IDS, APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY must be set together")
	}
	// An .env file has no room for line ends, so they may be written as \n.
	c.AppleKey, err = jwt.ParseECPrivateKeyFromPEM([]byte(strings.ReplaceAll(key, `\n`, "\n")))
	if err != nil || c.AppleKey.Curve != elliptic.P256() {
		return Config{}, errors.New("APPLE_PRIVATE_KEY is not the content of the .p8 file from Apple")
	}
	return c, nil
}

// Person is who a token is about.
type Person struct {
	Provider, Subject string
	// Email is "" when the provider gave none or does not vouch for it.
	Email string
	// Client is the app the person signed in to.
	Client          string
	Issued, Expires time.Time
	// Nonce is as the token holds it, another one for each sign-in.
	Nonce string
	// AtProvider is the provider's own id of the person where Subject is another one (Firebase's), else "".
	AtProvider string
}

// Client talks to Apple and Google.
type Client struct {
	c    Config
	http *http.Client
	keys map[string]*keys
}

// New is a client that reaches the providers through via, nil for the network.
func New(c Config, via http.RoundTripper) *Client {
	return &Client{c: c,
		http: &http.Client{Transport: via, Timeout: answerTime,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		keys: map[string]*keys{
			Apple:  {url: "https://appleid.apple.com/auth/keys"},
			Google: {url: "https://www.googleapis.com/oauth2/v3/certs"},
		}}
}

type claims struct {
	jwt.RegisteredClaims
	Nonce    string `json:"nonce"`
	Email    string `json:"email"`
	Verified yes    `json:"email_verified"`
}

// yes is true for true and "true": Apple sends either.
type yes bool

func (y *yes) UnmarshalJSON(b []byte) error {
	*y = string(b) == "true" || string(b) == `"true"`
	return nil
}

// Check tells who signed in, for a token that the provider made for one of our apps and for this nonce. The
// token holds the SHA-256 of the nonce in hex and not the nonce itself, so a token alone is of no use to
// somebody who got hold of it.
func (s *Client) Check(ctx context.Context, provider, token, nonce string, now time.Time) (Person, error) {
	var clients, issuers []string
	switch provider {
	case Apple:
		clients, issuers = s.c.AppleClients, []string{"https://appleid.apple.com"}
	case Google:
		clients, issuers = s.c.GoogleClients, []string{"https://accounts.google.com", "accounts.google.com"}
	}
	if len(clients) == 0 {
		return Person{}, ErrOff
	}
	var is claims
	_, err := jwt.NewParser(
		jwt.WithValidMethods([]string{"RS256"}),
		jwt.WithExpirationRequired(),
		jwt.WithTimeFunc(func() time.Time { return now }),
	).ParseWithClaims(token, &is, func(t *jwt.Token) (any, error) {
		id, _ := t.Header["kid"].(string)
		return s.keys[provider].find(ctx, s.http, id, now)
	})
	if errors.Is(err, ErrUnreachable) {
		return Person{}, err
	}
	if err != nil || !slices.Contains(issuers, is.Issuer) || len(is.Audience) != 1 || !slices.Contains(clients, is.Audience[0]) {
		return Person{}, ErrInvalid
	}
	return is.person(provider, nonce)
}

// Claimed is what a token says, for a server that has another check its signature, issuer and audience
// (ACCOUNT_LOGIN=firebase). It proves nothing until that other has taken the token. The nonce, the times and,
// where clients are given, the app are held to all the same.
func Claimed(provider, token, nonce string, clients []string, now time.Time) (Person, error) {
	var is claims
	if _, _, err := jwt.NewParser().ParseUnverified(token, &is); err != nil {
		return Person{}, ErrInvalid
	}
	err := jwt.NewValidator(jwt.WithExpirationRequired(), jwt.WithTimeFunc(func() time.Time { return now })).Validate(is)
	if err != nil || len(is.Audience) != 1 || (len(clients) > 0 && !slices.Contains(clients, is.Audience[0])) {
		return Person{}, ErrInvalid
	}
	return is.person(provider, nonce)
}

// person holds a token to what every check of it asks and gives who it is about.
func (is claims) person(provider, nonce string) (Person, error) {
	want := sha256.Sum256([]byte(nonce))
	if subtle.ConstantTimeCompare([]byte(is.Nonce), []byte(hex.EncodeToString(want[:]))) != 1 ||
		is.Subject == "" || len(is.Subject) > 255 || is.IssuedAt == nil || is.ExpiresAt == nil {
		return Person{}, ErrInvalid
	}
	p := Person{Provider: provider, Subject: is.Subject, Client: is.Audience[0], Issued: is.IssuedAt.Time, Expires: is.ExpiresAt.Time, Nonce: is.Nonce}
	if is.Verified {
		p.Email = is.Email
	}
	return p, nil
}

// RevokeApple ends what the person allowed the app, with the code of a sign-in that is at most five
// minutes old. client is Person.Client. Apple's tokens are asked for here and never stored.
func (s *Client) RevokeApple(ctx context.Context, client, code string, now time.Time) error {
	t := jwt.NewWithClaims(jwt.SigningMethodES256, jwt.RegisteredClaims{
		Issuer: s.c.AppleTeam, Subject: client, Audience: jwt.ClaimStrings{"https://appleid.apple.com"},
		IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(5 * time.Minute)),
	})
	t.Header["kid"] = s.c.AppleKeyID
	secret, err := t.SignedString(s.c.AppleKey)
	if err != nil {
		return err
	}
	form := url.Values{"client_id": {client}, "client_secret": {secret}}
	form.Set("grant_type", "authorization_code")
	form.Set("code", code)
	var got struct {
		Refresh string `json:"refresh_token"`
	}
	if err := s.post(ctx, "https://appleid.apple.com/auth/token", form, &got); err != nil {
		return err
	}
	if got.Refresh == "" {
		return errors.New("apple gave no refresh token")
	}
	form.Del("grant_type")
	form.Del("code")
	form.Set("token", got.Refresh)
	form.Set("token_type_hint", "refresh_token")
	return s.post(ctx, "https://appleid.apple.com/auth/revoke", form, nil)
}

// post sends a form to Apple. Its errors hold nothing secret.
func (s *Client) post(ctx context.Context, to string, form url.Values, into any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, to, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	body, status, _, err := do(s.http, req)
	if err != nil {
		return err
	}
	if status != http.StatusOK {
		var why struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(body, &why)
		return fmt.Errorf("%s answered %d %.40q", to, status, why.Error)
	}
	if into == nil {
		return nil
	}
	if json.Unmarshal(body, into) != nil {
		return fmt.Errorf("%s did not answer in JSON", to)
	}
	return nil
}
