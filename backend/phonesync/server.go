package phonesync

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	stdlog "log"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	// maxDocument is one document as text. The largest real one is a workout of 500 sets, about 60 KB.
	maxDocument = 128 << 10
	maxUID      = 64
	// maxAhead is how far in the future an edit may claim to be. An edit from next year would win
	// against every real one until then.
	maxAhead = 48 * time.Hour
	// pageParcels and pageText bound one answer, and with it the memory it takes.
	pageParcels = 200
	pageText    = 1 << 20
	// tidyEvery is how many pushes go by before the log is tidied, tidyText how much text a tidied
	// parcel holds, and tidyTime how long it may take.
	tidyEvery = 200
	// tidyLeaves is how many of the newest parcels a tidy does not touch. An answer to a push leaves
	// out the parcel that push made, so nobody else's documents may be moved into it meanwhile.
	tidyLeaves = 5
	tidyText   = 64 << 10
	tidyTime   = 20 * time.Second
	// fullTidyWait is how soon a full log is tidied again in the hope of room.
	fullTidyWait = time.Hour
)

// Why a document was refused.
type Fault int

const (
	Unreadable Fault = iota + 1
	TooLarge
	ClockAhead
)

// DocumentError is the refusal of a visit because of one document. Nothing of the visit is stored.
type DocumentError struct {
	UID   string
	Fault Fault
}

func (e *DocumentError) Error() string {
	return fmt.Sprintf("phonesync: document refused (%d)", e.Fault)
}

// Visit is what a phone sends: where it stands, and what changed on it.
type Visit struct {
	Epoch string
	After int64
	Push  string
	Docs  []json.RawMessage
}

// Server answers visits.
type Server struct {
	store Store
	// ReadOnly says an account may receive but not store, such as one whose plan has ended. Nil: none is.
	ReadOnly func(ctx context.Context, uid int64) (bool, error)

	tidying sync.Mutex // one at a time: a tidy may hold tens of megabytes
	mu      sync.Mutex
	full    map[int64]time.Time // when a full log was last tidied
	now     func() time.Time
}

func NewServer(store Store) *Server {
	return &Server{store: store, full: map[int64]time.Time{}, now: time.Now}
}

// head is all the server reads of a document.
type head struct {
	UID    string `json:"uid"`
	Edited string `json:"edited_at"`
}

// Visit stores what the phone sent and answers with what is new for it, as a JSON object, or nil
// when nothing is.
func (s *Server) Visit(ctx context.Context, uid int64, v Visit) ([]byte, error) {
	for _, d := range v.Docs {
		if err := s.check(d); err != nil {
			return nil, err
		}
	}
	var log Log
	var err error
	// seen is the newest number that may hold something this phone does not know, and held the newest
	// there was before this visit.
	var seen, held int64
	if len(v.Docs) == 0 {
		if log, err = s.store.Log(ctx, uid); err != nil {
			return nil, err
		}
		seen, held = log.Seq, log.Seq
	} else {
		var added bool
		if log, added, err = s.push(ctx, uid, v); err != nil {
			return nil, err
		}
		seen, held = log.Seq-1, log.Seq
		if added {
			held--
		}
	}
	// A phone that knows a log, or a number, that this server does not has seen a later state of it:
	// the server was put back from a backup.
	if (v.Epoch == log.Epoch && v.After > held) || (v.Epoch != "" && log.Epoch == "") {
		if log, err = s.store.Renew(ctx, uid, log.Epoch); err != nil {
			return nil, err
		}
	}
	after := v.After
	if v.Epoch != log.Epoch {
		after = 0
	} else if len(v.Docs) == 0 && seen <= after {
		return nil, nil
	}
	return s.answer(ctx, uid, log, after, seen)
}

func (s *Server) check(d json.RawMessage) error {
	var h head
	bad := func(f Fault) error {
		if len(h.UID) > maxUID {
			h.UID = ""
		}
		return &DocumentError{UID: h.UID, Fault: f}
	}
	if err := json.Unmarshal(d, &h); err != nil || h.UID == "" || len(h.UID) > maxUID || !utf8.Valid(d) {
		return bad(Unreadable)
	}
	if len(d) > maxDocument {
		return bad(TooLarge)
	}
	// The one form phones write. It sorts as text, which is how phones compare it.
	t, err := time.Parse("2006-01-02T15:04:05.000Z", h.Edited)
	if err != nil {
		return bad(Unreadable)
	}
	if t.Sub(s.now()) > maxAhead {
		return bad(ClockAhead)
	}
	return nil
}

func (s *Server) push(ctx context.Context, uid int64, v Visit) (Log, bool, error) {
	if s.ReadOnly != nil {
		switch only, err := s.ReadOnly(ctx, uid); {
		case err != nil:
			return Log{}, false, err
		case only:
			return Log{}, false, ErrReadOnly
		}
	}
	p := squeeze(list(v.Docs))
	log, added, err := s.store.Append(ctx, uid, v.Push, p)
	if errors.Is(err, ErrFull) && s.mayTidyFull(uid) {
		if err := s.Tidy(ctx, uid); err != nil {
			return Log{}, false, err
		}
		return s.store.Append(ctx, uid, v.Push, p)
	}
	if err == nil && added && log.Seq-log.Tidied >= tidyEvery && s.tidying.TryLock() {
		// What was sent is stored already, so a failure here is not the phone's: the next push tries again.
		if err := s.tidy(ctx, uid); err != nil {
			stdlog.Printf("tidying the sync log of user %d: %v", uid, err)
		}
		s.tidying.Unlock()
	}
	return log, added, err
}

// mayTidyFull keeps an account that stays full from having its whole log rewritten at every push.
func (s *Server) mayTidyFull(uid int64) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	for id, at := range s.full {
		if now.Sub(at) >= fullTidyWait {
			delete(s.full, id)
		}
	}
	if _, soon := s.full[uid]; soon {
		return false
	}
	s.full[uid] = now
	return true
}

func (s *Server) answer(ctx context.Context, uid int64, log Log, after, seen int64) ([]byte, error) {
	var parcels []Parcel
	upTo, more := log.Seq, false
	if seen > after {
		var err error
		if parcels, err = s.store.Since(ctx, uid, after, seen, pageParcels, pageText); err != nil {
			return nil, err
		}
		if n := len(parcels); n > 0 && parcels[n-1].Seq < seen {
			upTo, more = parcels[n-1].Seq, true
		}
	}
	var out bytes.Buffer
	fmt.Fprintf(&out, `{"epoch":%q,"seq":%d,"more":%t,"parcels":[`, log.Epoch, upTo, more)
	for i, p := range parcels {
		if i > 0 {
			out.WriteByte(',')
		}
		if err := expand(&out, p); err != nil {
			return nil, fmt.Errorf("parcel %d: %w", p.Seq, err)
		}
	}
	out.WriteString(`]}`)
	return out.Bytes(), nil
}

// list joins documents as they were sent: encoding them again would rewrite characters, and phones
// compare the text of two documents.
func list(docs []json.RawMessage) []byte {
	return append(append([]byte{'['}, bytes.Join(asBytes(docs), []byte{','})...), ']')
}

func asBytes(docs []json.RawMessage) [][]byte {
	out := make([][]byte, len(docs))
	for i, d := range docs {
		out[i] = d
	}
	return out
}
