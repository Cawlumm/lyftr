package phonesync

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"hash/maphash"
	"math"
)

// Tidy leaves only the last version of each document in the account's log.
func (s *Server) Tidy(ctx context.Context, uid int64) error {
	s.tidying.Lock()
	defer s.tidying.Unlock()
	return s.tidy(ctx, uid)
}

// tidy never gives a document a lower number than it had: a phone reads on from the number it has
// seen, so a document moved below that would never reach it. A document keeps the first number under
// which its last version came, and parcels are put together under the highest number among them.
//
// It reads the log twice rather than hold it in memory. A push that arrives meanwhile has a higher
// number than upTo and is not touched. When two servers tidy one log at the same
// time, only the first to finish changes it (Replace).
func (s *Server) tidy(ctx context.Context, uid int64) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), tidyTime)
	defer cancel()
	log, err := s.store.Log(ctx, uid)
	upTo := log.Seq
	if err != nil || (upTo == log.Tidied && !log.Unfinished) {
		return err
	}
	last, err := s.newest(ctx, uid, upTo)
	if err != nil {
		return err
	}
	var out []Parcel
	var kept []json.RawMessage
	var size int
	var top int64
	flush := func() {
		if len(kept) > 0 {
			p := squeeze(kept)
			p.Seq = top
			out = append(out, p)
			kept, size = nil, 0
		}
	}
	err = s.each(ctx, uid, upTo, func(seq int64, docs []json.RawMessage) {
		for _, d := range docs {
			if last.take(d) {
				kept, size, top = append(kept, d), size+len(d), seq
			}
		}
		if size >= tidyText { // between parcels only, so that no two get the same number
			flush()
		}
	})
	if err != nil {
		return err
	}
	flush()
	return s.store.Replace(ctx, uid, log, upTo, out)
}

// Current gives the last version of every document the account's phones have sent, deletions too. Two
// versions of one document made in the same moment are both given.
func (s *Server) Current(ctx context.Context, uid int64, emit func(json.RawMessage) error) error {
	log, err := s.store.Log(ctx, uid)
	if err != nil || log.Seq == 0 {
		return err
	}
	last, err := s.newest(ctx, uid, log.Seq)
	if err != nil {
		return err
	}
	var failed error
	// To the end of the log as it is by then, not as it was: a tidy in between moves documents up, and
	// a push may bring a later version of one.
	err = s.each(ctx, uid, math.MaxInt64, func(_ int64, docs []json.RawMessage) {
		for _, d := range docs {
			if failed == nil && (last.take(d) || last.isNewer(d)) {
				failed = emit(d)
			}
		}
	})
	if failed != nil {
		return failed
	}
	return err
}

// newestOf holds, for each document, the moment of its last version and the texts it had then. There
// are two texts when two phones edited it in the same moment: which one stands is the phones' rule,
// not the server's, so both are kept.
type newestOf struct {
	seed maphash.Seed
	docs map[string]*newestDoc
}

type newestDoc struct {
	edited string
	texts  []uint64
}

func (s *Server) newest(ctx context.Context, uid, upTo int64) (*newestOf, error) {
	n := &newestOf{seed: maphash.MakeSeed(), docs: map[string]*newestDoc{}}
	return n, s.each(ctx, uid, upTo, func(_ int64, docs []json.RawMessage) {
		for _, d := range docs {
			var h head
			_ = json.Unmarshal(d, &h) // read once already, when it came
			text := maphash.Bytes(n.seed, d)
			switch was := n.docs[h.UID]; {
			case was == nil || h.Edited > was.edited:
				n.docs[h.UID] = &newestDoc{h.Edited, []uint64{text}}
			case h.Edited == was.edited && !was.has(text, false):
				was.texts = append(was.texts, text)
			}
		}
	})
}

// take says whether this is a last version not taken before.
func (n *newestOf) take(d json.RawMessage) bool {
	var h head
	_ = json.Unmarshal(d, &h)
	was := n.docs[h.UID]
	return was != nil && h.Edited == was.edited && was.has(maphash.Bytes(n.seed, d), true)
}

func (n *newestOf) isNewer(d json.RawMessage) bool {
	var h head
	_ = json.Unmarshal(d, &h)
	was := n.docs[h.UID]
	return was == nil || h.Edited > was.edited
}

func (d *newestDoc) has(text uint64, remove bool) bool {
	for i, t := range d.texts {
		if t == text {
			if remove {
				d.texts = append(d.texts[:i], d.texts[i+1:]...)
			}
			return true
		}
	}
	return false
}

func (s *Server) each(ctx context.Context, uid, upTo int64, fn func(seq int64, docs []json.RawMessage)) error {
	for after := int64(0); after < upTo; {
		parcels, err := s.store.Since(ctx, uid, after, upTo, pageParcels, pageText)
		if err != nil || len(parcels) == 0 {
			return err
		}
		for _, p := range parcels {
			var text bytes.Buffer
			if err := expand(&text, p); err != nil {
				return fmt.Errorf("parcel %d: %w", p.Seq, err)
			}
			var docs []json.RawMessage
			if err := json.Unmarshal(text.Bytes(), &docs); err != nil {
				return fmt.Errorf("parcel %d: %w", p.Seq, ErrUnreadable)
			}
			fn(p.Seq, docs)
		}
		after = parcels[len(parcels)-1].Seq
	}
	return nil
}
