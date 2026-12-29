package controllers

import (
	"errors"
	"log"
	"net"
	"net/textproto"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/firebaseauth"
	"github.com/Cawlumm/lyftr-backend/firebaseauth/firebasetest"
	"github.com/Cawlumm/lyftr-backend/mail"
)

// With a mail server, Google makes the code and this server mails the link.

func setupOwnMail(t *testing.T, daily int) (*firebasetest.Google, *postbox) {
	t.Helper()
	g := setupFirebase(t)
	mailWas, limitWas, urlWas := config.C.Mail, config.C.MailDailyLimit, config.C.PublicURL
	t.Cleanup(func() { config.C.Mail, config.C.MailDailyLimit, config.C.PublicURL = mailWas, limitWas, urlWas })
	config.C.Mail = mail.Config{Host: "mail.invalid", Port: "587", From: "a@example.com", Security: mail.StartTLS}
	config.C.MailDailyLimit, config.C.PublicURL = daily, "https://phones.example"
	th = NewHandler(th.s)
	th.google = firebaseauth.New(g.Config, g)
	box := &postbox{}
	th.reset.mailer = box
	return g, box
}

// linkIn is the one address a mail holds.
func linkIn(t *testing.T, body string) *url.URL {
	t.Helper()
	var links []string
	for _, word := range strings.Fields(body) {
		if strings.Contains(word, "://") {
			links = append(links, word)
		}
	}
	if len(links) != 1 {
		t.Fatal("links in the mail:", len(links))
	}
	u, err := url.Parse(links[0])
	if err != nil {
		t.Fatal(err)
	}
	return u
}

func TestFirebaseOwnMailHasOurLink(t *testing.T) {
	for _, in := range []struct{ asked, lang, subject string }{
		{"", "en", "Set a new Lyftr password"},
		{"es-MX", "es", "Pon una contraseña nueva en Lyftr"},
		{"de", "en", "Set a new Lyftr password"},
	} {
		g, box := setupOwnMail(t, 200)
		if code, body := askLink(t, "PERSON@example.com", in.asked, time.Now()); code != 200 {
			t.Fatal(code, body)
		}
		if len(box.sent) != 1 || box.sent[0].to != "Person@example.com" || box.sent[0].subject != in.subject {
			t.Fatal(in.asked, box.sent)
		}
		link := linkIn(t, box.sent[0].body)
		q := link.Query()
		code := g.Code(t, "person@example.com")
		if link.Scheme+"://"+link.Host+link.Path != "https://phones.example/account/action" || code == "" ||
			q.Get("oobCode") != code || q.Get("mode") != "resetPassword" || q.Get("lang") != in.lang || len(q) != 3 {
			t.Fatal(in.asked, link)
		}
		if got, answer := byLink(t, code, "password-2"); got != 200 {
			t.Fatal(got, answer)
		}
		gets(t, "person@example.com", "password-2", 200)
	}
}

func TestFirebaseOwnMailTellsNothingAboutAnAddress(t *testing.T) {
	g, box := setupOwnMail(t, 200)
	th.reset.wait = 200 * time.Millisecond
	var first string
	for _, email := range []string{"person@example.com", "nobody@example.com"} {
		c, w := newContext(0, "POST", "/x", map[string]string{"email": email})
		c.Request.RemoteAddr = home + ":1234"
		start := time.Now()
		th.ForgotPassword(c)
		if took := time.Since(start); w.Code != 200 || took < th.reset.wait || took > 2*time.Second {
			t.Fatal(w.Code, took)
		}
		if first == "" {
			first = w.Body.String()
		} else if w.Body.String() != first {
			t.Fatal(w.Body.String())
		}
	}
	th.FinishMail()
	if len(box.sent) != 1 || len(g.Users(t)) != 1 {
		t.Fatal(len(box.sent), g.Users(t))
	}
}

// Neither Google that gives no code nor a mail server that takes no mail uses up the day's one, and no
// line in the log holds the code.
func TestFirebaseOwnMailThatDidNotGoOut(t *testing.T) {
	for name, fail := range map[string]error{
		"google":      nil,
		"refused":     &textproto.Error{Code: 550, Msg: "no such person@example.com"},
		"unreachable": &net.OpError{Op: "dial", Err: errors.New("no route")},
	} {
		g, box := setupOwnMail(t, 1)
		var logged strings.Builder
		log.SetOutput(&logged)
		t.Cleanup(func() { log.SetOutput(os.Stderr) })
		if fail == nil {
			g.Fail("accounts:sendOobCode", "INTERNAL_ERROR")
		} else {
			box.fail = fail
		}
		askLink(t, "person@example.com", "", time.Now())
		code := g.Code(t, "person@example.com")
		if fail != nil && code == "" {
			t.Fatal(name, "no code was made")
		}
		if s := logged.String(); !strings.Contains(s, "password reset mail") || strings.Contains(s, "@") ||
			strings.Contains(s, "phones.example") || (code != "" && strings.Contains(s, code)) {
			t.Fatal(name, s)
		}
		g.Fail("accounts:sendOobCode", "")
		box.fail, box.sent = nil, nil
		askLink(t, "person@example.com", "", time.Now())
		if len(box.sent) != 1 {
			t.Fatal(name, "the day's mail was spent", logged.String())
		}
		log.SetOutput(os.Stderr)
	}
}
