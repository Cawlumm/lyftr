package controllers

import (
	"context"
	"errors"
	"fmt"
	"net/textproto"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/mail"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
)

type sentMail struct{ to, subject, body string }

// postbox is a mail server that never leaves the test.
type postbox struct {
	mu   sync.Mutex
	sent []sentMail
	fail error
}

func (p *postbox) Send(to, subject, body string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.fail != nil {
		return p.fail
	}
	p.sent = append(p.sent, sentMail{to, subject, body})
	return nil
}

var sixDigits = regexp.MustCompile(`\b\d{6}\b`)

// code is the one in the newest mail, "" if that has none.
func (p *postbox) code() string {
	return sixDigits.FindString(p.sent[len(p.sent)-1].body)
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
	th.reset.mailer = box
	hash, _ := utils.HashPassword("old password")
	if _, err := db.DB.Exec(`INSERT INTO users (id, email, password_hash) VALUES (7, 'Person@example.com', ?)`, hash); err != nil {
		t.Fatal(err)
	}
	return box
}

// ask sends the request and then does what RunMail would.
func ask(t *testing.T, email string, now time.Time) (int, string) {
	t.Helper()
	c, w := newContext(0, "POST", "/x", map[string]string{"email": email})
	th.ForgotPassword(c)
	if len(th.reset.line) > 0 {
		if err := th.sendCode(<-th.reset.line, now); err != nil {
			t.Fatal(err)
		}
	}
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

func wrong(code string) string {
	if code == "000000" {
		return "000001"
	}
	return "000000"
}

func TestResetByMail(t *testing.T) {
	box := setupReset(t)
	if code, _ := ask(t, "person@EXAMPLE.com", time.Now()); code != 200 {
		t.Fatal(code)
	}
	if len(box.sent) != 1 || box.sent[0].to != "Person@example.com" || box.code() == "" {
		t.Fatalf("sent %+v", box.sent)
	}
	var stored string
	if err := db.DB.QueryRow(`SELECT code_hash FROM password_resets WHERE user_id = 7`).Scan(&stored); err != nil || strings.Contains(stored, box.code()) || len(stored) != 64 {
		t.Fatalf("stored %q %v", stored, err)
	}
	if code, body := reset("person@example.com", " "+box.code()[:3]+" "+box.code()[3:], "new password"); code != 200 || strings.Contains(body, "token") {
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
	for n := range 12 { // through the five tries of a code and on
		start := time.Now()
		c1, b1 := reset("person@example.com", wrong(box.code()), "new password")
		mid := time.Now()
		c2, b2 := reset("nobody@example.com", "000000", "new password")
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
	first := box.code()
	ask(t, "person@example.com", time.Now())
	if first != box.code() {
		if code, _ := reset("person@example.com", first, "new password"); code != 400 {
			t.Fatal("an older code worked beside the newest")
		}
	}
	if code, body := reset("person@example.com", box.code(), "new password"); code != 200 {
		t.Fatal(code, body)
	}
}

func TestACodeTakesFiveTries(t *testing.T) {
	box := setupReset(t)
	ask(t, "person@example.com", time.Now())
	var wg sync.WaitGroup
	for range 5 {
		wg.Go(func() {
			if code, body := reset("person@example.com", wrong(box.code()), "new password"); code != 400 {
				t.Error(code, body)
			}
		})
	}
	wg.Wait()
	if code, _ := reset("person@example.com", box.code(), "new password"); code != 400 || !passwordIs(t, "old password") {
		t.Fatal("a sixth try was taken")
	}
}

// Ten wrong tries over any number of codes, and an hour in which none works.
func TestTenWrongTriesLockTheAccountsCodes(t *testing.T) {
	setupReset(t)
	now := time.Now()
	issue := func(at time.Time) (locked bool) {
		t.Helper()
		locked, err := th.s.Reset.Issue(7, "hash", at)
		if err != nil {
			t.Fatal(err)
		}
		return locked
	}
	taken := 0
	for range 4 {
		issue(now)
		for range 5 {
			if _, err := th.s.Reset.Try(7, now); err == nil {
				taken++
			}
		}
	}
	if taken != 10 {
		t.Fatalf("%d tries in an hour", taken)
	}
	if !issue(now.Add(59*time.Minute)) || issue(now.Add(61*time.Minute)) {
		t.Fatal("the lock does not last an hour")
	}
	if _, err := th.s.Reset.Try(7, now.Add(61*time.Minute)); err != nil {
		t.Fatal("still locked after an hour:", err)
	}
}

func TestALockedAccountIsToldByMail(t *testing.T) {
	box := setupReset(t)
	ask(t, "person@example.com", time.Now())
	if _, err := db.DB.Exec(`UPDATE password_resets SET locked_until = ?`, time.Now().Add(time.Hour).Unix()); err != nil {
		t.Fatal(err)
	}
	good := box.code()
	ask(t, "person@example.com", time.Now())
	if box.code() != "" || !strings.Contains(box.sent[1].body, "too many wrong codes") {
		t.Fatal(box.sent[1])
	}
	if code, _ := reset("person@example.com", good, "new password"); code != 400 {
		t.Fatal("a code worked while locked")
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
	if theirs == box.code() {
		t.Skip("one in a million")
	}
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
	if code, _ := reset(config.DemoEmail, "000000", "new password"); code != 400 {
		t.Fatal(code)
	}
}

func TestMailHasADailyLimit(t *testing.T) {
	box := setupReset(t)
	config.C.MailDailyLimit = 4 // half of it at once, half over the day
	th = NewHandler(th.s)
	th.reset.mailer = box
	ask(t, "person@example.com", time.Now())
	ask(t, "nobody@example.com", time.Now()) // spends none
	ask(t, "person@example.com", time.Now())
	if err := th.sendCode("person@example.com", time.Now()); err == nil || strings.Contains(err.Error(), "@") || len(box.sent) != 2 {
		t.Fatalf("a third mail: %v, %d sent", err, len(box.sent))
	}
}

func TestRunMailGoesOnAfterAFailureAndStops(t *testing.T) {
	box := setupReset(t)
	box.fail = errors.New("mail server is down")
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { th.RunMail(ctx); close(done) }()
	th.reset.line <- "person@example.com"
	th.reset.line <- "nobody@example.com"
	for len(th.reset.line) > 0 {
		time.Sleep(time.Millisecond)
	}
	box.mu.Lock()
	box.fail = nil
	box.mu.Unlock()
	th.reset.line <- "person@example.com"
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(time.Millisecond) {
		box.mu.Lock()
		n := len(box.sent)
		box.mu.Unlock()
		if n == 1 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("nothing was sent after a failure")
		}
	}
	cancel()
	<-done
}

// The line fills sooner while there is a mail to send, so an answer that says it is full would tell
// that there was one.
func TestALineThatIsFullIsNotToldToAnybody(t *testing.T) {
	setupReset(t)
	_, usual := ask(t, "nobody@example.com", time.Now())
	for len(th.reset.line) < cap(th.reset.line) {
		th.reset.line <- "x@example.com"
	}
	c, w := newContext(0, "POST", "/x", map[string]string{"email": "person@example.com"})
	th.ForgotPassword(c)
	if w.Code != 200 || w.Body.String() != usual {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestAnAccountGetsFewMailsADay(t *testing.T) {
	box := setupReset(t)
	for range 10 {
		_ = th.sendCode("person@example.com", time.Now())
	}
	if n := len(box.sent); n < 2 || n > 5 {
		t.Fatalf("%d mails at once", n)
	}
}

func TestAMailServersAnswerIsNotLogged(t *testing.T) {
	box := setupReset(t)
	box.fail = fmt.Errorf("rcpt: %w", &textproto.Error{Code: 550, Msg: "<person@example.com>: rejected"})
	err := th.sendCode("person@example.com", time.Now())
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
	stored, err := th.s.Reset.Try(7, time.Now())
	if err != nil || box.code() == "" {
		t.Fatal(err)
	}
	if _, err := db.DB.Exec(`UPDATE users SET password_hash = 'changed'`); err != nil {
		t.Fatal(err)
	}
	if err := th.s.Reset.Complete(7, stored, was.Password, "from the code"); !errors.Is(err, stores.ErrNoReset) {
		t.Fatal(err)
	}
	if u, _ := th.s.User.GetByID(7); u.Password != "changed" {
		t.Fatal(u.Password)
	}
}
