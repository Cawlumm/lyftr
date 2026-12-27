//go:build firestore

package firestore

import (
	"context"
	"errors"
	"fmt"
	"math"

	fs "cloud.google.com/go/firestore"
	"github.com/Cawlumm/lyftr-backend/phonesync"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// Sync is the Firestore side of phonesync.Store.
type Sync struct {
	*DB
	marked func() // for a test: called between the first step of Replace and the next
}

var _ phonesync.Store = Sync{}

// syncState is the state of an account's log. It lies in the account, which a push must read anyway to
// know that it is still there.
type syncState struct {
	Epoch  string `firestore:"epoch"`
	Seq    int64  `firestore:"seq"`
	Tidied int64  `firestore:"tidied"`
	// Tidies counts the replaces begun, and Unfinished is set from the first step of one to its last.
	Tidies     int64  `firestore:"tidies"`
	Unfinished bool   `firestore:"unfinished"`
	Push       string `firestore:"push"` // the id of the newest one
	size
}

// size is what a parcel, or all of them, takes.
type size struct {
	Bytes int64 `firestore:"bytes"`
	Text  int64 `firestore:"text"`
	Docs  int64 `firestore:"docs"`
}

func (s *size) add(o size) { s.Bytes, s.Text, s.Docs = s.Bytes+o.Bytes, s.Text+o.Text, s.Docs+o.Docs }

type parcel struct {
	Seq int64 `firestore:"seq"`
	size
	Body []byte `firestore:"body"`
	// Tidy is the number of the replace that wrote it. Firestore leaves the time of a document alone when a
	// write changes nothing in it, and another server that is tidying could then not tell that this one was
	// kept: it would delete it. With this every write changes something.
	Tidy int64 `firestore:"tidy"`
}

func pack(p phonesync.Parcel) parcel {
	return parcel{Seq: p.Seq, size: size{int64(len(p.Body)), int64(p.Size), int64(p.Docs)}, Body: p.Body}
}

func (s syncState) log() phonesync.Log {
	return phonesync.Log{Epoch: s.Epoch, Seq: s.Seq, Tidied: s.Tidied, Tidies: s.Tidies, Unfinished: s.Unfinished}
}

func (d *DB) parcels(uid int64) *fs.CollectionRef { return d.person(uid).Collection("parcels") }

func (d *DB) parcel(uid, seq int64) *fs.DocumentRef {
	return d.parcels(uid).Doc(fmt.Sprintf("%012d", seq))
}

func (s Sync) Log(ctx context.Context, uid int64) (phonesync.Log, error) {
	p, err := readPerson(s.person(uid).Get(ctx))
	return p.Sync.log(), changed(err, nil)
}

// change runs fn on the state of an account's log and stores what it made of it, unless it says keep.
func (s Sync) change(ctx context.Context, uid int64, fn func(tx *fs.Transaction, st *syncState) (keep bool, err error)) error {
	return changed(s.do(ctx, func(tx *fs.Transaction) error {
		p, err := readPerson(tx.Get(s.person(uid)))
		if err != nil {
			return err
		}
		if keep, err := fn(tx, &p.Sync); err != nil || keep {
			return err
		}
		return tx.Update(s.person(uid), []fs.Update{{Path: "sync", Value: p.Sync}})
	}), phonesync.ErrNobody)
}

func (s Sync) Append(ctx context.Context, uid int64, push string, p phonesync.Parcel) (log phonesync.Log, added bool, err error) {
	err = s.change(ctx, uid, func(tx *fs.Transaction, st *syncState) (bool, error) {
		added = false
		fresh := st.Epoch == ""
		if fresh {
			st.Epoch = random(8)
		}
		if st.Push == push && !fresh {
			log = st.log()
			return true, nil
		}
		p.Seq = st.Seq + 1
		row := pack(p)
		st.add(row.size)
		if st.Bytes > phonesync.MaxStored || st.Text > phonesync.MaxText || st.Docs > phonesync.MaxDocs {
			return true, phonesync.ErrFull
		}
		st.Seq, st.Push = p.Seq, push
		log, added = st.log(), true
		return false, tx.Create(s.parcel(uid, p.Seq), row)
	})
	if err != nil {
		return phonesync.Log{}, false, err
	}
	return log, added, nil
}

func (s Sync) Since(ctx context.Context, uid int64, after, upTo int64, limit, text int) ([]phonesync.Parcel, error) {
	if after >= upTo {
		return nil, nil // it would still cost a read
	}
	q := s.parcels(uid).Where("seq", ">", after).OrderBy("seq", fs.Asc).Limit(limit)
	if upTo < math.MaxInt64 {
		q = q.Where("seq", "<=", upTo)
	}
	it := q.Documents(ctx)
	defer it.Stop()
	var out []phonesync.Parcel
	for text > 0 {
		snap, err := it.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return nil, err
		}
		var p parcel
		if err := snap.DataTo(&p); err != nil {
			return nil, err
		}
		out = append(out, phonesync.Parcel{Seq: p.Seq, Docs: int(p.Docs), Size: int(p.Text), Body: p.Body})
		text -= int(p.Text)
	}
	return out, nil
}

// errOvertaken: another server changed the parcels of a log that this one was tidying. Nothing is lost:
// some documents are there twice until the next time.
var errOvertaken = errors.New("another server is tidying this log")

// Replace cannot do it all at once: a request to Firestore may have 10 MB, a log 20. So it first says
// that the log is tidied, which stops everybody who read it before; then writes the new parcels, each in
// place of the old one with its number; and only then deletes the others. Each is written or deleted
// only if it is still as it was when the log was marked. Without that a server that is slow, and was
// overtaken by one that tidied the log again, would delete what the other has just moved there.
//
// Parcels are written lowest number first. When two servers do this at once, one that has moved a document
// to a low number has then changed a parcel the other wants to delete, before it drops the document from a
// higher one.
func (s Sync) Replace(ctx context.Context, uid int64, was phonesync.Log, upTo int64, parcels []phonesync.Parcel) error {
	var old map[string]fs.Precondition
	var stale bool
	err := s.change(ctx, uid, func(tx *fs.Transaction, st *syncState) (bool, error) {
		if stale = st.Epoch == "" || st.Tidied != was.Tidied || st.Tidies != was.Tidies; stale {
			return true, nil
		}
		found, err := tx.Documents(s.parcels(uid).Where("seq", "<=", upTo).Select()).GetAll()
		if err != nil {
			return true, err
		}
		old = make(map[string]fs.Precondition, len(found))
		for _, f := range found {
			old[f.Ref.ID] = asItWas(f)
		}
		st.Tidied, st.Unfinished = upTo, true
		st.Tidies++
		return false, nil
	})
	if errors.Is(err, phonesync.ErrNobody) || (err == nil && stale) {
		return nil
	}
	if err != nil {
		return err
	}
	if s.marked != nil {
		s.marked()
	}
	for _, p := range parcels {
		ref, row := s.parcel(uid, p.Seq), pack(p)
		same, ok := old[ref.ID]
		if !ok {
			return fmt.Errorf("parcel %d was made from none with its number", p.Seq)
		}
		if _, err := ref.Update(ctx, []fs.Update{
			{Path: "bytes", Value: row.Bytes}, {Path: "text", Value: row.Text}, {Path: "docs", Value: row.Docs}, {Path: "body", Value: row.Body},
			{Path: "tidy", Value: was.Tidies + 1},
		}, same); err != nil {
			return overtaken(err)
		}
		delete(old, ref.ID)
	}
	if err := s.do(ctx, func(tx *fs.Transaction) error {
		for id, same := range old {
			if err := tx.Delete(s.parcels(uid).Doc(id), same); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return overtaken(err)
	}
	// Counted, not worked out from what was removed: so a replace that stopped halfway leaves no
	// mistake that stays.
	return s.change(ctx, uid, func(tx *fs.Transaction, st *syncState) (bool, error) {
		found, err := tx.Documents(s.parcels(uid).Select("bytes", "text", "docs")).GetAll()
		if err != nil {
			return true, err
		}
		st.size = size{}
		for _, f := range found {
			var p parcel
			if err := f.DataTo(&p); err != nil {
				return true, err
			}
			st.add(p.size)
		}
		if st.Tidies == was.Tidies+1 { // else another server has begun one, which is not done
			st.Unfinished = false
		}
		return false, nil
	})
}

// asItWas holds a write back when the document has changed since.
func asItWas(s *fs.DocumentSnapshot) fs.Precondition { return fs.LastUpdateTime(s.UpdateTime) }

func overtaken(err error) error {
	if c := status.Code(err); c == codes.FailedPrecondition || c == codes.NotFound {
		return errOvertaken
	}
	return err
}

func (s Sync) Renew(ctx context.Context, uid int64, was string) (log phonesync.Log, err error) {
	err = s.change(ctx, uid, func(_ *fs.Transaction, st *syncState) (bool, error) {
		same := st.Epoch != "" && st.Epoch != was
		if !same {
			st.Epoch = random(8)
		}
		log = st.log()
		return same, nil
	})
	if err != nil {
		return phonesync.Log{}, err
	}
	return log, nil
}
