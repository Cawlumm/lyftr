package controllers

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/textproto"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/mail"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

type sentMail struct{ to, subject, body string }

// postbox is a mail server that never leaves the test.
type postbox struct {
	mu   sync.Mutex
	sent []sentMail
	fail error
}

func (p *postbox) Send(_ context.Context, to, subject, body string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.fail != nil {
		return p.fail
	}
	p.sent = append(p.sent, sentMail{to, subject, body})
	return nil
}

var codeInMail = regexp.MustCompile(`\b[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}\b`)

// code is the one in the newest mail, "" if that has none.
func (p *postbox) code() string {
	return codeInMail.FindString(p.sent[len(p.sent)-1].body)
}

func setupReset(t *testing.T) *postbox {
	t.Helper()
	setupTestDB(t)
	db.DB.SetMaxOpenConns(1) // as in production: tries at once wait for each other
	config.C.JWTSecret = "test-secret-test-secret-test-secret-1"
	config.C.Mail = mail.Config{Host: "mail.invalid", Port: "587", From: "a@example.com", Security: mail.StartTLS}
	config.C.MailDailyLimit = 200
	box := &postbox{}
	th = NewHandler(th.s)
	th.reset.mailer, th.reset.wait = box, 0
	hash, _ := utils.HashPassword("old password")
	if _, err := db.DB.Exec(`INSERT INTO users (id, email, password_hash) VALUES (7, 'Person@example.com', ?)`, hash); err != nil {
		t.Fatal(err)
	}
	return box
}

const home, elsewhere = "192.0.2.1", "198.51.100."

// ask sends the request at a moment and waits for the mail.
func ask(t *testing.T, email string, now time.Time) (int, string) {
	t.Helper()
	return askFrom(t, home, email, now)
}

func askFrom(t *testing.T, ip, email string, now time.Time) (int, string) {
	t.Helper()
	th.now = func() time.Time { return now }
	defer func() { th.now = time.Now }()
	c, w := newContext(0, "POST", "/x", map[string]string{"email": email})
	c.Request.RemoteAddr = net.JoinHostPort(ip, "1234")
	th.ForgotPassword(c)
	th.FinishMail()
	return w.Code, w.Body.String()
}

func reset(email, code, password string) (int, string) {
	c, w := newContext(0, "POST", "/x", map[string]string{"email": email, "code": code, "new_password": password})
	th.ResetPassword(c)
	return w.Code, w.Body.String()
}

func passwordIs(t *testing.T, want string) bool {
	t.Helper()
	u, err := th.s.User.GetByID(7)
	if err != nil {
		t.Fatal(err)
	}
	return utils.CheckPassword(want, u.Password)
}

const wrongCode = "00000-00000"

func TestResetByMail(t *testing.T) {
	box := setupReset(t)
	if code, _ := ask(t, "person@EXAMPLE.com", time.Now()); code != 200 {
		t.Fatal(code)
	}
	if len(box.sent) != 1 || box.sent[0].to != "Person@example.com" || box.code() == "" {
		t.Fatalf("sent %+v", box.sent)
	}
	var stored string
	if err := db.DB.QueryRow(`SELECT code_hash FROM reset_codes WHERE user_id = 7`).Scan(&stored); err != nil || strings.Contains(stored, box.code()[:5]) || len(stored) != 64 {
		t.Fatalf("stored %q %v", stored, err)
	}
	if code, body := reset("person@example.com", " "+strings.ToLower(strings.ReplaceAll(box.code(), "-", " "))+" ", "new password"); code != 200 || strings.Contains(body, "token") {
		t.Fatal(code, body)
	}
	if !passwordIs(t, "new password") {
		t.Fatal("the password did not change")
	}
	if v, _ := th.s.User.TokenVersion(7); v != 2 {
		t.Fatalf("other sessions go on: token version %d", v)
	}
	if code, _ := reset("person@example.com", box.code(), "third password"); code != 400 || !passwordIs(t, "new password") {
		t.Fatal("the code worked twice")
	}
}

// Everything somebody without the mailbox can see is the same with and without an account.
func TestNoAnswerTellsWhetherAnAddressHasAnAccount(t *testing.T) {
	box := setupReset(t)
	for range 4 {
		c1, b1 := ask(t, "person@example.com", time.Now())
		c2, b2 := ask(t, "nobody@example.com", time.Now())
		if c1 != c2 || b1 != b2 {
			t.Fatalf("asked: %d %s, without an account %d %s", c1, b1, c2, b2)
		}
	}
	if len(box.sent) != 2 {
		t.Fatalf("%d mails, want 2 and none to an address without an account", len(box.sent))
	}
	for n := range 8 {
		start := time.Now()
		c1, b1 := reset("person@example.com", wrongCode, "new password")
		mid := time.Now()
		c2, b2 := reset("nobody@example.com", wrongCode, "new password")
		if c1 != 400 || c1 != c2 || b1 != b2 {
			t.Fatalf("try %d: %d %s, without an account %d %s", n, c1, b1, c2, b2)
		}
		if a, b := mid.Sub(start), time.Since(mid); a < resetFloor || b < resetFloor {
			t.Fatalf("a refusal took %v, without an account %v", a, b)
		}
	}
}

func TestACodeRunsOut(t *testing.T) {
	box := setupReset(t)
	ask(t, "person@example.com", time.Now().Add(-16*time.Minute))
	if code, _ := reset("person@example.com", box.code(), "new password"); code != 400 {
		t.Fatal("a code of 16 minutes ago worked")
	}
	ask(t, "person@example.com", time.Now())
	if code, body := reset("person@example.com", box.code(), "new password"); code != 200 {
		t.Fatal(code, body)
	}
}

// Whoever knows an address can ask for codes and try wrong ones. Neither may cost the owner theirs.
func TestAStrangerCannotKeepTheOwnerFromAReset(t *testing.T) {
	box := setupReset(t)
	now := time.Now()
	ask(t, "person@example.com", now)
	owners := box.code()
	for n := range 30 {
		if code, _ := askFrom(t, elsewhere+strconv.Itoa(n), "person@example.com", now); code != 200 {
			t.Fatal(code)
		}
	}
	if n := len(box.sent); n > 5 {
		t.Fatalf("%d mails filled the mailbox", n)
	}
	for range 3 {
		reset("person@example.com", wrongCode, "new password")
	}
	if code, body := ask(t, "person@example.com", now); code != 200 {
		t.Fatalf("the owner asks again: %d %s", code, body)
	}
	if code, body := reset("person@example.com", owners, "new password"); code != 200 {
		t.Fatal(code, body)
	}
}

// Where the person has signed in before, what strangers used up elsewhere does not count.
func TestAKnownPlaceGetsItsMail(t *testing.T) {
	box := setupReset(t)
	now := time.Now()
	signIn := func(ip, password string) int {
		c, w := newContext(0, "POST", "/x", map[string]string{"email": "PERSON@example.com", "password": password})
		c.Request.RemoteAddr = net.JoinHostPort(ip, "1234")
		th.Login(c)
		return w.Code
	}
	if code := signIn("2001:db8:1:2::1", "old password"); code != 200 {
		t.Fatal(code)
	}
	for n := range 30 {
		askFrom(t, elsewhere+strconv.Itoa(n), "person@example.com", now)
		signIn(elsewhere+strconv.Itoa(n), "wrong password")
	}
	before := len(box.sent)
	askFrom(t, "2001:db8:1:2::ffff", "person@example.com", now) // another address of the same connection
	if len(box.sent) != before+1 {
		t.Fatal("no mail to a known place")
	}
	if code := signIn("2001:db8:1:2::2", "old password"); code != 200 {
		t.Fatalf("sign-in from a known place = %d", code)
	}
	if code := signIn("2001:db8:9:9::2", "old password"); code != 429 {
		t.Fatalf("the ceiling for all other places = %d", code)
	}
}

// Known means for 30 days from the last time, also for a phone that stays signed in and never signs in again.
func TestAPlaceStaysKnownWhileItIsUsed(t *testing.T) {
	setupReset(t)
	start := time.Now()
	defer func() { th.now = time.Now }()
	at := func(days int) *gin.Context {
		th.now = func() time.Time { return start.Add(time.Duration(days) * 24 * time.Hour) }
		c, _ := newContext(0, "POST", "/x", nil)
		c.Request.RemoteAddr = home + ":1"
		return c
	}
	for _, day := range []int{0, 1, 29, 57} {
		th.remember(at(day), "person@example.com")
	}
	if !th.known(at(86), "PERSON@example.com") || th.known(at(88), "person@example.com") {
		t.Fatal("not known for 30 days from the last time")
	}
}

// A place where the owner has just used a code from the mail is theirs.
func TestAResetMakesThePlaceKnown(t *testing.T) {
	box := setupReset(t)
	ask(t, "person@example.com", time.Now())
	reset("person@example.com", wrongCode, "new password")
	c, _ := newContext(0, "POST", "/x", nil)
	if th.known(c, "person@example.com") {
		t.Fatal("known after a wrong code")
	}
	if code, _ := reset("person@example.com", box.code(), "new password"); code != 200 || !th.known(c, "person@example.com") {
		t.Fatal("not known", code)
	}
}

// Somebody with a whole /48 has 65,536 places.
func TestOneNetworkCannotUseUpTheMailOfTheDay(t *testing.T) {
	box := setupReset(t)
	for n := range 40 {
		email := fmt.Sprintf("p%d@example.com", n)
		if _, err := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES (?, 'x')`, email); err != nil {
			t.Fatal(err)
		}
		askFrom(t, fmt.Sprintf("2001:db8:1:%x::1", n), email, time.Now())
	}
	if n := len(box.sent); n != 20 {
		t.Fatalf("%d mails for one network", n)
	}
}

func TestOnePlaceCannotUseUpTheMailOfTheDay(t *testing.T) {
	box := setupReset(t)
	for n := range 40 {
		email := fmt.Sprintf("p%d@example.com", n)
		if _, err := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES (?, 'x')`, email); err != nil {
			t.Fatal(err)
		}
		if code, _ := askFrom(t, fmt.Sprintf("2001:db8:1:2::%x", n), email, time.Now()); code != 200 {
			t.Fatal(code)
		}
	}
	if n := len(box.sent); n > 10 {
		t.Fatalf("%d mails for one place", n)
	}
}

// What surely was not sent does not count; what may have been does.
func TestAMailThatDidNotGoOutIsGivenBack(t *testing.T) {
	for name, c := range map[string]struct {
		fail error
		back bool
	}{
		"refused":     {fmt.Errorf("rcpt: %w", &textproto.Error{Code: 451, Msg: "later"}), true},
		"unreachable": {&net.OpError{Op: "dial", Err: errors.New("refused")}, true},
		"timed out":   {&net.OpError{Op: "read", Err: os.ErrDeadlineExceeded}, false},
	} {
		t.Run(name, func(t *testing.T) {
			box := setupReset(t)
			box.fail = c.fail
			for n := range 9 {
				askFrom(t, elsewhere+strconv.Itoa(n), "person@example.com", time.Now())
			}
			box.fail = nil
			askFrom(t, elsewhere+"99", "person@example.com", time.Now())
			if got := len(box.sent) == 1; got != c.back {
				t.Fatalf("mail afterwards: %v, want %v", got, c.back)
			}
		})
	}
}

// The mail is on its way while the caller waits; hanging up must not let the server go to sleep.
func TestAnswerIsNotCutShortByTheCaller(t *testing.T) {
	setupReset(t)
	th.reset.wait = 150 * time.Millisecond
	c, _ := newContext(0, "POST", "/x", map[string]string{"email": "person@example.com"})
	gone, cancel := context.WithCancel(t.Context())
	cancel()
	c.Request = c.Request.WithContext(gone)
	start := time.Now()
	th.ForgotPassword(c)
	th.FinishMail()
	if took := time.Since(start); took < th.reset.wait {
		t.Fatal(took)
	}
}

// Only an address with an account gets as far as looking a code up, so failing there must not show.
func TestAFailingLookupIsARefusal(t *testing.T) {
	setupReset(t)
	if _, err := db.DB.Exec(`DROP TABLE reset_codes`); err != nil {
		t.Fatal(err)
	}
	c1, b1 := reset("person@example.com", wrongCode, "new password")
	c2, b2 := reset("nobody@example.com", wrongCode, "new password")
	if c1 != 400 || c1 != c2 || b1 != b2 {
		t.Fatalf("%d %s, without an account %d %s", c1, b1, c2, b2)
	}
}

// A code belongs to the address and the password it was made for.
func TestACodeIsVoidWhenTheAccountChanges(t *testing.T) {
	for name, change := range map[string]string{
		"address":  `UPDATE users SET email = 'moved@example.com'`,
		"password": `UPDATE users SET password_hash = 'changed'`,
	} {
		t.Run(name, func(t *testing.T) {
			box := setupReset(t)
			ask(t, "person@example.com", time.Now())
			if _, err := db.DB.Exec(change); err != nil {
				t.Fatal(err)
			}
			for _, email := range []string{"person@example.com", "moved@example.com"} {
				if code, _ := reset(email, box.code(), "new password"); code != 400 {
					t.Errorf("%s: the code still worked", email)
				}
			}
		})
	}
}

func TestACodeIsTheAccountsOwn(t *testing.T) {
	box := setupReset(t)
	if _, err := db.DB.Exec(`INSERT INTO users (id, email, password_hash) VALUES (8, 'other@example.com', 'x')`); err != nil {
		t.Fatal(err)
	}
	ask(t, "other@example.com", time.Now())
	theirs := box.code()
	ask(t, "person@example.com", time.Now())
	if code, _ := reset("person@example.com", theirs, "new password"); code != 400 || !passwordIs(t, "old password") {
		t.Fatal("another account's code worked")
	}
}

func TestAPasswordThatCannotBeStoredSpendsNoTry(t *testing.T) {
	box := setupReset(t)
	ask(t, "person@example.com", time.Now())
	for range 6 {
		if code, _ := reset("person@example.com", box.code(), "short"); code != 422 {
			t.Fatal(code)
		}
		if code, _ := reset("person@example.com", box.code(), strings.Repeat("ü", 40)); code != 400 {
			t.Fatal(code)
		}
	}
	if code, body := reset("person@example.com", box.code(), "new password"); code != 200 {
		t.Fatal(code, body)
	}
}

func TestTheDemoAccountCannotBeReset(t *testing.T) {
	box := setupReset(t)
	config.C.DemoMode = true
	if _, err := db.DB.Exec(`UPDATE users SET email = ?`, config.DemoEmail); err != nil {
		t.Fatal(err)
	}
	if code, _ := ask(t, config.DemoEmail, time.Now()); code != 200 || len(box.sent) != 0 {
		t.Fatal(code, box.sent)
	}
	if code, _ := reset(config.DemoEmail, wrongCode, "new password"); code != 400 {
		t.Fatal(code)
	}
}

func TestMailHasADailyLimit(t *testing.T) {
	box := setupReset(t)
	config.C.MailDailyLimit = 4 // half of it at once, half over the day
	th = NewHandler(th.s)
	th.reset.mailer, th.reset.wait = box, 0
	ask(t, "person@example.com", time.Now())
	ask(t, "nobody@example.com", time.Now()) // spends none
	ask(t, "person@example.com", time.Now())
	if err := th.sendCode(t.Context(), "person@example.com", home, home, false); err == nil || strings.Contains(err.Error(), "@") || len(box.sent) != 2 {
		t.Fatalf("a third mail: %v, %d sent", err, len(box.sent))
	}
}

// slowBox takes a while for each mail, or fails after it.
type slowBox struct {
	postbox
	takes time.Duration
}

func (b *slowBox) Send(ctx context.Context, to, subject, body string) error {
	time.Sleep(b.takes)
	return b.postbox.Send(ctx, to, subject, body)
}

// The answer takes as long as it takes, not as long as the mail does.
func TestTheTimeToAnswerDoesNotTellWhetherAMailWasSent(t *testing.T) {
	setupReset(t)
	th.reset.wait = 200 * time.Millisecond
	for name, box := range map[string]*slowBox{
		"slower than the answer": {takes: 600 * time.Millisecond},
		"it fails at once":       {postbox: postbox{fail: errors.New("down")}},
	} {
		th.reset.mailer = box
		for _, email := range []string{"person@example.com", "nobody@example.com"} {
			c, w := newContext(0, "POST", "/x", map[string]string{"email": email})
			start := time.Now()
			th.ForgotPassword(c)
			if took := time.Since(start); w.Code != 200 || took < th.reset.wait || took > 500*time.Millisecond {
				t.Errorf("%s, %s: %d after %v", name, email, w.Code, took)
			}
		}
		th.FinishMail()
		if box.fail == nil && len(box.sent) != 1 {
			t.Errorf("%s: %d mails", name, len(box.sent))
		}
	}
}

func TestAnAccountGetsFewMailsADay(t *testing.T) {
	box := setupReset(t)
	for range 10 {
		_ = th.sendCode(t.Context(), "person@example.com", home, home, false)
	}
	if n := len(box.sent); n < 2 || n > 5 {
		t.Fatalf("%d mails at once", n)
	}
}

func TestAMailServersAnswerIsNotLogged(t *testing.T) {
	box := setupReset(t)
	box.fail = fmt.Errorf("rcpt: %w", &textproto.Error{Code: 550, Msg: "<person@example.com>: rejected"})
	err := th.sendCode(t.Context(), "person@example.com", home, home, false)
	if err == nil || strings.Contains(err.Error(), "@") || !strings.Contains(err.Error(), "550") {
		t.Fatal(err)
	}
}

func TestAPasswordChangedWhileACodeIsTriedStands(t *testing.T) {
	box := setupReset(t)
	ask(t, "person@example.com", time.Now())
	was, err := th.s.User.GetByID(7)
	if err != nil {
		t.Fatal(err)
	}
	code := resetHash(was, readCode(box.code()))
	if ok, err := th.s.Reset.Works(7, code, time.Now()); err != nil || !ok {
		t.Fatal(ok, err)
	}
	if _, err := db.DB.Exec(`UPDATE users SET password_hash = 'changed'`); err != nil {
		t.Fatal(err)
	}
	if err := th.s.Reset.Complete(was, code, "from the code", time.Now()); !errors.Is(err, accounts.ErrNoReset) {
		t.Fatal(err)
	}
	if u, _ := th.s.User.GetByID(7); u.Password != "changed" {
		t.Fatal(u.Password)
	}
}
