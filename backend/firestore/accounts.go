//go:build firestore

package firestore

import (
	"context"
	"errors"
	"math/rand/v2"
	"time"

	fs "cloud.google.com/go/firestore"
	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/models"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// Accounts is the Firestore side of accounts.Store.
type Accounts struct{ *DB }

var _ accounts.Store = Accounts{}

func (p person) user(id int64) models.User {
	return models.User{ID: id, Email: p.Email, Password: p.Password, TokenVersion: p.Version, CreatedAt: p.Created, UpdatedAt: p.Updated}
}

type address struct {
	Person int64 `firestore:"person"`
}

func (a Accounts) Create(ctx context.Context, email, hash string, consentAt *time.Time) (models.User, error) {
	if hash == "" {
		return models.User{}, accounts.ErrEmptyHash
	}
	// Any number up to MaxID, so that one is not used again: Firestore has no counter that is cheap, and
	// numbers in a row would all be written to one place.
	id := rand.Int64N(accounts.MaxID) + 1
	now := time.Now().UTC()
	p := person{Email: email, Password: hash, Version: 1, Consent: consentAt, Created: now, Updated: now}
	err := a.do(ctx, func(tx *fs.Transaction) error {
		if done, err := free(tx, a.email(email), id); err != nil || done {
			return err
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

// free refuses an address that another account has, and tells whether this one has it already. That
// happens when a transaction was stored and the answer got lost: it is then run again.
func free(tx *fs.Transaction, ref *fs.DocumentRef, id int64) (ours bool, err error) {
	var at address
	s, err := tx.Get(ref)
	taken, err := read(s, err, &at)
	if err == nil && taken && at.Person != id {
		err = accounts.ErrEmailTaken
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

// change reads an account and stores what fn made of it.
func (a Accounts) change(ctx context.Context, id int64, fn func(tx *fs.Transaction, p *person) error) error {
	return a.do(ctx, func(tx *fs.Transaction) error {
		p, err := readPerson(tx.Get(a.person(id)))
		if err != nil {
			return err
		}
		if err := fn(tx, &p); err != nil {
			return err
		}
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

func (a Accounts) SetPassword(ctx context.Context, id int64, was, hash string) (version int, err error) {
	if hash == "" {
		return 0, accounts.ErrEmptyHash
	}
	again := false
	err = a.change(ctx, id, func(_ *fs.Transaction, p *person) error {
		if again && p.Password == hash { // stored already, see free
			version = p.Version
			return nil
		}
		again = true
		if p.Password != was {
			return accounts.ErrPasswordChanged
		}
		p.setPassword(hash)
		version = p.Version
		return nil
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
			if _, err := free(tx, a.email(email), id); err != nil {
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

func (a Accounts) EndSessions(ctx context.Context, id int64) error {
	return changed(a.change(ctx, id, func(_ *fs.Transaction, p *person) error {
		p.Version++
		return nil
	}), nil)
}

func (a Accounts) Delete(ctx context.Context, id int64) error { return a.remove(ctx, id) }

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
	again := false
	return changed(a.change(ctx, u.ID, func(_ *fs.Transaction, p *person) error {
		if again && p.Password == hash { // stored already, see free
			return nil
		}
		again = true
		if !p.Codes[code].After(now) || p.Email != u.Email || p.Password != u.Password {
			return accounts.ErrNoReset
		}
		p.setPassword(hash)
		p.Codes = nil
		return nil
	}), accounts.ErrNoReset)
}

func (a Accounts) Take(ctx context.Context, now time.Time, uses ...accounts.Use) (wait time.Duration, err error) {
	refs := make([]*fs.DocumentRef, len(uses))
	for i, u := range uses {
		refs[i] = a.limit(u)
	}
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
			if err := tx.Set(refs[i], limit{l.Whole.Add(-uses[i].Every)}); err != nil {
				return err
			}
		}
		return nil
	})
}
