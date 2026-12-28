package phonesync

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	stdlog "log"
	"strings"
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
	tidyText  = 64 << 10
	tidyTime  = 20 * time.Second
	// tidyRest is how long a log is left alone after a tidy that failed, or was made for room: without
	// it an account that stays full would have its whole log rewritten at every push.
	tidyRest = time.Hour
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

// LaterError refuses a visit for now.
type LaterError struct{ Wait time.Duration }

func (e *LaterError) Error() string { return "phonesync: not before " + e.Wait.String() }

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
	// MayRead is asked before parcels are read for an answer, and may refuse; Read is then told how many
	// were. Nil: nobody counts. What the visit sent is stored by then, and the same lot sent again is known.
	MayRead func(ctx context.Context, uid int64) error
	Read    func(ctx context.Context, uid int64, parcels int) error

	tidying sync.Mutex // one at a time: a tidy may hold tens of megabytes
	mu      sync.Mutex
	resting map[int64]time.Time // since when, see tidyRest
	now     func() time.Time
}

func NewServer(store Store) *Server {
	return &Server{store: store, resting: map[int64]time.Time{}, now: time.Now}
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
		renewed, err := s.store.Renew(ctx, uid, log.Epoch)
		if err != nil {
			return nil, err
		}
		log.Epoch = renewed.Epoch // not its Seq: another phone may have pushed since log was read
	}
	after := v.After
	if v.Epoch != log.Epoch {
		after = 0
	} else if len(v.Docs) == 0 && seen <= after {
		return nil, nil
	}
	return s.answer(ctx, uid, log, after, seen)
}

// editedForm is the one form phones write. It sorts as text, which is how phones compare it.
const editedForm = "2006-01-02T15:04:05.000Z"

func (s *Server) check(d json.RawMessage) error {
	if len(d) > maxDocument {
		// From its size, and only its head read: readHead would hold all of it several times over.
		var h head
		if json.Unmarshal(d, &h) != nil || len(h.UID) > maxUID {
			return &DocumentError{Fault: Unreadable}
		}
		return &DocumentError{UID: h.UID, Fault: TooLarge}
	}
	h, ok := readHead(d)
	bad := func(f Fault) error { return &DocumentError{UID: h.UID, Fault: f} }
	if !ok || h.UID == "" || !utf8.Valid(d) {
		return bad(Unreadable)
	}
	t, err := time.Parse(editedForm, h.Edited)
	if err != nil || t.Format(editedForm) != h.Edited { // Parse also takes 9:04 and a decimal comma
		return bad(Unreadable)
	}
	if t.Sub(s.now()) > maxAhead {
		return bad(ClockAhead)
	}
	return nil
}

// readHead is strict where encoding/json is not: it would take "Uid" for "uid", and a tidy
// would then drop one of two documents that are different ones to the phones.
func readHead(d json.RawMessage) (h head, ok bool) {
	var keys map[string]json.RawMessage
	if json.Unmarshal(d, &keys) != nil {
		return h, false
	}
	for k := range keys {
		for _, name := range []string{"uid", "edited_at"} {
			if k != name && strings.EqualFold(k, name) {
				return h, false
			}
		}
	}
	if json.Unmarshal(d, &h) != nil {
		return head{}, false
	}
	if len(h.UID) > maxUID {
		return head{}, false
	}
	return h, true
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
	p := squeeze(v.Docs)
	log, added, err := s.store.Append(ctx, uid, v.Push, p)
	if errors.Is(err, ErrFull) && !s.rests(uid) {
		s.rest(uid)
		if err := s.Tidy(ctx, uid); err != nil {
			return Log{}, false, err
		}
		return s.store.Append(ctx, uid, v.Push, p)
	}
	if err == nil && added && log.Seq-log.Tidied >= tidyEvery && !s.rests(uid) && s.tidying.TryLock() {
		// What was sent is stored already, so a failure here is not the phone's.
		if err := s.tidy(ctx, uid); err != nil {
			s.rest(uid)
			stdlog.Printf("tidying the sync log of user %d: %v", uid, err)
		}
		s.tidying.Unlock()
	}
	return log, added, err
}

func (s *Server) rests(uid int64) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	since, ok := s.resting[uid]
	return ok && s.now().Sub(since) < tidyRest
}

func (s *Server) rest(uid int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	for id, since := range s.resting {
		if now.Sub(since) >= tidyRest {
			delete(s.resting, id)
		}
	}
	s.resting[uid] = now
}

func (s *Server) answer(ctx context.Context, uid int64, log Log, after, seen int64) ([]byte, error) {
	var parcels []Parcel
	upTo, more := log.Seq, false
	if seen > after {
		if s.MayRead != nil {
			if err := s.MayRead(ctx, uid); err != nil {
				return nil, err
			}
		}
		var err error
		if parcels, err = s.store.Since(ctx, uid, after, seen, pageParcels, pageText); err != nil {
			return nil, err
		}
		if s.Read != nil && len(parcels) > 0 {
			if err := s.Read(ctx, uid, len(parcels)); err != nil {
				return nil, err
			}
		}
		if n := len(parcels); n > 0 && parcels[n-1].Seq < seen {
			upTo, more = parcels[n-1].Seq, true
		} else if seen < log.Seq {
			// The parcel this push made is left out of the answer. If the log was tidied since, it may
			// hold what this phone does not know, moved up from below: then the phone comes back for it.
			now, err := s.store.Log(ctx, uid)
			if err != nil {
				return nil, err
			}
			if now.Tidied >= log.Seq {
				upTo, more = seen, true
			}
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
