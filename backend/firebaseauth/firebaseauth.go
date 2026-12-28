// Package firebaseauth asks Google's Identity Toolkit, the API behind Firebase Authentication, to keep the
// passwords of a server with ACCOUNT_LOGIN=firebase: it makes, checks and removes Google's users and sends
// the mail that sets a new password. Accounts, sessions and limits stay the server's.
// docs/guides/demo-and-registration.md names the pages of Google it follows.
//
// Every call goes with the token of the service the program runs as, so that no API key is needed: the one
// Google puts into its mails can then be closed to Identity Toolkit (cloudrun/RUNBOOK.md). Where Google
// takes a signed-in call only with a key, FIREBASE_API_KEY names one that is in no mail and no app.
// Its errors hold no password, token, key or address.
package firebaseauth

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// answerTime is how long one call to Google may take, the one for its token too.
const answerTime = 5 * time.Second

var (
	// ErrEmailExists means a user of Google's has the address already.
	ErrEmailExists = errors.New("firebaseauth: the address has a user")
	// ErrCredentials means the address and the password do not go together. Google does not say which.
	ErrCredentials = errors.New("firebaseauth: wrong address or password")
	// ErrBlocked means Google takes no more tries for now, from this server or for this address.
	ErrBlocked = errors.New("firebaseauth: Google refuses for now")
	// ErrTooMany is the ErrBlocked of too many wrong passwords: Google locks the address for a while.
	ErrTooMany = fmt.Errorf("%w: too many tries", ErrBlocked)
	// ErrEmail means Google does not take the address.
	ErrEmail = errors.New("firebaseauth: Google does not take the address")
	// ErrNotDone comes with an error when Google surely did not do what was asked: the request never
	// reached it, or it refused. Without it nobody knows.
	ErrNotDone = errors.New("firebaseauth: not done")
	// ErrCode means the code from the mail does not work, or no longer.
	ErrCode = errors.New("firebaseauth: the code does not work")
	// ErrWeak means the password is not one that Google takes.
	ErrWeak = errors.New("firebaseauth: Google refuses the password")
	// ErrToken means Google does not take the token of Apple or Google.
	ErrToken = errors.New("firebaseauth: Google refuses the token")
	// ErrNoUser means there is no such user.
	ErrNoUser = errors.New("firebaseauth: no such user")
	// ErrUnreachable means nothing is known: no answer, or one that says Google or our settings failed.
	ErrUnreachable = errors.New("firebaseauth: Google cannot be asked")
)

// Config is the project. Emulator is the host and port of Google's Auth emulator, "" for Google itself.
type Config struct {
	Project, APIKey, Emulator string
}

// Client talks to Google.
type Client struct {
	c    Config
	http *http.Client

	mu      sync.Mutex
	token   string
	expires time.Time
}

// New is a client that reaches Google through via, nil for the network.
func New(c Config, via http.RoundTripper) *Client {
	return &Client{c: c, http: &http.Client{Transport: via, Timeout: answerTime,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

// Create makes a user with a password and gives its id. It is asked as the owner of the project: asked with
// the API key, Google takes 100 new users an hour from one address, and all of ours come from one.
func (f *Client) Create(ctx context.Context, email, password string) (string, error) {
	var got struct {
		ID string `json:"localId"`
	}
	err := f.asOwner(ctx, "accounts", map[string]any{"email": email, "password": password}, &got)
	return got.ID, one(got.ID, err)
}

// SignIn gives the id of the user with this address and password.
func (f *Client) SignIn(ctx context.Context, email, password string) (string, error) {
	var got struct {
		ID string `json:"localId"`
	}
	err := f.asApp(ctx, "accounts:signInWithPassword", "", map[string]any{"email": email, "password": password, "returnSecureToken": true}, &got)
	return got.ID, one(got.ID, err)
}

// SignInIDP gives the id of the user that a token of Apple or Google belongs to, and makes the user the
// first time: created says so. provider is "apple" or "google", nonce is what the app gave the provider the
// hash of.
func (f *Client) SignInIDP(ctx context.Context, provider, idToken, nonce string) (id string, created bool, err error) {
	var got struct {
		ID           string `json:"localId"`
		New          bool   `json:"isNewUser"`
		Confirmation bool   `json:"needConfirmation"`
	}
	body := url.Values{"id_token": {idToken}, "providerId": {provider + ".com"}, "nonce": {nonce}}
	err = f.asApp(ctx, "accounts:signInWithIdp", "", map[string]any{
		"postBody": body.Encode(), "requestUri": "http://localhost", "returnSecureToken": true,
	}, &got)
	// needConfirmation: the project is not set to allow several accounts for one address.
	if err == nil && got.Confirmation {
		return "", false, fmt.Errorf("%w: the project must allow multiple accounts for each identity provider", ErrUnreachable)
	}
	return got.ID, got.New, one(got.ID, err)
}

// SendReset has Google mail the link for a new password, in the given language if it has it. from is the
// address of whoever asked, which Google wants with this. Google says nothing about whether there is a user.
func (f *Client) SendReset(ctx context.Context, email, language, from string) error {
	body := map[string]any{"requestType": "PASSWORD_RESET", "email": email}
	var err error
	if f.c.APIKey != "" {
		err = f.asApp(ctx, "accounts:sendOobCode", language, body, nil)
	} else {
		body["userIp"] = from
		h := http.Header{}
		if language != "" {
			h.Set("X-Firebase-Locale", language)
		}
		err = f.withToken(ctx, "/v1/projects/"+url.PathEscape(f.c.Project)+"/accounts:sendOobCode", "accounts:sendOobCode", h, body, nil)
	}
	if errors.Is(err, ErrCredentials) { // EMAIL_NOT_FOUND, where enumeration protection is off
		return nil
	}
	return err
}

// ResetCode has Google make the code for a new password and mail nothing: whoever calls mails a link of
// their own. Only the code is taken from Google's answer, whose link has Google's address and key in it.
// ErrCredentials means that Google has no user with the address.
func (f *Client) ResetCode(ctx context.Context, email, from string) (string, error) {
	var got struct {
		Link string `json:"oobLink"`
	}
	// As the owner of the project, whatever the key: nobody else is given the link.
	err := f.asOwner(ctx, "accounts:sendOobCode", map[string]any{
		"requestType": "PASSWORD_RESET", "email": email, "userIp": from, "returnOobLink": true,
	}, &got)
	if err != nil {
		return "", err
	}
	// Neither error says what was in the link.
	link, err := url.Parse(got.Link)
	if err != nil || link.Query().Get("oobCode") == "" {
		return "", fmt.Errorf("%w: a link without a code", ErrUnreachable)
	}
	return link.Query().Get("oobCode"), nil
}

// CheckCode gives the address a code from the mail was sent to, and leaves the code as it is.
func (f *Client) CheckCode(ctx context.Context, code string) (string, error) {
	var got struct {
		Email string `json:"email"`
		Type  string `json:"requestType"`
	}
	err := f.asApp(ctx, "accounts:resetPassword", "", map[string]any{"oobCode": code}, &got)
	if err == nil && (got.Type != "PASSWORD_RESET" || got.Email == "") {
		return "", ErrCode
	}
	return got.Email, err
}

// UseCode sets the new password. The code is then used up.
func (f *Client) UseCode(ctx context.Context, code, password string) error {
	return f.asApp(ctx, "accounts:resetPassword", "", map[string]any{"oobCode": code, "newPassword": password}, nil)
}

// SetPassword and SetEmail change a user without its password.
func (f *Client) SetPassword(ctx context.Context, id, password string) error {
	return f.asOwner(ctx, "accounts:update", map[string]any{"localId": id, "password": password}, nil)
}

func (f *Client) SetEmail(ctx context.Context, id, email string) error {
	return f.asOwner(ctx, "accounts:update", map[string]any{"localId": id, "email": email}, nil)
}

// User is what Google holds about one of its users.
type User struct {
	// Email is "" for a user of Apple's or Google's where the project allows several accounts for one address:
	// the address is then only the provider's, and nothing finds the user by it.
	ID, Email string
	// Password says that the user signs in with the address and a password. Otherwise Provider ("google.com",
	// "apple.com") and Subject say who it is there.
	Password          bool
	Provider, Subject string
	// PasswordChanged is when the password was last set, by whom ever.
	PasswordChanged time.Time
}

// User is the user with an id, and false if there is none.
func (f *Client) User(ctx context.Context, id string) (User, bool, error) {
	all, err := f.lookup(ctx, "localId", id)
	for _, u := range all {
		if u.ID == id {
			return u, true, nil
		}
	}
	return User{}, false, err
}

// PasswordUsers are the ids of the users that sign in with this address and a password.
func (f *Client) PasswordUsers(ctx context.Context, email string) ([]string, error) {
	all, err := f.lookup(ctx, "email", email)
	var ids []string
	for _, u := range all {
		if u.Password {
			ids = append(ids, u.ID)
		}
	}
	return ids, err
}

func (f *Client) lookup(ctx context.Context, by, value string) ([]User, error) {
	var got struct {
		Users []struct {
			ID        string  `json:"localId"`
			Email     string  `json:"email"`
			Changed   float64 `json:"passwordUpdatedAt"`
			Providers []struct {
				ID    string `json:"providerId"`
				RawID string `json:"rawId"`
			} `json:"providerUserInfo"`
		} `json:"users"`
	}
	if err := f.asOwner(ctx, "accounts:lookup", map[string]any{by: []string{value}}, &got); err != nil {
		return nil, err
	}
	var all []User
	for _, g := range got.Users {
		u := User{ID: g.ID, Email: g.Email}
		if g.Changed > 0 {
			u.PasswordChanged = time.UnixMilli(int64(g.Changed))
		}
		for _, p := range g.Providers {
			if p.ID == "password" {
				u.Password = true
			} else {
				u.Provider, u.Subject = p.ID, p.RawID
			}
		}
		all = append(all, u)
	}
	return all, nil
}

// Delete removes a user. One that is gone is not an error.
func (f *Client) Delete(ctx context.Context, id string) error {
	err := f.asOwner(ctx, "accounts:delete", map[string]any{"localId": id}, nil)
	if errors.Is(err, ErrNoUser) {
		return nil
	}
	return err
}

// one holds an answer without an id to be none.
func one(id string, err error) error {
	if err == nil && id == "" {
		return fmt.Errorf("%w: an answer without a user", ErrUnreachable)
	}
	return err
}

func (f *Client) base(host string) string {
	if f.c.Emulator != "" {
		return "http://" + f.c.Emulator + "/" + host
	}
	return "https://" + host
}

// asApp calls a method that Google's own apps call: with the service's token, or with the key of
// FIREBASE_API_KEY, which travels in a header so that no error can print it.
func (f *Client) asApp(ctx context.Context, method, language string, body, into any) error {
	h := http.Header{}
	if language != "" {
		h.Set("X-Firebase-Locale", language)
	}
	if f.c.APIKey == "" {
		return f.withToken(ctx, "/v1/"+method, method, h, body, into)
	}
	h.Set("X-Goog-Api-Key", f.c.APIKey)
	return f.call(ctx, "/v1/"+method, method, h, body, into)
}

// asOwner calls a method of the project with the token of the service.
func (f *Client) asOwner(ctx context.Context, method string, body, into any) error {
	return f.withToken(ctx, "/v1/projects/"+url.PathEscape(f.c.Project)+"/"+method, method, http.Header{}, body, into)
}

func (f *Client) withToken(ctx context.Context, path, method string, h http.Header, body, into any) error {
	token, err := f.ownerToken(ctx)
	if err != nil {
		return notDone{err}
	}
	h.Set("Authorization", "Bearer "+token)
	return f.call(ctx, path, method, h, body, into)
}

func (f *Client) call(ctx context.Context, path, method string, h http.Header, body, into any) error {
	sent, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, f.base("identitytoolkit.googleapis.com")+path, bytes.NewReader(sent))
	if err != nil {
		return err
	}
	req.Header = h
	req.Header.Set("Content-Type", "application/json")
	status, answer, err := f.do(req)
	if err != nil {
		failed := fmt.Errorf("%w: %s: %w", ErrUnreachable, method, err)
		var dial *net.OpError
		if errors.As(err, &dial) && dial.Op == "dial" {
			return notDone{failed}
		}
		return failed
	}
	if status != http.StatusOK {
		if refused := refusal(method, status, answer); status >= http.StatusInternalServerError {
			return refused
		} else {
			return notDone{refused}
		}
	}
	if into != nil && json.Unmarshal(answer, into) != nil {
		return fmt.Errorf("%w: %s did not answer in JSON", ErrUnreachable, method)
	}
	return nil
}

func (f *Client) do(req *http.Request) (int, []byte, error) {
	res, err := f.http.Do(req)
	if err != nil {
		var u *url.Error
		if errors.As(err, &u) { // its message holds the whole address that was asked
			err = u.Err
		}
		return 0, nil, err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	return res.StatusCode, b, err
}

// notDone is an error that is also ErrNotDone, with the words of the first.
type notDone struct{ error }

func (n notDone) Unwrap() []error { return []error{n.error, ErrNotDone} }

// refusals are Google's words for what a person can cause. Every other one is our settings or Google failing.
var refusals = map[string]error{
	"EMAIL_EXISTS": ErrEmailExists, "DUPLICATE_EMAIL": ErrEmailExists,
	"INVALID_LOGIN_CREDENTIALS": ErrCredentials, "EMAIL_NOT_FOUND": ErrCredentials, "INVALID_PASSWORD": ErrCredentials,
	"USER_DISABLED":               ErrCredentials,
	"INVALID_EMAIL":               ErrEmail,
	"TOO_MANY_ATTEMPTS_TRY_LATER": ErrTooMany, "RESET_PASSWORD_EXCEED_LIMIT": ErrBlocked, "QUOTA_EXCEEDED": ErrBlocked,
	"EXPIRED_OOB_CODE": ErrCode, "INVALID_OOB_CODE": ErrCode,
	"WEAK_PASSWORD": ErrWeak, "PASSWORD_DOES_NOT_MEET_REQUIREMENTS": ErrWeak,
	"INVALID_IDP_RESPONSE": ErrToken, "INVALID_ID_TOKEN": ErrToken, "MISSING_OR_INVALID_NONCE": ErrToken,
	"USER_NOT_FOUND": ErrNoUser,
}

// refusal reads "CODE : a sentence". Only the code is kept: the sentence may repeat what was sent.
func refusal(method string, status int, answer []byte) error {
	var got struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	_ = json.Unmarshal(answer, &got)
	code, _, _ := strings.Cut(got.Error.Message, ":")
	code = strings.TrimSpace(code)
	known, ok := refusals[code]
	if !ok {
		known = ErrUnreachable
		// Anything else than one of Google's codes is not for a log.
		if strings.ContainsAny(code, " @") || len(code) > 60 {
			code = ""
		}
	}
	return fmt.Errorf("%w: %s answered %d %s", known, method, status, code)
}

// ownerToken is the access token of the service the program runs as, which Google's platform hands out to
// the program itself. The emulator takes "owner".
func (f *Client) ownerToken(ctx context.Context) (string, error) {
	if f.c.Emulator != "" {
		return "owner", nil
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if time.Now().Before(f.expires) {
		return f.token, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Metadata-Flavor", "Google")
	status, answer, err := f.do(req)
	var got struct {
		Token   string `json:"access_token"`
		Seconds int    `json:"expires_in"`
	}
	if err != nil || status != http.StatusOK || json.Unmarshal(answer, &got) != nil || got.Token == "" {
		return "", fmt.Errorf("%w: no token for the service (status %d)", ErrUnreachable, status)
	}
	// Given up a minute early, so that one is never used in its last moment.
	f.token, f.expires = got.Token, time.Now().Add(time.Duration(got.Seconds)*time.Second-time.Minute)
	return f.token, nil
}
