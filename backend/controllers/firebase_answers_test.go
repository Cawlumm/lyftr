package controllers

import (
	"log"
	"net"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/mail"
)

// Google locks an address for a while after many wrong passwords. That must sound like a wrong password,
// or it tells that the address has an account.
func TestFirebaseTooManyTriesSoundsLikeAWrongPassword(t *testing.T) {
	g := setupFirebase(t)
	_, unknown := loginRequestFrom(home, "nobody@example.com", "wrong")
	var logged strings.Builder
	log.SetOutput(&logged)
	defer log.SetOutput(os.Stderr)
	g.Fail("accounts:signInWithPassword", "TOO_MANY_ATTEMPTS_TRY_LATER : Too many attempts.")
	start := time.Now()
	code, body := loginRequestFrom(home, "person@example.com", "old password")
	if code != 401 || body != unknown || time.Since(start) < signInFloor {
		t.Fatal(code, body, time.Since(start))
	}
	if s := logged.String(); !strings.Contains(s, "WARNING") || strings.Contains(s, "@") {
		t.Fatal(s)
	}
}

// An address that Google does not take is a wrong address, not a failure of the server.
func TestFirebaseAddressGoogleDoesNotTake(t *testing.T) {
	g := setupFirebase(t)
	g.Fail("accounts", "INVALID_EMAIL")
	code, body := register(t, account("new@example.com", "password-1"))
	wants(t, "a sign-up", code, body, 422, "VALIDATION_FAILED")
	g.Fail("accounts", "")

	g.Fail("accounts:update", "INVALID_EMAIL")
	code, body = call(t, 7, "email", map[string]any{"email": "moved@example.com", "current_password": "old password"})
	wants(t, "a new address", code, body, 422, "VALIDATION_FAILED")
	if storedEmail(t, 7) != "Person@example.com" {
		t.Fatal(storedEmail(t, 7))
	}

	g.Fail("accounts:signInWithPassword", "INVALID_EMAIL")
	code, body = loginAnswer(t, "person@example.com", "old password")
	wants(t, "a sign-in", code, body, 422, "VALIDATION_FAILED")
}

// A mail server that hangs does not hold the mail past the answer, when a host may stop the processor. The
// mail surely did not go out, so it does not count.
func TestFirebaseMailServerThatHangs(t *testing.T) {
	_, box := setupOwnMail(t, 1)
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	go func() {
		for {
			conn, err := l.Accept()
			if err != nil {
				return
			}
			defer conn.Close() // and never says a word
		}
	}()
	_, port, _ := net.SplitHostPort(l.Addr().String())
	th.reset.mailer = mail.NewSender(mail.Config{Host: "127.0.0.1", Port: port, From: "a@example.com", Security: mail.None})
	start := time.Now()
	askLink(t, "person@example.com", "", time.Now())
	if took := time.Since(start); took >= 4*time.Second {
		t.Fatal("the mail was still being sent after the answer:", took)
	}
	th.reset.mailer = box
	askLink(t, "person@example.com", "", time.Now())
	if len(box.sent) != 1 {
		t.Fatal("a mail that never went out used up the day's one")
	}
}
