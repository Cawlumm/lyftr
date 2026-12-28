package mail

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"errors"
	"io"
	"math/big"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"strings"
	"testing"
	"time"
)

// fakeServer is a mail server that lives in the test: it speaks enough SMTP and keeps what it hears.
type fakeServer struct {
	port     string
	lines    chan string
	messages chan string
}

func startFake(t *testing.T, cert *tls.Config, tlsFirst, offerTLS bool) *fakeServer {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	_, port, _ := net.SplitHostPort(ln.Addr().String())
	f := &fakeServer{port: port, lines: make(chan string, 100), messages: make(chan string, 10)}
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go f.serve(conn, cert, tlsFirst, offerTLS)
		}
	}()
	return f
}

func (f *fakeServer) serve(conn net.Conn, cert *tls.Config, tlsFirst, offerTLS bool) {
	defer conn.Close()
	secure := tlsFirst
	if tlsFirst {
		conn = tls.Server(conn, cert)
	}
	r := bufio.NewReader(conn)
	say := func(s string) { _, _ = io.WriteString(conn, s+"\r\n") }
	say("220 fake")
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimSpace(line)
		f.lines <- line
		switch verb := strings.ToUpper(strings.SplitN(line, " ", 2)[0]); verb {
		case "EHLO":
			if offerTLS && !secure {
				say("250-fake")
				say("250 STARTTLS")
			} else {
				say("250-fake")
				say("250 AUTH PLAIN")
			}
		case "STARTTLS":
			say("220 go")
			conn, secure = tls.Server(conn, cert), true
			r = bufio.NewReader(conn)
		case "AUTH":
			say("235 ok")
		case "DATA":
			say("354 go")
			var b strings.Builder
			for {
				l, err := r.ReadString('\n')
				if err != nil {
					return
				}
				if l == ".\r\n" {
					break
				}
				b.WriteString(strings.TrimPrefix(l, ".")) // the sender doubles a leading dot
			}
			f.messages <- b.String()
			say("250 ok")
		case "QUIT":
			say("221 bye")
			return
		default:
			say("250 ok")
		}
	}
}

func certificate(t *testing.T) (server *tls.Config, roots *x509.CertPool) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "fake"}, NotAfter: time.Now().Add(time.Hour),
		IPAddresses: []net.IP{net.ParseIP("127.0.0.1")}, IsCA: true, BasicConstraintsValid: true}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	leaf, _ := x509.ParseCertificate(der)
	roots = x509.NewCertPool()
	roots.AddCert(leaf)
	return &tls.Config{Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key}}}, roots
}

func TestSend(t *testing.T) {
	cert, roots := certificate(t)
	for _, c := range []struct {
		name     string
		security Security
		tlsFirst bool
		user     string
	}{
		{"starttls with a password", StartTLS, false, "me"},
		{"tls with a password", TLS, true, "me"},
		{"a relay without either", None, false, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			f := startFake(t, cert, c.tlsFirst, c.security == StartTLS)
			cfg := Config{Host: "127.0.0.1", Port: f.port, User: c.user, From: "Größe <from@example.com>", Security: c.security}
			if c.user != "" {
				cfg.Password = "secret"
			}
			if err := cfg.Validate(); err != nil {
				t.Fatal(err)
			}
			s := NewSender(cfg)
			s.tls.RootCAs = roots
			long := strings.Repeat("word ", 40) + "\n.\nünd ein Punkt allein\n"
			if err := s.Send(context.Background(), "to@example.com", "Neues Paßwort", long); err != nil {
				t.Fatal(err)
			}
			m, err := mail.ReadMessage(strings.NewReader(<-f.messages))
			if err != nil {
				t.Fatal(err)
			}
			subject, _ := new(mime.WordDecoder).DecodeHeader(m.Header.Get("Subject"))
			body, _ := io.ReadAll(quotedprintable.NewReader(m.Body))
			if subject != "Neues Paßwort" || m.Header.Get("To") != "<to@example.com>" || m.Header.Get("Message-ID") == "" || m.Header.Get("Date") == "" {
				t.Errorf("headers = %v", m.Header)
			}
			if got := strings.ReplaceAll(string(body), "\r\n", "\n"); got != long {
				t.Errorf("body = %q", got)
			}
			var heard []string
			for len(f.lines) > 0 {
				heard = append(heard, <-f.lines)
			}
			all := strings.Join(heard, "\n")
			if !strings.Contains(all, "MAIL FROM:<from@example.com>") || !strings.Contains(all, "RCPT TO:<to@example.com>") || strings.Contains(all, "AUTH") != (c.user != "") {
				t.Errorf("heard %s", all)
			}
		})
	}
}

func TestSendRefusesAServerThatOffersNoTLS(t *testing.T) {
	cert, _ := certificate(t)
	f := startFake(t, cert, false, false)
	err := NewSender(Config{Host: "127.0.0.1", Port: f.port, User: "me", Password: "secret", From: "a@example.com", Security: StartTLS}).Send(context.Background(), "to@example.com", "s", "b")
	if err == nil || !strings.Contains(err.Error(), "STARTTLS") {
		t.Fatal(err)
	}
	for len(f.lines) > 0 {
		if l := <-f.lines; !strings.HasPrefix(l, "EHLO") {
			t.Errorf("it went on with %q", l)
		}
	}
}

func TestSendRefusesAnUnknownCertificate(t *testing.T) {
	cert, _ := certificate(t)
	f := startFake(t, cert, true, false)
	if err := NewSender(Config{Host: "127.0.0.1", Port: f.port, From: "a@example.com", Security: TLS}).Send(context.Background(), "to@example.com", "s", "b"); err == nil {
		t.Fatal("sent to a server nobody vouches for")
	}
}

func TestAnAddressCannotAddAHeaderOrARecipient(t *testing.T) {
	s := NewSender(Config{Host: "127.0.0.1", Port: "1", From: "a@example.com", Security: None})
	for _, to := range []string{"x@example.com\r\nBcc: y@example.com", "x@example.com, y@example.com", "X <x@example.com>", "", "x"} {
		if err := s.Send(context.Background(), to, "s", "b"); err == nil || !strings.Contains(err.Error(), "plain address") {
			t.Errorf("%q: %v", to, err)
		}
	}
	from, _ := mail.ParseAddress("a@example.com")
	raw := string(message(from, from, "s\r\nBcc: y@example.com", "b", time.Now()))
	if strings.Contains(raw, "\nBcc:") {
		t.Error(raw)
	}
}

func TestValidate(t *testing.T) {
	good := Config{Host: "mail.example.com", Port: "587", User: "u", Password: "p", From: "Lyftr <a@example.com>", Security: StartTLS}
	for name, c := range map[string]struct {
		change func(*Config)
		ok     bool
	}{
		"good":                       {func(*Config) {}, true},
		"nothing set":                {func(c *Config) { *c = Config{Port: "587", Security: StartTLS} }, true},
		"no host":                    {func(c *Config) { c.Host = "" }, false},
		"host with a port":           {func(c *Config) { c.Host = "mail.example.com:25" }, false},
		"no from":                    {func(c *Config) { c.From = "" }, false},
		"password without user":      {func(c *Config) { c.User = "" }, false},
		"user without password":      {func(c *Config) { c.Password = "" }, false},
		"bad port":                   {func(c *Config) { c.Port = "mail!" }, false},
		"unknown security":           {func(c *Config) { c.Security = "ssl" }, false},
		"password in the clear":      {func(c *Config) { c.Security = None }, false},
		"a relay without a password": {func(c *Config) { c.Security, c.User, c.Password = None, "", "" }, true},
	} {
		cfg := good
		c.change(&cfg)
		if err := cfg.Validate(); (err == nil) != c.ok {
			t.Errorf("%s: %v", name, err)
		}
	}
}

// What a caller may count as not sent: only a mail that surely did not go out. Once the server has the
// whole of it and says nothing, it may have.
func TestNotSent(t *testing.T) {
	for name, c := range map[string]struct {
		answers []string // to the greeting and to each command, then silence
		notSent bool
	}{
		"hangs at once":           {nil, true},
		"refuses the recipient":   {[]string{"220 hi", "250 hi", "250 ok", "550 no"}, true},
		"refuses the message":     {[]string{"220 hi", "250 hi", "250 ok", "250 ok", "354 go", "554 no"}, true},
		"silent with the message": {[]string{"220 hi", "250 hi", "250 ok", "250 ok", "354 go"}, false},
	} {
		ln, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		defer ln.Close()
		go func() {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			defer conn.Close()
			r, data := bufio.NewReader(conn), false
			for i, say := range c.answers {
				if i > 0 {
					for {
						line, err := r.ReadString('\n')
						if err != nil {
							return
						}
						if !data || line == ".\r\n" {
							break
						}
					}
				}
				data = strings.HasPrefix(say, "354")
				_, _ = io.WriteString(conn, say+"\r\n")
			}
			_, _ = io.Copy(io.Discard, r)
		}()
		_, port, _ := net.SplitHostPort(ln.Addr().String())
		ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
		err = NewSender(Config{Host: "127.0.0.1", Port: port, From: "a@example.com", Security: None}).
			Send(ctx, "b@example.com", "s", "body")
		cancel()
		if err == nil || errors.Is(err, ErrNotSent) != c.notSent {
			t.Error(name, err)
		}
	}
}
