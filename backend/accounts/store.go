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
	// ErrNoReset means the code does not work, or no longer: it is wrong, ran out or was used.
	ErrNoReset = errors.New("no password reset to complete")
	// ErrIdentityTaken means another account already belongs to this person at the provider.
	ErrIdentityTaken = errors.New("accounts: identity belongs to another account")
	// ErrEmptyHash refuses to store "" as a password, which would lock the account out without a word.
	ErrEmptyHash = errors.New("refusing to store an empty password hash")
	// ErrLater is what a Forget answers that cannot be asked yet: what is owed stays noted, and it is
	// nothing to complain of.
	ErrLater = errors.New("accounts: not yet")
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

// Outside removes an identity of a deleted account where it is kept beside this database: Google's user,
// with ACCOUNT_LOGIN=firebase.
type Outside func(ctx context.Context, of Identity) error

// Forget deletes the customer of a shop_id at the payment company (shop.Customers).
type Forget func(ctx context.Context, shopID string) error

// ForgetWait is how long a deletion of an account waits for Forget; what it does not get done in that
// is left to FinishDeletes.
const ForgetWait = 5 * time.Second

// Store is all that may depend on a database. contract_test.go says what each side must do.
//
// Each method happens as a whole or not at all, also beside another server on the same database. Only
// Delete and FinishDeletes may stop halfway.
//
// For an account that is not there, or is being deleted, nothing is ever stored: a write that arrives
// late must not leave something behind that nobody can delete. Where a method below does not say
// otherwise it answers ErrNone.
type Store interface {
	// Create makes an account at version 1 and returns it. Its id is from 1 to MaxID, never changes
	// and is never given to another account: phones name what they keep after it. It belongs to the
	// identities given from its first moment; ErrIdentityTaken if one is another account's.
	Create(ctx context.Context, email, hash string, consentAt *time.Time, with ...Identity) (models.User, error)
	// ByEmail finds an account by any spelling of its address and returns the address as stored.
	ByEmail(ctx context.Context, email string) (models.User, error)
	ByID(ctx context.Context, id int64) (models.User, error)
	// Version is the account's TokenVersion. It is read at every request.
	Version(ctx context.Context, id int64) (int, error)

	// ByIdentity finds the account of a person at a provider.
	ByIdentity(ctx context.Context, provider, subject string) (models.User, error)
	// Identities are those of an account, by the name of the provider. No account has none.
	Identities(ctx context.Context, id int64) ([]Identity, error)
	// Join adds an identity to an account whose hash is still was, else ErrPasswordChanged. It takes the
	// place of another one from the same provider. ErrIdentityTaken if it is another account's.
	Join(ctx context.Context, id int64, was string, with Identity) error

	// SetPassword and SetEmail change an account whose hash is still was, else ErrPasswordChanged.
	// They end every session by raising the version. A new spelling of the same address ends none.
	// SetPassword also takes away the identities that do not confirm the address (Identity.Confirms), but
	// not keep, with which the person has just signed in. Identity{} keeps none.
	SetPassword(ctx context.Context, id int64, was, hash string, keep Identity) (version int, err error)
	SetEmail(ctx context.Context, id int64, was, email string) (models.User, error)
	// EndSessions raises the version. An account that is gone has none, which is not an error.
	EndSessions(ctx context.Context, id int64) error
	// Delete removes the account with everything stored for it, what its phones sent too. One that is
	// gone is not an error. A side that cannot do it all at once first makes the account gone for every
	// other method, then removes what it holds, and its record last. It must finish by itself what a
	// failure left: the person can no longer sign in to ask again.
	//
	// After the account is gone its identities are given to Outside, if there is one. Whatever that
	// fails on is kept and is not an error of Delete's: FinishDeletes gives it again.
	Delete(ctx context.Context, id int64) error
	// OnDelete sets Outside. Call it before the store is used. Without it no identity is kept.
	OnDelete(outside Outside)
	// ShopID is the account's name at the payment company: random, made when first asked for, and the
	// same from then on. When the account is deleted it is noted, in the same step, as a customer to
	// forget, and nothing else of the account is noted with it.
	ShopID(ctx context.Context, id int64) (string, error)
	// HeldShopID is ShopID without making one: "" for an account that has none, or is gone.
	HeldShopID(ctx context.Context, id int64) (string, error)
	// OnForgetCustomer sets Forget, which Delete and FinishDeletes give the noted shop_ids to until it
	// answers nil. Without it, or while it fails, they stay noted; that is never an error of Delete's.
	// Call it before the store is used.
	OnForgetCustomer(forget Forget)
	// FinishDeletes does the rest of every deletion that stopped halfway, or says why it cannot. The server
	// calls it when it starts, and every hour.
	FinishDeletes(ctx context.Context) error

	// KeepSession records a refresh token by its jti. after is the token it was given for, "" at a
	// sign-in: the two are then one session, and if that was revoked meanwhile the new token is too.
	// It may be forgotten once it has expired.
	KeepSession(ctx context.Context, jti, after string, id int64, now, expires time.Time) error
	// Rotate spends a token once, by Session.Rotate. One that is not this account's is RotateUnknown.
	Rotate(ctx context.Context, jti string, id int64, now time.Time) (Rotation, error)
	// Revoke ends the session a token belongs to: every token of it is then useless, those spent before
	// and after this one too. An unknown one is not an error.
	Revoke(ctx context.Context, jti string, id int64, now time.Time) error

	// KeepCode adds a code for a new password, for CodeLife. Those from before go on working: else
	// whoever knows an address could make the owner's code useless by asking for another.
	KeepCode(ctx context.Context, id int64, hash string, now time.Time) error
	// HasCode tells whether a code works at this moment. No account has none.
	HasCode(ctx context.Context, id int64, hash string, now time.Time) (bool, error)
	// UseCode is SetPassword for a code, and takes all codes of the account away, and every identity that
	// does not confirm its address (Identity.Confirms). ErrNoReset if the code does not work, or the
	// address or the password is no longer the one in u.
	UseCode(ctx context.Context, u models.User, code, hash string, now time.Time) error

	// Take spends one of each use, or none when one of them has nothing left: then wait says how long
	// until it has. A row whose moment has passed may be forgotten.
	Take(ctx context.Context, now time.Time, uses ...Use) (wait time.Duration, err error)
	// Spent tells whether Take would refuse the use, and spends nothing.
	Spent(ctx context.Context, now time.Time, use Use) (bool, error)
	// GiveBack returns what Take spent.
	GiveBack(ctx context.Context, uses ...Use) error
}
