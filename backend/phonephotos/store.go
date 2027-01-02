// Package phonephotos keeps the photos an account's phones put on their own exercises: two JPEGs under an
// id the phone made. Which exercise has which photo is a synced document (docs/guides/sync.md), so the
// server knows nothing of it.
package phonephotos

import (
	"context"
	"errors"
	"regexp"
)

var (
	// ErrNobody: the account went away while its request was being answered.
	ErrNobody = errors.New("phonephotos: no such account")
	// ErrFull: the account has MaxPhotos already.
	ErrFull = errors.New("phonephotos: account full")
	// ErrNone: the account has no photo with that id.
	ErrNone = errors.New("phonephotos: no such photo")
	// ErrID: the id is not one a phone makes.
	ErrID = errors.New("phonephotos: not a photo id")
)

const (
	// MaxPhotos is how many photos one account may hold.
	MaxPhotos = 200
	// MaxStored is the largest full photo kept: a document in Firestore holds at most 1 MiB.
	MaxStored = 900 << 10
)

var id = regexp.MustCompile(`^[0-9a-f]{32}$`)

// ValidID tells whether a phone can have made this id. Nothing else reaches a database.
func ValidID(s string) bool { return id.MatchString(s) }

// Photo is one photo, both renditions JPEG.
type Photo struct {
	ID          string
	Full, Thumb []byte
}

// Store is all that the photos need of a database. contract_test.go says what an implementation must
// do, and runs against every one there is. Every id is the account's own: the same one under two accounts
// is two photos. An account's photos go when the account does.
type Store interface {
	// Put keeps a photo. One whose id is there already is left as it is: added is then false.
	Put(ctx context.Context, uid int64, p Photo) (added bool, err error)
	Has(ctx context.Context, uid int64, id string) (bool, error)
	// IDs lists the account's photos, by id.
	IDs(ctx context.Context, uid int64) ([]string, error)
	// Get is one rendition, or ErrNone.
	Get(ctx context.Context, uid int64, id string, thumb bool) ([]byte, error)
	// Delete removes a photo. One that is not there is no error.
	Delete(ctx context.Context, uid int64, id string) error
}
