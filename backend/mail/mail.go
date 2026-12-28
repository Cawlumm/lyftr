// Package mail sends plain text mail over SMTP. It needs a mail server the operator already has;
// without one configured the server sends none.
package mail

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"fmt"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"strings"
	"time"
)

// Security is how the connection is protected.
type Security string

const (
	StartTLS Security = "starttls"
	TLS      Security = "tls"
	// None is for a relay on the same machine or network. It carries no password.
	None Security = "none"
)

// Config is one mail server. The zero Config means there is none.
type Config struct {
	Host, Port     string
	User, Password string
	From           string
	Security       Security
}

func (c Config) Enabled() bool { return c.Host != "" }

// Validate refuses a half-made configuration, so that it fails at startup and not at the first mail.
func (c Config) Validate() error {
	if c.Host == "" {
		if c.User != "" || c.Password != "" || c.From != "" {
			return errors.New("SMTP_HOST must be set when another SMTP setting is")
		}
		return nil
	}
	if strings.ContainsAny(c.Host, " /:\r\n") {
		return fmt.Errorf("SMTP_HOST must be a host name alone, got %q", c.Host)
	}
	if _, err := net.LookupPort("tcp", c.Port); err != nil {
		return fmt.Errorf("SMTP_PORT is not a port: %q", c.Port)
	}
	if _, err := mail.ParseAddress(c.From); err != nil {
		return fmt.Errorf("SMTP_FROM must be an address such as Lyftr <lyftr@example.com>, got %q", c.From)
	}
	if (c.User == "") != (c.Password == "") {
		return errors.New("SMTP_USER and SMTP_PASSWORD must be set together")
	}
	switch c.Security {
	case StartTLS, TLS:
	case None:
		if c.User != "" {
			return errors.New("SMTP_SECURITY=none would send SMTP_PASSWORD readable; use starttls or tls")
		}
	default:
		return fmt.Errorf("SMTP_SECURITY must be starttls, tls or none, got %q", c.Security)
	}
	return nil
}

// Timeout is for the whole exchange with the mail server. A server that stops waits this long for the
// mails being sent (main.go).
const Timeout = 8 * time.Second

// Sender sends through one mail server.
type Sender struct {
	c   Config
	tls *tls.Config
}

func NewSender(c Config) *Sender {
	return &Sender{c: c, tls: &tls.Config{ServerName: c.Host, MinVersion: tls.VersionTLS12}}
}

// ErrNotSent comes with an error of Send when the message surely did not go out: the server had not been
// given the whole of it, or refused it.
var ErrNotSent = errors.New("mail: not sent")

// notSent is an error that is also ErrNotSent, with the words of the first.
type notSent struct{ error }

func (n notSent) Unwrap() []error { return []error{n.error, ErrNotSent} }

// Send delivers one message, within Timeout and before ctx ends. An address or subject cannot add a header or a recipient: both are
// parsed and written anew.
func (s *Sender) Send(ctx context.Context, to, subject, body string) (err error) {
	handedOver := false
	defer func() {
		var refused *textproto.Error
		if err != nil && (!handedOver || errors.As(err, &refused)) {
			err = notSent{err}
		}
	}()
	from, err := mail.ParseAddress(s.c.From)
	if err != nil {
		return fmt.Errorf("from: %w", err)
	}
	rcpt, err := mail.ParseAddress(to)
	if err != nil || rcpt.Address != to {
		return errors.New("the recipient is not a plain address")
	}
	until := time.Now().Add(Timeout)
	if d, ok := ctx.Deadline(); ok && d.Before(until) {
		until = d
	}
	conn, err := (&net.Dialer{Deadline: until}).DialContext(ctx, "tcp", net.JoinHostPort(s.c.Host, s.c.Port))
	if err != nil {
		return err
	}
	defer conn.Close()
	if err := conn.SetDeadline(until); err != nil {
		return err
	}
	if s.c.Security == TLS {
		conn = tls.Client(conn, s.tls)
	}
	c, err := smtp.NewClient(conn, s.c.Host)
	if err != nil {
		return err
	}
	if s.c.Security == StartTLS {
		// Never go on without it: a server, or somebody in between, that does not offer it would get
		// the password and the code in the clear.
		if ok, _ := c.Extension("STARTTLS"); !ok {
			return errors.New("the mail server does not offer STARTTLS")
		}
		if err := c.StartTLS(s.tls); err != nil {
			return err
		}
	}
	if s.c.User != "" {
		if err := c.Auth(smtp.PlainAuth("", s.c.User, s.c.Password, s.c.Host)); err != nil {
			return err
		}
	}
	if err := c.Mail(from.Address); err != nil {
		return err
	}
	if err := c.Rcpt(rcpt.Address); err != nil {
		return err
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(message(from, rcpt, subject, body, time.Now())); err != nil {
		return err
	}
	// From here on the server may have the message, whether or not it says so.
	handedOver = true
	if err := w.Close(); err != nil {
		return err
	}
	_ = c.Quit() // the message is accepted already
	return nil
}

func message(from, to *mail.Address, subject, body string, now time.Time) []byte {
	id := make([]byte, 16)
	_, _ = rand.Read(id) // does not fail
	domain := from.Address[strings.LastIndex(from.Address, "@")+1:]
	var b bytes.Buffer
	for _, h := range [][2]string{
		{"From", from.String()},
		{"To", to.String()},
		{"Subject", mime.QEncoding.Encode("utf-8", subject)},
		{"Date", now.Format(time.RFC1123Z)},
		{"Message-ID", "<" + hex.EncodeToString(id) + "@" + domain + ">"},
		{"Auto-Submitted", "auto-generated"},
		{"MIME-Version", "1.0"},
		{"Content-Type", "text/plain; charset=utf-8"},
		{"Content-Transfer-Encoding", "quoted-printable"},
	} {
		b.WriteString(h[0] + ": " + h[1] + "\r\n")
	}
	b.WriteString("\r\n")
	q := quotedprintable.NewWriter(&b)
	_, _ = q.Write([]byte(body))
	_ = q.Close()
	return b.Bytes()
}
