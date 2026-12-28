package controllers

import (
	"fmt"
	"log"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/db"
)

// many makes accounts without a password, made long ago or just now.
func many(t *testing.T, n int, made string) []string {
	t.Helper()
	var all []string
	for i := range n {
		email := fmt.Sprintf("%s-%d@example.com", strings.Fields(made)[0], i)
		if _, err := db.DB.Exec(`INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, datetime('now', ?))`,
			email, accounts.NoPassword(), made); err != nil {
			t.Fatal(err)
		}
		all = append(all, email)
	}
	return all
}

func askLinkFrom(t *testing.T, ip, email string, now time.Time) {
	t.Helper()
	th.reset.wait = 0
	th.now = func() time.Time { return now }
	defer func() { th.now = time.Now }()
	c, w := newContext(0, "POST", "/x", map[string]string{"email": email})
	c.Request.RemoteAddr = "[" + ip + "]:1234"
	th.ForgotPassword(c)
	th.FinishMail()
	// Nothing tells the caller that a limit was hit.
	if w.Code != 200 || w.Body.String() != `{"data":{"requested":true}}` {
		t.Fatal(w.Code, w.Body.String())
	}
}

// A few places cannot use up the day: a part of it is left for places that the account has signed in from.
func TestFirebaseMailKeepsAReserveForKnownPlaces(t *testing.T) {
	_, box := setupOwnMail(t, 8)
	if _, err := db.DB.Exec(`UPDATE users SET created_at = datetime('now', '-30 days') WHERE id = 7`); err != nil {
		t.Fatal(err)
	}
	gets(t, "person@example.com", "old password", 200) // makes the place known
	var logged strings.Builder
	log.SetOutput(&logged)
	defer log.SetOutput(os.Stderr)
	now := time.Now()
	for i, email := range many(t, 20, "-30 days") {
		askLinkFrom(t, fmt.Sprintf("198.51.100.%d", i+1), email, now)
	}
	if len(box.sent) != 3 {
		t.Fatal("places nobody knows got this many of the day's 8:", len(box.sent))
	}
	s := logged.String()
	if strings.Count(s, "WARNING: the shared part of MAIL_DAILY_LIMIT is nearly used") != 1 || strings.Contains(s, "@") {
		t.Fatal(s)
	}
	box.sent = nil
	askLinkFrom(t, home, "person@example.com", now)
	if len(box.sent) != 1 {
		t.Fatal("no mail is left for the owner at home:", logged.String())
	}
}

// An account made a moment ago gets fewer mails, and none of the reserve, even where it signed up.
func TestFirebaseMailForAVeryNewAccount(t *testing.T) {
	_, box := setupOwnMail(t, 200)
	gets(t, "person@example.com", "old password", 200) // known, and made just now
	now := time.Now()
	for i := range 6 {
		askLinkFrom(t, home, "person@example.com", now.Add(time.Duration(i)*time.Hour))
	}
	if len(box.sent) != 2 {
		t.Fatal(len(box.sent))
	}
}

// All of an IPv6 /48 has no more than one IPv4 address.
func TestFirebaseMailPerNetwork(t *testing.T) {
	now := time.Now()
	sent := func(place func(int) string) int {
		_, box := setupOwnMail(t, 200)
		for i, email := range many(t, 20, "-30 days") {
			askLinkFrom(t, place(i), email, now)
		}
		return len(box.sent)
	}
	v4 := sent(func(int) string { return "198.51.100.1" })
	v6 := sent(func(i int) string { return fmt.Sprintf("2001:db8:1:%x::1", i) })
	if v4 != 5 || v6 != v4 {
		t.Fatal("one IPv4 address:", v4, "one /48:", v6)
	}
}
