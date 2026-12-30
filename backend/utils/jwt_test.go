package utils

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/golang-jwt/jwt/v5"
)

const testSecret = "test-secret-test-secret-test-secret-1"

func setJWTSecret(t *testing.T, secret string) {
	t.Helper()
	// Nothing in this package loads the config, so it starts nil.
	if config.C == nil {
		config.C = &config.Config{}
		t.Cleanup(func() { config.C = nil })
	}
	old := config.C.JWTSecret
	config.C.JWTSecret = secret
	t.Cleanup(func() { config.C.JWTSecret = old })
}

func TestTokenPairRoundTrip(t *testing.T) {
	setJWTSecret(t, testSecret)
	access, refresh, err := GenerateTokenPair(42, "lifter@example.com", 3)
	if err != nil {
		t.Fatal(err)
	}
	for typ, tok := range map[string]string{"access": access, "refresh": refresh} {
		c, err := ValidateToken(tok)
		if err != nil {
			t.Fatalf("%s: %v", typ, err)
		}
		if c.UserID != 42 || c.Email != "lifter@example.com" || c.Type != typ || c.TokenVersion != 3 {
			t.Errorf("%s: got user %d, email %q, type %q, version %d", typ, c.UserID, c.Email, c.Type, c.TokenVersion)
		}
	}
}

func TestValidateTokenRefusesExpired(t *testing.T) {
	setJWTSecret(t, testSecret)
	tok, err := generateToken(42, "lifter@example.com", "access", 1, -time.Minute, "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ValidateToken(tok); !errors.Is(err, jwt.ErrTokenExpired) {
		t.Errorf("got %v, want %v", err, jwt.ErrTokenExpired)
	}
}

func TestValidateTokenRefusesAnotherSecret(t *testing.T) {
	setJWTSecret(t, "another-secret-another-secret-another")
	tok, err := generateToken(42, "lifter@example.com", "access", 1, time.Hour, "")
	if err != nil {
		t.Fatal(err)
	}
	setJWTSecret(t, testSecret)
	if _, err := ValidateToken(tok); !errors.Is(err, jwt.ErrTokenSignatureInvalid) {
		t.Errorf("got %v, want %v", err, jwt.ErrTokenSignatureInvalid)
	}
}

func TestValidateTokenRefusesUnsigned(t *testing.T) {
	setJWTSecret(t, testSecret)
	claims := Claims{UserID: 42, Type: "access", RegisteredClaims: jwt.RegisteredClaims{
		ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
	}}
	tok, err := jwt.NewWithClaims(jwt.SigningMethodNone, claims).SignedString(jwt.UnsafeAllowNoneSignatureType)
	if err != nil {
		t.Fatal(err)
	}
	// The library refuses "none" by itself, so only the message shows that our HMAC check ran.
	if _, err := ValidateToken(tok); err == nil || !strings.Contains(err.Error(), "unexpected signing method") {
		t.Errorf("got %v, want unexpected signing method", err)
	}
}

func TestNormalizeTokenVersion(t *testing.T) {
	for in, want := range map[int]int{0: 1, 2: 2} {
		if got := NormalizeTokenVersion(in); got != want {
			t.Errorf("NormalizeTokenVersion(%d) = %d, want %d", in, got, want)
		}
	}
}
