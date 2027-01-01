//go:build firestore

// Package firestore keeps accounts and what their phones sent in Google Firestore, for a server that
// runs on Google and sleeps between visits. Only a build with the tag firestore has it: the client
// is larger than all the rest of the server.
//
//	people/{id}                  the account, its reset codes and the state of its sync log
//	people/{id}/parcels/{seq}    the log
//	people/{id}/photos/{photo}   a photo of an own exercise: its thumbnail (photos.go)
//	people/{id}/photo_files/{photo} the same photo at its full size
//	emails/{hash of accounts.Key} the account's id, which is what keeps an address unique
//	identities/{hash of provider and subject} the account's id, which keeps one person at one account
//	sessions/{jti}               a refresh token
//	limits/{row}                 a limit somebody has used
//	forget/{shop_id}             a customer of a deleted account, still to be deleted at the payment company
//
// indexes.json holds what must be set on the database: when old sessions and limits go away by
// themselves, and which fields need no index.
package firestore

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"strconv"
	"time"

	fs "cloud.google.com/go/firestore"
	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/phonesync"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// DB is one Firestore database. Accounts, Sync and Photos are its sides.
type DB struct {
	c *fs.Client
	// outside is accounts.Store.OnDelete, forget accounts.Store.OnForgetCustomer.
	outside accounts.Outside
	forget  accounts.Forget
}

// Open connects to a database, "(default)" or another, signed in as the service the program runs as. With
// FIRESTORE_EMULATOR_HOST set it is the emulator there.
func Open(ctx context.Context, project, database string) (*DB, error) {
	c, err := fs.NewClientWithDatabase(ctx, project, database)
	if err != nil {
		return nil, err
	}
	return &DB{c: c}, nil
}

func (d *DB) Close() error { return d.c.Close() }

// person is people/{id}. While Gone is set the account is being deleted, and nothing is left in it but
// what it holds in collections of its own and, with an Outside, Social.
type person struct {
	Email    string     `firestore:"email"`
	Password string     `firestore:"password"`
	Version  int        `firestore:"version"`
	Consent  *time.Time `firestore:"consent"`
	Created  time.Time  `firestore:"created"`
	Updated  time.Time  `firestore:"updated"`
	Gone     bool       `firestore:"gone"`
	Change   string     `firestore:"change"` // the mark of the last one, see Accounts.change
	// Codes is when each reset code runs out, by its hash.
	Codes map[string]time.Time `firestore:"codes"`
	Sync  syncState            `firestore:"sync"`
	// Social is who the person is at each provider, by its name.
	Social map[string]link `firestore:"social"`
	// ShopID is accounts.Store.ShopID, "" until it is first asked for.
	ShopID string `firestore:"shop_id"`
}

// link is an accounts.Identity.
type link struct {
	Subject string    `firestore:"subject"`
	Email   string    `firestore:"email"`
	Added   time.Time `firestore:"added"`
}

type session struct {
	Person  int64     `firestore:"person"`
	First   string    `firestore:"first"` // the token its session began with
	Used    time.Time `firestore:"used"`
	Revoked time.Time `firestore:"revoked"`
	Expires time.Time `firestore:"expires"`
}

type limit struct {
	Whole time.Time `firestore:"whole"`
	Mark  string    `firestore:"mark"` // of the last Accounts.Take
}

func (d *DB) person(id int64) *fs.DocumentRef {
	return d.c.Collection("people").Doc(strconv.FormatInt(id, 10))
}

// email is a hash because the name of a document may turn up in Google's logs, which its contents do not.
// It has no key: who holds a list of addresses could look for them there, but only the owner of the project
// can read those logs, and a key that was lost would leave everybody without their account.
func (d *DB) email(address string) *fs.DocumentRef {
	h := sha256.Sum256([]byte(accounts.Key(address)))
	return d.c.Collection("emails").Doc(hex.EncodeToString(h[:]))
}

// identity is a hash for the same reason as email, and without a key for the same one.
func (d *DB) identity(provider, subject string) *fs.DocumentRef {
	h := sha256.Sum256([]byte(provider + "\x00" + subject))
	return d.c.Collection("identities").Doc(hex.EncodeToString(h[:]))
}

func (d *DB) session(jti string) *fs.DocumentRef { return d.c.Collection("sessions").Doc(jti) }

func (d *DB) customers() *fs.CollectionRef { return d.c.Collection("forget") }

// goneCustomer is a document under forget.
type goneCustomer struct {
	First time.Time `firestore:"first_at"`
	Asked time.Time `firestore:"asked_at"`
	Tried time.Time `firestore:"tried_at"`
}

// forgetNotes asks the payment company about these notes (accounts.ForgetAll).
func (d *DB) forgetNotes(ctx context.Context, notes []accounts.Gone) error {
	return accounts.ForgetAll(ctx, d.forget, notes, func(n accounts.Gone) error {
		_, err := d.customers().Doc(n.ShopID).Set(ctx, goneCustomer{n.First, n.Asked, n.Tried})
		return err
	}, func(shopID string) error {
		_, err := d.customers().Doc(shopID).Delete(ctx)
		return err
	})
}

func (d *DB) limit(u accounts.Use) *fs.DocumentRef { return d.c.Collection("limits").Doc(u.Row()) }

func missing(err error) bool { return status.Code(err) == codes.NotFound }

// do runs fn as one transaction. Firestore runs it again when somebody else was faster, so fn sets what
// it answers anew each time and does nothing outside the database.
func (d *DB) do(ctx context.Context, fn func(tx *fs.Transaction) error) error {
	return d.c.RunTransaction(ctx, func(_ context.Context, tx *fs.Transaction) error { return fn(tx) }, fs.MaxAttempts(20))
}

// read decodes a document into v and tells whether there is one.
func read(s *fs.DocumentSnapshot, err error, v any) (bool, error) {
	if missing(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, s.DataTo(v)
}

// readPerson gives ErrNone for an account that is not there or is being deleted.
func readPerson(s *fs.DocumentSnapshot, err error) (p person, _ error) {
	ok, err := read(s, err, &p)
	if err == nil && (!ok || p.Gone) {
		err = accounts.ErrNone
	}
	return p, err
}

func random(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b) // does not fail
	return hex.EncodeToString(b)
}

// remove deletes an account: first it is made gone for everybody, then what it holds goes, and what says
// that it is gone goes last, so that FinishDeletes finds it after a failure.
//
// The person may hang up, and cannot ask again: the account is gone for them. So it goes on without them.
//
// With an Outside the identities stay in what is left until that has removed them: else errOutside.
//
// A shop_id is noted under forget in the step that makes the account gone.
func (d *DB) remove(ctx context.Context, id int64) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
	defer cancel()
	ref := d.person(id)
	var there bool
	var social map[string]link
	if err := d.do(ctx, func(tx *fs.Transaction) error {
		var p person
		s, err := tx.Get(ref)
		there, err = read(s, err, &p)
		if social = p.Social; d.outside == nil && !p.Gone {
			social = nil // nothing is kept of a deletion nobody will finish
		}
		if err != nil || !there || p.Gone {
			return err
		}
		if err := tx.Delete(d.email(p.Email)); err != nil {
			return err
		}
		for provider, l := range p.Social {
			if err := tx.Delete(d.identity(provider, l.Subject)); err != nil {
				return err
			}
		}
		if p.ShopID != "" {
			if err := tx.Set(d.customers().Doc(p.ShopID), goneCustomer{}); err != nil {
				return err
			}
		}
		left := person{Gone: true}
		if d.outside != nil {
			left.Social = p.Social
		}
		return tx.Set(ref, left)
	}); err != nil || !there {
		return err
	}
	// After a restore this line is what tells who had left (cloudrun/RUNBOOK.md).
	log.Printf("deleted account %d", id)
	for _, q := range []fs.Query{
		d.c.Collection("sessions").Where("person", "==", id),
		ref.Collection("parcels").Query,
		d.photos(id).Query,
	} {
		if err := d.empty(ctx, q); err != nil {
			return err
		}
	}
	// A full photo is most of a megabyte, so few go in one step.
	if err := d.emptyBy(ctx, d.photoFiles(id).Query, 20); err != nil {
		return err
	}
	// Kept by a server with an Outside: a command of the program leaves them to it.
	if d.outside == nil && len(social) > 0 {
		return nil
	}
	var failed error
	for provider, l := range social {
		failed = errors.Join(failed, d.outside(ctx, accounts.Identity{Provider: provider, Subject: l.Subject}))
	}
	if failed != nil {
		return fmt.Errorf("%w: %w", errOutside, failed)
	}
	_, err := ref.Delete(ctx)
	return err
}

// errOutside means that the account is deleted here and accounts.Outside is not done with it.
var errOutside = errors.New("identities left outside")

// empty deletes everything a query finds.
func (d *DB) empty(ctx context.Context, q fs.Query) error { return d.emptyBy(ctx, q, 300) }

// emptyBy is empty with at most so many deletes in a step.
func (d *DB) emptyBy(ctx context.Context, q fs.Query, at int) error {
	for {
		found, err := q.Select().Limit(at).Documents(ctx).GetAll()
		if err != nil || len(found) == 0 {
			return err
		}
		if err := d.do(ctx, func(tx *fs.Transaction) error {
			for _, s := range found {
				if err := tx.Delete(s.Ref); err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			return err
		}
	}
}

// FinishDeletes does the rest of every deletion that stopped halfway. The server calls it when it
// starts, and every hour.
func (d *DB) FinishDeletes(ctx context.Context) error {
	return errors.Join(d.finishRemoves(ctx), d.forgetCustomers(ctx))
}

func (d *DB) forgetCustomers(ctx context.Context) error {
	if d.forget == nil {
		return nil
	}
	found, err := d.customers().Documents(ctx).GetAll()
	if err != nil {
		return err
	}
	all := make([]accounts.Gone, 0, len(found))
	for _, doc := range found {
		var n goneCustomer
		if err := doc.DataTo(&n); err != nil {
			return err
		}
		all = append(all, accounts.Gone{ShopID: doc.Ref.ID, First: n.First, Asked: n.Asked, Tried: n.Tried})
	}
	return d.forgetNotes(ctx, all)
}

func (d *DB) finishRemoves(ctx context.Context) error {
	it := d.c.Collection("people").Where("gone", "==", true).Select().Documents(ctx)
	defer it.Stop()
	var failed error
	for {
		s, err := it.Next()
		if errors.Is(err, iterator.Done) {
			return failed
		}
		if err != nil {
			return errors.Join(failed, err)
		}
		id, err := strconv.ParseInt(s.Ref.ID, 10, 64)
		if err == nil {
			err = d.remove(ctx, id)
		}
		if err == nil {
			log.Printf("finished deleting account %d", id)
		}
		failed = errors.Join(failed, err)
	}
}

// Restored makes a database that was put back from a copy fit to be used: the accounts named are deleted
// again, whose people left after the copy was made, and every log gets a new epoch, so that the phones
// offer all they hold. It may be run again after a failure.
func (d *DB) Restored(ctx context.Context, left []int64) (renewed int, err error) {
	for _, id := range left {
		if err := d.remove(ctx, id); err != nil {
			return 0, fmt.Errorf("deleting account %d: %w", id, err)
		}
	}
	it := d.c.Collection("people").Select("sync.epoch").Documents(ctx)
	defer it.Stop()
	for {
		s, err := it.Next()
		if errors.Is(err, iterator.Done) {
			return renewed, nil
		}
		if err != nil {
			return renewed, err
		}
		var p person
		if err := s.DataTo(&p); err != nil {
			return renewed, err
		}
		if p.Sync.Epoch == "" {
			continue // never synced, or being deleted
		}
		id, err := strconv.ParseInt(s.Ref.ID, 10, 64)
		if err != nil {
			return renewed, err
		}
		if _, err := (Sync{DB: d}).Renew(ctx, id, p.Sync.Epoch); err != nil && !errors.Is(err, phonesync.ErrNobody) {
			return renewed, err
		}
		renewed++
	}
}
