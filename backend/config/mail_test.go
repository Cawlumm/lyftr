package config

import (
	"testing"

	"github.com/Cawlumm/lyftr-backend/mail"
)

func TestReadMail(t *testing.T) {
	read := func(env map[string]string) (mail.Config, int, error) {
		return readMail(func(k string) string { return env[k] })
	}
	// Compose passes every setting, empty when unset.
	if c, limit, err := read(map[string]string{"SMTP_HOST": "", "SMTP_PORT": "", "MAIL_DAILY_LIMIT": ""}); err != nil || c.Enabled() || limit != 200 {
		t.Fatalf("unset = %+v %d %v", c, limit, err)
	}
	if c, _, err := read(map[string]string{"SMTP_HOST": "mail.example.com", "SMTP_FROM": "a@example.com"}); err != nil || c.Port != "587" || c.Security != mail.StartTLS {
		t.Fatalf("host and from = %+v %v", c, err)
	}
	if c, _, err := read(map[string]string{"SMTP_HOST": "mail.example.com", "SMTP_FROM": "a@example.com", "SMTP_PORT": "465"}); err != nil || c.Security != mail.TLS {
		t.Fatalf("port 465 = %+v %v", c, err)
	}
	for name, env := range map[string]map[string]string{
		"no from":        {"SMTP_HOST": "mail.example.com"},
		"no host":        {"SMTP_FROM": "a@example.com"},
		"limit of none":  {"MAIL_DAILY_LIMIT": "0"},
		"limit in words": {"MAIL_DAILY_LIMIT": "many"},
	} {
		if _, _, err := read(env); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
}

func TestParseSwitch(t *testing.T) {
	for raw, want := range map[string]bool{"": false, " ": false, "false": false, "true": true, "1": true} {
		if got, err := parseSwitch(raw); err != nil || got != want {
			t.Errorf("%q = %v %v", raw, got, err)
		}
	}
	if _, err := parseSwitch("yes please"); err == nil {
		t.Error("a typo was read as off")
	}
}
