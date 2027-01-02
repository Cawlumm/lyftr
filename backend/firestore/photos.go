//go:build firestore

package firestore

import (
	"context"
	"time"

	fs "cloud.google.com/go/firestore"
	pb "cloud.google.com/go/firestore/apiv1/firestorepb"
	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/phonephotos"
)

// Photos is the Firestore side of phonephotos.Store.
type Photos struct{ *DB }

var _ phonephotos.Store = Photos{}

// A photo is two documents, written and deleted in one step: a read is paid for by the document, and a
// thumbnail must not bring the full photo with it.
type photo struct {
	Thumb   []byte    `firestore:"thumb"`
	Bytes   int       `firestore:"bytes"` // of the full photo
	Created time.Time `firestore:"created"`
}

type photoFile struct {
	Body []byte `firestore:"body"`
}

func (d *DB) photos(uid int64) *fs.CollectionRef     { return d.person(uid).Collection("photos") }
func (d *DB) photoFiles(uid int64) *fs.CollectionRef { return d.person(uid).Collection("photo_files") }

// Put counts the photos there are in the transaction that writes. No count is kept on the account: a
// version of the server that does not know it writes the account whole and would drop it.
func (s Photos) Put(ctx context.Context, uid int64, p phonephotos.Photo) (added bool, err error) {
	if !phonephotos.ValidID(p.ID) {
		return false, phonephotos.ErrID
	}
	err = s.do(ctx, func(tx *fs.Transaction) error {
		added = false
		if _, err := readPerson(tx.Get(s.person(uid))); err != nil {
			return err
		}
		ref := s.photos(uid).Doc(p.ID)
		if _, err := tx.Get(ref); !missing(err) {
			return err // nil when it is there
		}
		counted, err := s.photos(uid).NewAggregationQuery().WithCount("n").Transaction(tx).Get(ctx)
		if err != nil {
			return err
		}
		if n, _ := counted["n"].(*pb.Value); n.GetIntegerValue() >= phonephotos.MaxPhotos {
			return phonephotos.ErrFull
		}
		added = true
		if err := tx.Create(ref, photo{p.Thumb, len(p.Full), time.Now()}); err != nil {
			return err
		}
		return tx.Set(s.photoFiles(uid).Doc(p.ID), photoFile{p.Full})
	})
	if err != nil {
		added = false
		if err == accounts.ErrNone {
			err = phonephotos.ErrNobody
		}
	}
	return added, err
}

func (s Photos) Has(ctx context.Context, uid int64, id string) (bool, error) {
	if !phonephotos.ValidID(id) {
		return false, nil
	}
	_, err := s.photos(uid).Doc(id).Get(ctx)
	if missing(err) {
		return false, nil
	}
	return err == nil, err
}

func (s Photos) IDs(ctx context.Context, uid int64) ([]string, error) {
	found, err := s.photos(uid).Select().Documents(ctx).GetAll()
	if err != nil {
		return nil, err
	}
	ids := make([]string, len(found)) // by id, which is the order of a query that names none
	for i, f := range found {
		ids[i] = f.Ref.ID
	}
	return ids, nil
}

func (s Photos) Get(ctx context.Context, uid int64, id string, thumb bool) ([]byte, error) {
	if !phonephotos.ValidID(id) {
		return nil, phonephotos.ErrNone
	}
	from := s.photoFiles(uid)
	if thumb {
		from = s.photos(uid)
	}
	snap, err := from.Doc(id).Get(ctx)
	if missing(err) {
		return nil, phonephotos.ErrNone
	}
	if err != nil {
		return nil, err
	}
	if thumb {
		var p photo
		err = snap.DataTo(&p)
		return p.Thumb, err
	}
	var f photoFile
	err = snap.DataTo(&f)
	return f.Body, err
}

func (s Photos) Delete(ctx context.Context, uid int64, id string) error {
	if !phonephotos.ValidID(id) {
		return nil
	}
	return s.do(ctx, func(tx *fs.Transaction) error {
		if err := tx.Delete(s.photos(uid).Doc(id)); err != nil {
			return err
		}
		return tx.Delete(s.photoFiles(uid).Doc(id))
	})
}
