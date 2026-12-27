// Package accounts says what an account server needs from its database, and holds the rules that must
// be the same whichever database that is.
package accounts

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
)

var (
	// ErrNone means there is no such account.
	ErrNone = errors.New("accounts: no such account")
	// ErrEmailTaken means another account already holds the address, however it is capitalised.
	ErrEmailTaken = errors.New("email already registered")
	// ErrPasswordChanged means the stored hash is no longer the one the caller checked.
	ErrPasswordChanged = errors.New("password changed concurrently")
	// ErrNoReset means there is no code to try: none was asked for, it ran out, or it was tried too often.
	ErrNoReset = errors.New("no password reset to complete")
	// ErrEmptyHash refuses to store "" as a password, which would lock the account out without a word.
	ErrEmptyHash = errors.New("refusing to store an empty password hash")
)

// MaxID is the largest id an account may have: ids travel as JSON numbers, and above this a phone
// would round them.
const MaxID = 1<<53 - 1

// Key is what makes two spellings of an address the same one: letters A to Z in either case. A side
// that cannot compare like that stores the Key and keeps it unique.
func Key(email string) string {
	return strings.Map(func(r rune) rune {
		if 'A' <= r && r <= 'Z' {
			return r + 'a' - 'A'
		}
		return r
	}, email)
}

// Store is all that may depend on a database. contract_test.go says what each side must do.
//
// Each method happens as a whole or not at all, also beside another server on the same database. Only
// Delete may stop halfway.
type Store interface {
	// Create makes an account at version 1 and returns it. Its id is from 1 to MaxID, never changes
	// and is never given to another account: phones name what they keep after it.
	Create(ctx context.Context, email, hash string, consentAt *time.Time) (models.User, error)
	// ByEmail finds an account by any spelling of its address and returns the address as stored.
	ByEmail(ctx context.Context, email string) (models.User, error)
	ByID(ctx context.Context, id int64) (models.User, error)
	// Version is the account's TokenVersion. It is read at every request.
	Version(ctx context.Context, id int64) (int, error)

	// SetPassword and SetEmail change an account whose hash is still was, else ErrPasswordChanged.
	// They end every session by raising the version. A new spelling of the same address ends none.
	SetPassword(ctx context.Context, id int64, was, hash string) (version int, err error)
	SetEmail(ctx context.Context, id int64, was, email string) (models.User, error)
	// EndSessions raises the version. An account that is gone has none, which is not an error.
	EndSessions(ctx context.Context, id int64) error
	// Delete removes the account with everything stored for it, what its phones sent too. After an
	// error it may be called again and does the rest; one that is gone is not an error.
	Delete(ctx context.Context, id int64) error

	// KeepSession records a refresh token by its jti. It may be forgotten once it has expired.
	KeepSession(ctx context.Context, jti string, id int64, now, expires time.Time) error
	// Rotate spends a token once, by Session.Rotate. One that is not this account's is unknown.
	Rotate(ctx context.Context, jti string, id int64, now time.Time) (Rotation, error)
	// Revoke makes one token of this account useless. An unknown one is not an error.
	Revoke(ctx context.Context, jti string, id int64, now time.Time) error

	// KeepCode, by Code.Renew, makes hash the only code of the account.
	KeepCode(ctx context.Context, id int64, hash string, now time.Time) (locked bool, err error)
	// TryCode, by Code.Try, counts a try before anybody knows whether it is right, so that many at
	// once cannot share one.
	TryCode(ctx context.Context, id int64, now time.Time) (hash string, err error)
	// UseCode is SetPassword for a code that was right, and takes the code away. ErrNoReset if the
	// code or the password is no longer the one given.
	UseCode(ctx context.Context, id int64, code, was, hash string) error

	// Take spends one of each use, or none when one of them has nothing left: then wait says how long
	// until it has. A row whose moment has passed may be forgotten.
	Take(ctx context.Context, now time.Time, uses ...Use) (wait time.Duration, err error)
	// GiveBack returns what Take spent.
	GiveBack(ctx context.Context, uses ...Use) error
}
