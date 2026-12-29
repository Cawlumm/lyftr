// Package firebasetest is a Google that keeps passwords for a test: a stand-in that never leaves it, or,
// with FIREBASE_AUTH_EMULATOR_HOST set, Google's own Auth emulator. The same tests run against both.
package firebasetest

import (
	"cmp"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/firebaseauth"
	"github.com/Cawlumm/lyftr-backend/social/socialtest"
	"github.com/golang-jwt/jwt/v5"
)

// Project is the made-up project of the tests. A name that begins with demo- is one the emulator never
// takes to Google.
const Project = "demo-lyftr"

// Google is one of the two.
type Google struct {
	Config firebaseauth.Config
	// Emulated says which.
	Emulated bool
	// Providers is the Apple and the Google whose tokens this one takes. A test signs with it.
	Providers *socialtest.Providers

	mu     sync.Mutex
	calls  []string
	down   bool
	failAt map[string]string
	before map[string]func(*http.Request)
	lost   map[string]bool

	// the stand-in's
	users map[string]*user
	codes map[string]string // code to address
	// spent are the tokens of Apple's that signed somebody in: Google takes each once.
	spent map[string]bool
	next  int
}

type user struct {
	email, password, provider, subject string
	// theirs is the address at Apple or Google. As the emulator with several accounts for one address,
	// the user of such a sign-in has none of its own, and is not found by it.
	theirs  string
	changed time.Time
}

// New is an empty one.
func New(t *testing.T) *Google {
	t.Helper()
	g := &Google{
		Config: firebaseauth.Config{Project: Project, Emulator: os.Getenv("FIREBASE_AUTH_EMULATOR_HOST")},
		users:  map[string]*user{}, codes: map[string]string{}, spent: map[string]bool{}, failAt: map[string]string{},
		before: map[string]func(*http.Request){}, lost: map[string]bool{},
		Providers: socialtest.New(t),
	}
	g.Emulated = g.Config.Emulator != ""
	if g.Emulated {
		base := "/emulator/v1/projects/" + Project
		g.direct(t, "DELETE", base+"/accounts", "", nil)
		g.direct(t, "PATCH", base+"/config", `{"signIn":{"allowDuplicateEmails":true},"emailPrivacyConfig":{"enableImprovedEmailPrivacy":true}}`, nil)
		g.direct(t, "DELETE", base+"/oobCodes", "", nil)
	}
	return g
}

// direct asks the emulator itself, past the faults and the count of calls.
func (g *Google) direct(t *testing.T, method, path, body string, into any) {
	t.Helper()
	req, err := http.NewRequest(method, "http://"+g.Config.Emulator+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer owner")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	// The emulator has no way to remove its codes, which is not an error of the test's.
	if res.StatusCode != 200 && !(method == "DELETE" && strings.HasSuffix(path, "/oobCodes")) {
		t.Fatalf("the emulator answered %d to %s %s", res.StatusCode, method, path)
	}
	if into != nil {
		if err := json.NewDecoder(res.Body).Decode(into); err != nil {
			t.Fatal(err)
		}
	}
}

// Calls are the methods that were asked for, oldest first, since the last Forget.
func (g *Google) Calls() []string {
	g.mu.Lock()
	defer g.mu.Unlock()
	return slices.Clone(g.calls)
}

func (g *Google) Forget() {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.calls = nil
}

// Down makes nobody answer.
func (g *Google) Down(down bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.down = down
}

// Fail answers every call of a method ("accounts:delete") with one of Google's codes, "" to stop.
func (g *Google) Fail(method, code string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.failAt[method] = code
}

// Before runs fn once, ahead of the next call of a method: what else happens at that moment.
func (g *Google) Before(method string, fn func(*http.Request)) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.before[method] = fn
}

// Lose has Google do what the next call of a method asks, and the answer not arrive.
func (g *Google) Lose(method string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.lost[method] = true
}

// Users are the addresses of all users, in order. A user of Apple's or Google's may have none of its own,
// and then it is the address at the provider.
func (g *Google) Users(t *testing.T) []string {
	t.Helper()
	all := []string{}
	if g.Emulated {
		var got struct {
			Users []struct {
				Email     string `json:"email"`
				Providers []struct {
					Email string `json:"email"`
				} `json:"providerUserInfo"`
			} `json:"users"`
		}
		g.direct(t, "GET", "/identitytoolkit.googleapis.com/v1/projects/"+Project+"/accounts:batchGet?maxResults=500", "", &got)
		for _, u := range got.Users {
			email := u.Email
			if email == "" && len(u.Providers) > 0 {
				email = u.Providers[0].Email
			}
			all = append(all, accounts.Key(email))
		}
	} else {
		g.mu.Lock()
		defer g.mu.Unlock()
		for _, u := range g.users {
			all = append(all, accounts.Key(cmp.Or(u.email, u.theirs)))
		}
	}
	slices.Sort(all)
	return all
}

// Code is the newest one mailed to an address, "" for none.
func (g *Google) Code(t *testing.T, email string) string {
	t.Helper()
	found := ""
	if g.Emulated {
		var got struct {
			Codes []struct {
				Email string `json:"email"`
				Code  string `json:"oobCode"`
			} `json:"oobCodes"`
		}
		g.direct(t, "GET", "/emulator/v1/projects/"+Project+"/oobCodes", "", &got)
		for _, c := range got.Codes {
			if accounts.Key(c.Email) == accounts.Key(email) {
				found = c.Code
			}
		}
		return found
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	for code, to := range g.codes {
		if accounts.Key(to) == accounts.Key(email) && (found == "" || len(code) > len(found) || (len(code) == len(found) && code > found)) {
			found = code
		}
	}
	return found
}

// method is the last part of the address: "accounts", "accounts:signInWithPassword".
func method(r *http.Request) string {
	return r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
}

// RoundTrip is the way to Google that the client is given.
func (g *Google) RoundTrip(r *http.Request) (*http.Response, error) {
	m := method(r)
	g.mu.Lock()
	g.calls = append(g.calls, m)
	down, code, before := g.down, g.failAt[m], g.before[m]
	delete(g.before, m)
	g.mu.Unlock()
	if before != nil {
		before(r)
	}
	g.mu.Lock()
	lost := g.lost[m]
	delete(g.lost, m)
	g.mu.Unlock()
	if lost {
		if res, err := g.serve(r, m, code, down); err != nil {
			return res, err
		}
		return nil, errors.New("the answer was lost")
	}
	return g.serve(r, m, code, down)
}

func (g *Google) serve(r *http.Request, m, code string, down bool) (*http.Response, error) {
	if down {
		return nil, errors.New("no network")
	}
	if code != "" {
		return refuse(r, 400, code)
	}
	if r.URL.Host == "metadata.google.internal" {
		return answer(r, 200, map[string]any{"access_token": "token-of-the-service", "expires_in": 3600})
	}
	if g.Emulated {
		return http.DefaultTransport.RoundTrip(r)
	}
	var in struct {
		Email    any    `json:"email"`
		Password string `json:"password"`
		LocalID  any    `json:"localId"`
		OOB      string `json:"oobCode"`
		New      string `json:"newPassword"`
		PostBody string `json:"postBody"`
		Link     bool   `json:"returnOobLink"`
	}
	b, _ := io.ReadAll(r.Body)
	if err := json.Unmarshal(b, &in); err != nil {
		return nil, err
	}
	address, _ := in.Email.(string)
	id, _ := in.LocalID.(string)
	asOwner := r.Header.Get("Authorization") == "Bearer token-of-the-service"
	owner := m == "accounts" || m == "accounts:update" || m == "accounts:delete" || m == "accounts:lookup"
	owner = owner || in.Link // Google gives the link to the owner of the project alone
	switch {
	case owner && (!asOwner || !strings.Contains(r.URL.Path, "/projects/"+Project+"/")):
		return refuse(r, 403, "PERMISSION_DENIED")
	case !owner && !asOwner && (g.Config.APIKey == "" || r.Header.Get("X-Goog-Api-Key") != g.Config.APIKey):
		return refuse(r, 400, "API key not valid. Please pass a valid API key.")
	}
	status, v := g.stand(m, address, in.Password, id, in.OOB, in.New, in.PostBody, in.Email, in.LocalID, in.Link)
	if s, ok := v.(string); ok {
		return refuse(r, status, s)
	}
	return answer(r, status, v)
}

func (g *Google) stand(m, email, password, id, code, newPassword, postBody string, asked, ids any, link bool) (int, any) {
	g.mu.Lock()
	defer g.mu.Unlock()
	withPassword := func(email string) (string, *user) {
		for id, u := range g.users {
			if u.password != "" && accounts.Key(u.email) == accounts.Key(email) {
				return id, u
			}
		}
		return "", nil
	}
	add := func(u *user) string {
		g.next++
		id := "user-" + strconv.Itoa(g.next)
		g.users[id] = u
		return id
	}
	switch m {
	case "accounts":
		if _, u := withPassword(email); u != nil {
			return 400, "EMAIL_EXISTS"
		}
		return 200, map[string]any{"localId": add(&user{email: strings.ToLower(email), password: password, changed: time.Now()})}
	case "accounts:signInWithPassword":
		id, u := withPassword(email)
		if u == nil || u.password != password {
			return 400, "INVALID_LOGIN_CREDENTIALS"
		}
		return 200, map[string]any{"localId": id}
	case "accounts:signInWithIdp":
		form, _ := url.ParseQuery(postBody)
		var claims jwt.MapClaims
		// Signed by the provider or refused, as Google does it. Its emulator takes any.
		if _, err := jwt.ParseWithClaims(form.Get("id_token"), &claims, func(*jwt.Token) (any, error) {
			return &g.Providers.Key.PublicKey, nil
		}, jwt.WithValidMethods([]string{jwt.SigningMethodRS256.Alg()})); err != nil {
			return 400, "INVALID_IDP_RESPONSE"
		}
		sub, _ := claims["sub"].(string)
		address, _ := claims["email"].(string)
		provider := form.Get("providerId")
		if provider == "apple.com" {
			if g.spent[form.Get("id_token")] {
				return 400, "MISSING_OR_INVALID_NONCE : Duplicate credential received. Please try again with a new credential."
			}
			g.spent[form.Get("id_token")] = true
		}
		for id, u := range g.users {
			if u.provider == provider && u.subject == sub {
				return 200, map[string]any{"localId": id}
			}
		}
		return 200, map[string]any{"localId": add(&user{theirs: address, provider: provider, subject: sub}), "isNewUser": true}
	case "accounts:sendOobCode":
		_, u := withPassword(email)
		if u != nil {
			g.next++
			g.codes["code-"+strconv.Itoa(g.next)] = u.email
		}
		switch {
		case !link:
			return 200, map[string]any{}
		case u == nil:
			return 400, "EMAIL_NOT_FOUND"
		}
		// As Google's: its own page, and the key that is in every one of its links.
		return 200, map[string]any{"oobLink": "https://" + Project + ".firebaseapp.com/__/auth/action?apiKey=the-public-key&mode=resetPassword&oobCode=code-" + strconv.Itoa(g.next) + "&lang=en"}
	case "accounts:resetPassword":
		to, ok := g.codes[code]
		_, u := withPassword(to)
		if !ok || u == nil {
			return 400, "INVALID_OOB_CODE"
		}
		if newPassword != "" {
			u.password, u.changed = newPassword, time.Now()
			delete(g.codes, code)
		}
		return 200, map[string]any{"email": u.email, "requestType": "PASSWORD_RESET"}
	case "accounts:update":
		u := g.users[id]
		if u == nil {
			return 400, "USER_NOT_FOUND"
		}
		if email != "" {
			if other, o := withPassword(email); o != nil && other != id {
				return 400, "EMAIL_EXISTS"
			}
			u.email = strings.ToLower(email)
		}
		if password != "" {
			u.password, u.changed = password, time.Now()
		}
		return 200, map[string]any{"localId": id}
	case "accounts:delete":
		if g.users[id] == nil {
			return 400, "USER_NOT_FOUND"
		}
		delete(g.users, id)
		return 200, map[string]any{}
	case "accounts:lookup":
		found := []any{}
		emails, _ := asked.([]any)
		wanted, _ := ids.([]any)
		for id, u := range g.users {
			named := u.email != "" && slices.ContainsFunc(emails, func(a any) bool { s, _ := a.(string); return accounts.Key(u.email) == accounts.Key(s) })
			if !named && !slices.Contains(wanted, any(id)) {
				continue
			}
			p := map[string]any{"providerId": u.provider, "rawId": u.subject, "email": u.theirs}
			if u.password != "" {
				p = map[string]any{"providerId": "password", "rawId": u.email, "email": u.email}
			}
			one := map[string]any{"localId": id, "providerUserInfo": []any{p}, "passwordUpdatedAt": u.changed.UnixMilli()}
			if u.email != "" {
				one["email"] = u.email
			}
			found = append(found, one)
		}
		return 200, map[string]any{"users": found}
	}
	return 404, "NOT_FOUND"
}

// refuse is an answer in the shape of Google's refusals, which are not this server's.
func refuse(r *http.Request, status int, code string) (*http.Response, error) {
	var v struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	v.Error.Message = code
	return answer(r, status, v)
}

func answer(r *http.Request, status int, v any) (*http.Response, error) {
	b, _ := json.Marshal(v)
	return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(string(b))), Request: r}, nil
}
