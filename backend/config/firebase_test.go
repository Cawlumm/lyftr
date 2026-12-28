package config

import (
	"crypto/ecdsa"
	"slices"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/social"
)

func TestReadLogin(t *testing.T) {
	read := func(c Config, env map[string]string) (Config, error) {
		err := readLogin(&c, func(k string) string { return env[k] })
		return c, err
	}
	base := map[string]string{"ACCOUNT_LOGIN": "firebase", "FIREBASE_PROJECT": "demo-x"}
	with := func(more ...string) map[string]string {
		env := map[string]string{}
		for k, v := range base {
			env[k] = v
		}
		for i := 0; i < len(more); i += 2 {
			env[more[i]] = more[i+1]
		}
		return env
	}

	for _, env := range []map[string]string{{}, {"ACCOUNT_LOGIN": "own", "FIREBASE_PROVIDERS": "nonsense"}} {
		c, err := read(Config{Social: social.Config{GoogleClients: []string{"g"}}}, env)
		if err != nil || c.UsesFirebase() || !slices.Equal(c.SocialProviders(), []string{"google"}) {
			t.Fatal(c.AccountLogin, c.SocialProviders(), err)
		}
	}
	c, err := read(Config{Social: social.Config{AppleKey: &ecdsa.PrivateKey{}}}, with("FIREBASE_PROVIDERS", "google, apple,google"))
	if err != nil || !c.UsesFirebase() || !slices.Equal(c.SocialProviders(), []string{"apple", "google"}) {
		t.Fatal(c.SocialProviders(), err)
	}
	c, err = read(Config{}, base)
	if err != nil || c.SocialProviders() == nil || len(c.SocialProviders()) != 0 {
		t.Fatal(c.SocialProviders(), err)
	}

	c, err = read(Config{Env: "production"}, with("SMTP_HOST", "mail", "PUBLIC_URL", " https://phones.example/ "))
	if err != nil || c.PublicURL != "https://phones.example" {
		t.Fatal(c.PublicURL, err)
	}

	for says, at := range map[string]struct {
		c   Config
		env map[string]string
	}{
		"own or firebase":        {env: map[string]string{"ACCOUNT_LOGIN": "google"}},
		"needs FIREBASE_PROJECT": {env: with("FIREBASE_PROJECT", " ")},
		"apple and google,":      {env: with("FIREBASE_PROVIDERS", "github")},
		"needs PUBLIC_URL":       {env: with("SMTP_HOST", "mail")},
		"goes with SMTP_HOST":    {env: with("PUBLIC_URL", "https://phones.example")},
		"PUBLIC_URL must be":     {env: with("SMTP_HOST", "mail", "PUBLIC_URL", "https://phones.example/app")},
		"must be https":          {c: Config{Env: "production"}, env: with("SMTP_HOST", "mail", "PUBLIC_URL", "http://phones.example")},
		"unset GOOGLE_CLIENT":    {c: Config{Social: social.Config{GoogleClients: []string{"g"}}}, env: base},
		"not first-user":         {c: Config{Registration: RegistrationFirstUser}, env: base},
		"DEMO_MODE":              {c: Config{DemoMode: true}, env: base},
		"APPLE_PRIVATE_KEY":      {env: with("FIREBASE_PROVIDERS", "apple")},
		"is for tests":           {c: Config{Env: "production"}, env: with("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")},
	} {
		if _, err := read(at.c, at.env); err == nil || !strings.Contains(err.Error(), says) {
			t.Errorf("want %q, got %v", says, err)
		}
	}
}
