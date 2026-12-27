// Package phonesync keeps what an account's phones have in step. The rules it holds to are in
// docs/guides/sync.md.
//
// The server keeps a log: each visit's changed documents, squeezed into one parcel under the
// account's next number. It does not merge them. Every phone does, by one rule.
package phonesync

import (
	"context"
	"errors"
)

var (
	// ErrNobody: the account went away while its request was being answered.
	ErrNobody = errors.New("phonesync: no such account")
	// ErrFull: the parcel would take the account past MaxStored or MaxText.
	ErrFull = errors.New("phonesync: account full")
	// ErrUnreadable: a stored parcel cannot be opened.
	ErrUnreadable = errors.New("phonesync: stored parcel unreadable")
	// ErrReadOnly: the account may receive but not store.
	ErrReadOnly = errors.New("phonesync: account is read-only")
)

const (
	// MaxStored and MaxText are what one account may hold, squeezed and as text. The second is
	// there because a megabyte of one letter squeezes to a kilobyte.
	MaxStored = 20 << 20
	MaxText   = 64 << 20
)

// Log is the state of an account's log. The zero Log is that of an account that never synced.
type Log struct {
	// Epoch names this run of numbers. A new one tells the phones that their number means nothing
	// here any more and that everything they hold must be offered again.
	Epoch string
	// Seq is the number of the newest parcel.
	Seq int64
	// Tidied is what Seq was when the log was last tidied.
	Tidied int64
}

// Parcel is a list of documents, squeezed. Size is its length as text.
type Parcel struct {
	Seq  int64
	Size int
	Body []byte
}

// Store is all that syncing needs of a database. contract_test.go says what an implementation must
// do, and runs against every one there is. An account's log goes when the account does.
type Store interface {
	Log(ctx context.Context, uid int64) (Log, error)
	// Append stores the parcel under the next number and starts the log, with a new epoch, if there
	// is none. A push whose id is that of the newest one is already stored: added is then false.
	Append(ctx context.Context, uid int64, push string, p Parcel) (log Log, added bool, err error)
	// Since lists parcels with after < Seq <= upTo, oldest first. It stops at limit parcels, or once
	// it has text bytes of them, and always gives one if there is one.
	Since(ctx context.Context, uid int64, after, upTo int64, limit, text int) ([]Parcel, error)
	// Replace puts parcels in place of all those up to upTo, and sets Tidied to upTo.
	Replace(ctx context.Context, uid int64, upTo int64, parcels []Parcel) error
	// Renew gives the log a new epoch if it still has the one named, and starts it if there is none.
	Renew(ctx context.Context, uid int64, was string) (Log, error)
}
