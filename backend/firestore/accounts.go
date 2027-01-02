//go:build firestore

package firestore

import (
	"context"
	"errors"
	"log"
	"maps"
	"math/rand/v2"
	"slices"
	"time"

	fs "cloud.google.com/go/firestore"
	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/google/uuid"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// Accounts is the Firestore side of accounts.Store.
type Accounts struct{ *DB }

var _ accounts.Store = Accounts{}

func (p person) user(id int64) models.User {
	return models.User{ID: id, Email: p.Email, Password: p.Password, TokenVersion: p.Version, ConsentAt: p.Consent, CreatedAt: p.Created, UpdatedAt: p.Updated}
}

type address struct {
	Person int64 `firestore:"person"`
}

func (a Accounts) Create(ctx context.Context, email, hash string, consentAt *time.Time, with ...accounts.Identity) (models.User, error) {
	if hash == "" {
		return models.User{}, accounts.ErrEmptyHash
	}
	// Any number up to MaxID, so that one is not used again: Firestore has no counter that is cheap, and
	// numbers in a row would all be written to one place.
	id := rand.Int64N(accounts.MaxID) + 1
	now := time.Now().UTC()
	p := person{Email: email, Password: hash, Version: 1, Consent: consentAt, Created: now, Updated: now, Social: map[string]link{}}
	for _, i := range with {
		p.Social[i.Provider] = link{i.Subject, i.Email, i.Added}
	}
	err := a.do(ctx, func(tx *fs.Transaction) error {
		if done, err := free(tx, a.email(email), id, accounts.ErrEmailTaken); err != nil || done {
			return err
		}
		for _, i := range with {
			if _, err := free(tx, a.identity(i.Provider, i.Subject), id, accounts.ErrIdentityTaken); err != nil {
				return err
			}
		}
		for _, i := range with {
			if err := tx.Create(a.identity(i.Provider, i.Subject), address{id}); err != nil {
				return err
			}
		}
		if err := tx.Create(a.email(email), address{id}); err != nil {
			return err
		}
		return tx.Create(a.person(id), p)
	})
	if err != nil {
		return models.User{}, err
	}
	return p.user(id), nil
}

// free answers refusal for an address or identity that another account has, and tells whether this one has it already. That
// happens when a transaction was stored and the answer got lost: it is then run again.
func free(tx *fs.Transaction, ref *fs.DocumentRef, id int64, refusal error) (ours bool, err error) {
	var at address
	s, err := tx.Get(ref)
	taken, err := read(s, err, &at)
	if err == nil && taken && at.Person != id {
		err = refusal
	}
	return taken, err
}

func (a Accounts) ByEmail(ctx context.Context, email string) (models.User, error) {
	var at address
	s, err := a.email(email).Get(ctx)
	if ok, err := read(s, err, &at); err != nil {
		return models.User{}, err
	} else if !ok {
		at.Person = 0 // nobody's: looked up all the same, so that the time does not tell that there is none
	}
	u, err := a.ByID(ctx, at.Person)
	if err == nil && accounts.Key(u.Email) != accounts.Key(email) { // it moved between the two reads
		return models.User{}, accounts.ErrNone
	}
	return u, err
}

func (a Accounts) ByID(ctx context.Context, id int64) (models.User, error) {
	p, err := readPerson(a.person(id).Get(ctx))
	if err != nil {
		return models.User{}, err
	}
	return p.user(id), nil
}

func (a Accounts) Version(ctx context.Context, id int64) (int, error) {
	u, err := a.ByID(ctx, id)
	return u.TokenVersion, err
}

// change reads an account and stores what fn made of it, once: when it was stored and only the answer got
// lost, the transaction is run again and finds its own mark. What fn set the first time then stands.
func (a Accounts) change(ctx context.Context, id int64, fn func(tx *fs.Transaction, p *person) error) error {
	mark := random(8)
	return a.do(ctx, func(tx *fs.Transaction) error {
		p, err := readPerson(tx.Get(a.person(id)))
		if err != nil || p.Change == mark {
			return err
		}
		if err := fn(tx, &p); err != nil {
			return err
		}
		p.Change = mark
		return tx.Set(a.person(id), p)
	})
}

// changed is what ErrNone means where the caller had read the account before.
func changed(err, instead error) error {
	if errors.Is(err, accounts.ErrNone) {
		return instead
	}
	return err
}

func (p *person) setPassword(hash string) {
	p.Password, p.Updated = hash, time.Now().UTC()
	p.Version++
}

// dropUnconfirmed takes away what accounts.Identity.Confirms does not hold for, but not keep.
// It only writes, so it comes after every read of the transaction.
func (a Accounts) dropUnconfirmed(tx *fs.Transaction, p *person, keep accounts.Identity) error {
	for provider, l := range p.Social {
		if i := (accounts.Identity{Provider: provider, Subject: l.Subject, Email: l.Email}); i.Same(keep) || i.Confirms(p.Email) {
			continue
		}
		if err := tx.Delete(a.identity(provider, l.Subject)); err != nil {
			return err
		}
		delete(p.Social, provider)
	}
	return nil
}

func (a Accounts) SetPassword(ctx context.Context, id int64, was, hash string, keep accounts.Identity) (version int, err error) {
	if hash == "" {
		return 0, accounts.ErrEmptyHash
	}
	err = a.change(ctx, id, func(tx *fs.Transaction, p *person) error {
		if p.Password != was {
			return accounts.ErrPasswordChanged
		}
		p.setPassword(hash)
		version = p.Version
		return a.dropUnconfirmed(tx, p, keep)
	})
	if err != nil {
		return 0, changed(err, accounts.ErrPasswordChanged)
	}
	return version, nil
}

func (a Accounts) SetEmail(ctx context.Context, id int64, was, email string) (u models.User, err error) {
	err = a.change(ctx, id, func(tx *fs.Transaction, p *person) error {
		moves := accounts.Key(p.Email) != accounts.Key(email)
		if moves {
			if _, err := free(tx, a.email(email), id, accounts.ErrEmailTaken); err != nil {
				return err
			}
		}
		if p.Password != was {
			return accounts.ErrPasswordChanged
		}
		if moves {
			if err := errors.Join(tx.Delete(a.email(p.Email)), tx.Create(a.email(email), address{id})); err != nil {
				return err
			}
			p.Version++
		}
		p.Email, p.Updated = email, time.Now().UTC()
		u = p.user(id)
		return nil
	})
	if err != nil {
		return models.User{}, changed(err, accounts.ErrPasswordChanged)
	}
	return u, nil
}

func (a Accounts) ByIdentity(ctx context.Context, provider, subject string) (models.User, error) {
	var at address
	s, err := a.identity(provider, subject).Get(ctx)
	if ok, err := read(s, err, &at); err != nil {
		return models.User{}, err
	} else if !ok {
		return models.User{}, accounts.ErrNone
	}
	p, err := readPerson(a.person(at.Person).Get(ctx))
	if err == nil && p.Social[provider].Subject != subject { // it went between the two reads
		err = accounts.ErrNone
	}
	if err != nil {
		return models.User{}, err
	}
	return p.user(at.Person), nil
}

func (a Accounts) Identities(ctx context.Context, id int64) (all []accounts.Identity, err error) {
	p, err := readPerson(a.person(id).Get(ctx))
	if err != nil {
		return nil, changed(err, nil)
	}
	for _, provider := range slices.Sorted(maps.Keys(p.Social)) {
		l := p.Social[provider]
		all = append(all, accounts.Identity{Provider: provider, Subject: l.Subject, Email: l.Email, Added: l.Added})
	}
	return all, nil
}

func (a Accounts) Join(ctx context.Context, id int64, was string, with accounts.Identity) error {
	ref := a.identity(with.Provider, with.Subject)
	return changed(a.change(ctx, id, func(tx *fs.Transaction, p *person) error {
		if p.Password != was {
			return accounts.ErrPasswordChanged
		}
		ours, err := free(tx, ref, id, accounts.ErrIdentityTaken)
		if err != nil {
			return err
		}
		if before, ok := p.Social[with.Provider]; ok && before.Subject != with.Subject {
			if err := tx.Delete(a.identity(with.Provider, before.Subject)); err != nil {
				return err
			}
		}
		if p.Social == nil {
			p.Social = map[string]link{}
		}
		p.Social[with.Provider] = link{with.Subject, with.Email, with.Added}
		if ours {
			return nil
		}
		return tx.Create(ref, address{id})
	}), accounts.ErrPasswordChanged)
}

func (a Accounts) EndSessions(ctx context.Context, id int64) error {
	return changed(a.change(ctx, id, func(_ *fs.Transaction, p *person) error {
		p.Version++
		return nil
	}), nil)
}

func (a Accounts) Delete(ctx context.Context, id int64) error {
	p, err := readPerson(a.person(id).Get(ctx))
	if err != nil && !errors.Is(err, accounts.ErrNone) {
		return err
	}
	// Asked for anew only to know whom to tell: remove notes it by what it reads itself.
	err = a.remove(ctx, id)
	if p.ShopID != "" && (err == nil || errors.Is(err, errOutside)) {
		if err := a.forgetNotes(context.WithoutCancel(ctx), []accounts.Gone{{ShopID: p.ShopID}}); err != nil {
			log.Printf("deleted account %d, its customer to be forgotten later: %v", id, err)
		}
	}
	if errors.Is(err, errOutside) {
		if errors.Is(err, accounts.ErrLater) {
			return nil // as asked (the program's delete-account): the server does it
		}
		log.Printf("deleted account %d, finishing later: %v", id, err)
		return nil
	}
	return err
}

func (a Accounts) OnDelete(outside accounts.Outside) { a.outside = outside }

func (a Accounts) OnForgetCustomer(forget accounts.Forget) { a.forget = forget }

func (a Accounts) ShopID(ctx context.Context, id int64) (shopID string, err error) {
	p, err := readPerson(a.person(id).Get(ctx))
	if err != nil || p.ShopID != "" {
		return p.ShopID, err
	}
	err = a.change(ctx, id, func(_ *fs.Transaction, p *person) error {
		if p.ShopID == "" {
			p.ShopID = uuid.NewString()
		}
		shopID = p.ShopID
		return nil
	})
	if err != nil {
		return "", err
	}
	return shopID, nil
}

func (a Accounts) HeldShopID(ctx context.Context, id int64) (string, error) {
	p, err := readPerson(a.person(id).Get(ctx))
	return p.ShopID, changed(err, nil)
}

// Held is what an account holds, for whoever is about to delete it.
type Held struct {
	// Documents and Bytes are of the log of its phones, where one document can be there more than once.
	Documents, Bytes int64
	Sessions         int
	Photos           int
}

func (a Accounts) Held(ctx context.Context, id int64) (Held, error) {
	p, err := readPerson(a.person(id).Get(ctx))
	if err != nil {
		return Held{}, err
	}
	found, err := a.c.Collection("sessions").Where("person", "==", id).Select().Documents(ctx).GetAll()
	if err != nil {
		return Held{}, err
	}
	photos, err := Photos{a.DB}.IDs(ctx, id)
	return Held{p.Sync.Docs, p.Sync.Bytes, len(found), len(photos)}, err
}

func (a Accounts) KeepSession(ctx context.Context, jti, after string, id int64, _, expires time.Time) error {
	err := a.do(ctx, func(tx *fs.Transaction) error {
		if _, err := readPerson(tx.Get(a.person(id))); err != nil {
			return err
		}
		s := session{Person: id, First: jti, Expires: expires}
		if after != "" {
			var before session
			snap, err := tx.Get(a.session(after))
			if ok, err := read(snap, err, &before); err != nil {
				return err
			} else if ok && before.Person == id {
				s.First, s.Revoked = before.First, before.Revoked
			}
		}
		return tx.Create(a.session(jti), s)
	})
	if status.Code(err) == codes.AlreadyExists { // stored already, see free: no two tokens have one jti
		return nil
	}
	return err
}

func (a Accounts) Rotate(ctx context.Context, jti string, id int64, now time.Time) (r accounts.Rotation, err error) {
	ref := a.session(jti)
	err = a.do(ctx, func(tx *fs.Transaction) error {
		var s session
		snap, err := tx.Get(ref)
		if ok, err := read(snap, err, &s); err != nil {
			return err
		} else if !ok || s.Person != id {
			r = accounts.RotateUnknown
			return nil
		}
		held := accounts.Session{Used: s.Used, Revoked: s.Revoked}
		if r = held.Rotate(now); r != accounts.RotateOK {
			return nil
		}
		return tx.Update(ref, []fs.Update{{Path: "used", Value: held.Used}})
	})
	return r, err
}

// Revoke reads the token it is given in the same transaction as those of its session, which KeepSession
// reads before it adds one: the two cannot pass each other.
func (a Accounts) Revoke(ctx context.Context, jti string, id int64, now time.Time) error {
	return a.do(ctx, func(tx *fs.Transaction) error {
		var ended session
		snap, err := tx.Get(a.session(jti))
		if ok, err := read(snap, err, &ended); err != nil || !ok || ended.Person != id {
			return err
		}
		all, err := tx.Documents(a.c.Collection("sessions").Where("first", "==", ended.First)).GetAll()
		if err != nil {
			return err
		}
		for _, s := range all {
			if err := tx.Update(s.Ref, []fs.Update{{Path: "revoked", Value: now}}); err != nil {
				return err
			}
		}
		return nil
	})
}

func (a Accounts) KeepCode(ctx context.Context, id int64, hash string, now time.Time) error {
	return a.change(ctx, id, func(_ *fs.Transaction, p *person) error {
		held := map[string]time.Time{hash: now.Add(accounts.CodeLife)}
		for code, until := range p.Codes {
			if until.After(now) {
				held[code] = until
			}
		}
		p.Codes = held
		return nil
	})
}

func (a Accounts) HasCode(ctx context.Context, id int64, hash string, now time.Time) (bool, error) {
	p, err := readPerson(a.person(id).Get(ctx))
	return p.Codes[hash].After(now), changed(err, nil)
}

func (a Accounts) UseCode(ctx context.Context, u models.User, code, hash string, now time.Time) error {
	if hash == "" {
		return accounts.ErrEmptyHash
	}
	return changed(a.change(ctx, u.ID, func(tx *fs.Transaction, p *person) error {
		if !p.Codes[code].After(now) || p.Email != u.Email || p.Password != u.Password {
			return accounts.ErrNoReset
		}
		p.setPassword(hash)
		p.Codes = nil
		return a.dropUnconfirmed(tx, p, accounts.Identity{})
	}), accounts.ErrNoReset)
}

func (a Accounts) Take(ctx context.Context, now time.Time, uses ...accounts.Use) (wait time.Duration, err error) {
	refs := make([]*fs.DocumentRef, len(uses))
	for i, u := range uses {
		refs[i] = a.limit(u)
	}
	mark := random(8) // as in change: a use whose answer got lost must not be refused as a second one
	err = a.do(ctx, func(tx *fs.Transaction) error {
		found, err := tx.GetAll(refs)
		if err != nil {
			return err
		}
		next := make([]limit, len(uses))
		for i, u := range uses {
			var l limit
			if found[i].Exists() {
				if err := found[i].DataTo(&l); err != nil {
					return err
				}
			}
			if l.Mark == mark {
				wait = 0
				return nil
			}
			next[i].Mark = mark
			if next[i].Whole, wait = u.Take(l.Whole, now); wait > 0 {
				return nil
			}
		}
		for i := range uses {
			if err := tx.Set(refs[i], next[i]); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return wait, nil
}

func (a Accounts) Spent(ctx context.Context, now time.Time, use accounts.Use) (bool, error) {
	var l limit
	s, err := a.limit(use).Get(ctx)
	if _, err := read(s, err, &l); err != nil {
		return false, err
	}
	_, wait := use.Take(l.Whole, now)
	return wait > 0, nil
}

func (a Accounts) GiveBack(ctx context.Context, uses ...accounts.Use) error {
	refs := make([]*fs.DocumentRef, len(uses))
	for i, u := range uses {
		refs[i] = a.limit(u)
	}
	return a.do(ctx, func(tx *fs.Transaction) error {
		found, err := tx.GetAll(refs)
		if err != nil {
			return err
		}
		for i, s := range found {
			var l limit
			if !s.Exists() {
				continue
			}
			if err := s.DataTo(&l); err != nil {
				return err
			}
			if err := tx.Set(refs[i], limit{Whole: l.Whole.Add(-uses[i].Every)}); err != nil {
				return err
			}
		}
		return nil
	})
}
