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
	// ErrFull: the parcel would take the account past MaxStored, MaxText or MaxDocs.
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
	// MaxDocs is how many documents, old versions included. A tidy and an export keep a few dozen
	// bytes of each in memory. Eating five things a day for twenty years makes 36,500.
	MaxDocs = 100_000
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
	// Tidies and Unfinished are for a side whose Replace takes several steps: how many were begun, and
	// whether the last one stopped halfway, so that the log must be tidied again although nothing is new.
	Tidies     int64
	Unfinished bool
}

// Parcel is a list of documents, squeezed. Docs is how many, and Size their length as text.
type Parcel struct {
	Seq  int64
	Docs int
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
	// Replace puts parcels in place of all those up to upTo, and sets Tidied to upTo. It does nothing
	// if Tidied or Tidies is no longer as in was: another server has tidied the log since parcels was made
	// from it, and putting a document back below where that one moved it would hide it from a phone. Whoever reads
	// meanwhile, or after a failure half way, must find every document of parcels at the number it had
	// or at the one it gets: a side that cannot do it all at once writes a parcel before it deletes
	// those it was made from. Tidied is set no later than the first change can be seen, and Unfinished until
	// the last is made.
	Replace(ctx context.Context, uid int64, was Log, upTo int64, parcels []Parcel) error
	// Renew gives the log a new epoch if it still has the one named, and starts it if there is none.
	Renew(ctx context.Context, uid int64, was string) (Log, error)
}
