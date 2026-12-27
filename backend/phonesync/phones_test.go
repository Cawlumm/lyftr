package phonesync_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/phonesync"
)

type doc struct {
	UID     string  `json:"uid"`
	Edited  string  `json:"edited_at"`
	Deleted *string `json:"deleted_at"`
	Body    any     `json:"body"`
}

// phone is a model of the app's side, and the statement of the rules it must hold: documents by uid,
// the changed ones waiting to be sent, and wins, the one rule for two versions of a document.
type phone struct {
	t     *testing.T
	s     *phonesync.Server
	epoch string
	seq   int64
	push  string // of the visit whose answer never came, to be sent again as it was
	sent  []string
	docs  map[string]string
	dirty map[string]bool
	asked int
}

func newPhone(t *testing.T, s *phonesync.Server) *phone {
	return &phone{t: t, s: s, docs: map[string]string{}, dirty: map[string]bool{}}
}

func at(n int) string {
	return time.Date(2026, 1, 1, 0, 0, n, 0, time.UTC).Format("2006-01-02T15:04:05.000Z")
}

func text(uid string, when int, deleted bool, body any) string {
	d := doc{UID: uid, Edited: at(when), Body: body}
	if deleted {
		d.Deleted = &d.Edited
	}
	b, _ := json.Marshal(d)
	return string(b)
}

func parse(s string) (d doc) {
	_ = json.Unmarshal([]byte(s), &d)
	return d
}

// headOf is parse for text that text made, without reading a long body.
func headOf(s string) (uid, edited string) {
	d := parse(s[:strings.Index(s, `,"deleted_at"`)] + "}")
	return d.UID, d.Edited
}

// wins: the later edit, a deletion being one too. In the same moment, the larger text, so that every
// phone picks alike.
func wins(a, b string) bool {
	_, x := headOf(a)
	if _, y := headOf(b); x != y {
		return x > y
	}
	return a > b
}

func (p *phone) take(d string, changed bool) {
	uid, _ := headOf(d)
	if held, ok := p.docs[uid]; ok && !wins(d, held) {
		return
	}
	p.docs[uid] = d
	if changed {
		p.dirty[uid] = true
	} else {
		delete(p.dirty, uid)
	}
}

func (p *phone) edit(uid string, when int, body any) { p.take(text(uid, when, false, body), true) }
func (p *phone) remove(uid string, when int)         { p.take(text(uid, when, true, nil), true) }

// visit is one app opening. lose drops the answer on its way back, as a dead spot does.
func (p *phone) visit(lose bool) {
	p.t.Helper()
	for p.step(lose) {
	}
}

func (p *phone) step(lose bool) (again bool) {
	p.t.Helper()
	if p.push == "" && len(p.dirty) > 0 {
		p.push = fmt.Sprint(rand.Int63())
		size := 0
		for uid := range p.dirty {
			if size += len(p.docs[uid]); size > 800<<10 {
				break
			}
			p.sent = append(p.sent, p.docs[uid])
		}
	}
	v := phonesync.Visit{Epoch: p.epoch, After: p.seq, Push: p.push}
	for _, d := range p.sent {
		v.Docs = append(v.Docs, json.RawMessage(d))
	}
	p.asked++
	raw, err := p.s.Visit(context.Background(), 1, v)
	if err != nil {
		p.t.Error(err)
		return false
	}
	if lose || raw == nil {
		return false
	}
	var a struct {
		Epoch   string
		Seq     int64
		More    bool
		Parcels [][]json.RawMessage
	}
	if err := json.Unmarshal(raw, &a); err != nil {
		p.t.Errorf("answer: %v %.200s", err, raw)
		return false
	}
	restored := p.epoch != "" && p.epoch != a.Epoch
	p.epoch, p.seq = a.Epoch, a.Seq
	for _, d := range p.sent {
		if uid, _ := headOf(d); p.docs[uid] == d {
			delete(p.dirty, uid)
		}
	}
	p.push, p.sent = "", nil
	for _, parcel := range a.Parcels {
		for _, d := range parcel {
			p.take(string(d), false)
		}
	}
	if restored {
		for uid := range p.docs {
			p.dirty[uid] = true
		}
	}
	return a.More || len(p.dirty) > 0
}

func same(t *testing.T, a, b *phone) {
	t.Helper()
	for uid, d := range a.docs {
		if b.docs[uid] != d {
			t.Fatalf("not in step on %s:\n%.300s\n%.300s", uid, d, b.docs[uid])
		}
	}
	if len(a.docs) != len(b.docs) {
		t.Fatalf("one holds %d documents, the other %d", len(a.docs), len(b.docs))
	}
}

func TestTwoPhones(t *testing.T) {
	eachStore(t, func(t *testing.T, st phonesync.Store) {
		s := phonesync.NewServer(st)
		a, b := newPhone(t, s), newPhone(t, s)

		b.visit(false)
		if log, _ := st.Log(context.Background(), 1); log.Epoch != "" {
			t.Fatal("a phone with nothing to say started a log")
		}
		a.edit("x", 1, "first <&> ünïcode")
		a.visit(true)
		a.visit(false)
		if log, _ := st.Log(context.Background(), 1); log.Seq != 1 {
			t.Fatalf("a push sent twice was stored twice: %+v", log)
		}
		b.visit(false)
		same(t, a, b)

		// Both change it without a signal. The later edit stands, whoever sends first.
		a.edit("x", 5, "later")
		b.edit("x", 4, "earlier")
		b.visit(false)
		a.visit(false)
		b.visit(false)
		same(t, a, b)
		if parse(b.docs["x"]).Body != "later" {
			t.Fatal(b.docs["x"])
		}

		// Delete against edit, both ways round.
		a.edit("x", 6, "edited")
		b.remove("x", 7)
		b.visit(false)
		a.visit(false)
		b.visit(false)
		same(t, a, b)
		if parse(a.docs["x"]).Deleted == nil {
			t.Fatal("an older edit brought back what was deleted")
		}
		a.remove("y", 8)
		b.edit("y", 9, "still wanted")
		a.visit(false)
		b.visit(false)
		a.visit(false)
		same(t, a, b)
		if parse(a.docs["y"]).Deleted != nil {
			t.Fatal("an older deletion took a newer edit away")
		}

		if raw, err := s.Visit(context.Background(), 1, phonesync.Visit{Epoch: a.epoch, After: a.seq}); raw != nil || err != nil {
			t.Fatalf("nothing new answered %s %v", raw, err)
		}
	})
}

// An old request sent again changes nothing: its edits are older than what replaced them.
func TestReplay(t *testing.T) {
	eachStore(t, func(t *testing.T, st phonesync.Store) {
		s := phonesync.NewServer(st)
		a, b := newPhone(t, s), newPhone(t, s)
		old := phonesync.Visit{Push: "old", Docs: []json.RawMessage{json.RawMessage(text("x", 1, false, "old"))}}
		if _, err := s.Visit(context.Background(), 1, old); err != nil {
			t.Fatal(err)
		}
		a.visit(false)
		a.remove("x", 2)
		a.visit(false)
		if _, err := s.Visit(context.Background(), 1, old); err != nil {
			t.Fatal(err)
		}
		a.visit(false)
		b.visit(false)
		same(t, a, b)
		if parse(b.docs["x"]).Deleted == nil {
			t.Fatal("a replayed push brought back what was deleted")
		}
		if log, _ := st.Log(context.Background(), 1); log.Epoch != a.epoch {
			t.Fatal("a replayed push looked like a restored server")
		}
	})
}

// Three phones and 3,000 random turns, with lost answers, edits in the same moment and tidying in
// between. Then all three hold the same, and so does a new one.
func TestThreePhones(t *testing.T) {
	for seed := int64(1); seed <= 3; seed++ {
		eachStore(t, func(t *testing.T, st phonesync.Store) { threePhones(t, st, seed) })
	}
}

func threePhones(t *testing.T, st phonesync.Store, seed int64) {
	s := phonesync.NewServer(st)
	r := rand.New(rand.NewSource(seed))
	pad := strings.Repeat("a set of five ", 60)
	ph := []*phone{newPhone(t, s), newPhone(t, s), newPhone(t, s)}
	for n := 1; n < 3000; n++ {
		p, uid := ph[r.Intn(3)], fmt.Sprint("d", r.Intn(400))
		if n%900 < 500 && p == ph[2] {
			continue // the third is away for long stretches
		}
		switch k := r.Intn(40); {
		case k < 20:
			p.edit(uid, n, fmt.Sprint(n, pad))
		case k < 24:
			p.remove(uid, n)
		case k < 28:
			p.edit(uid, n/7*7, fmt.Sprint(n, pad)) // the same moment on two phones
		case k < 31:
			p.visit(true)
		case k == 31:
			if err := s.Tidy(context.Background(), 1); err != nil {
				t.Fatal(err)
			}
		default:
			p.visit(false)
		}
	}
	for range 2 {
		for _, p := range ph {
			p.visit(false)
		}
	}
	same(t, ph[0], ph[1])
	same(t, ph[0], ph[2])
	fresh := newPhone(t, s)
	fresh.visit(false)
	same(t, ph[0], fresh)

	held := &phone{docs: map[string]string{}, dirty: map[string]bool{}}
	if err := s.Current(context.Background(), 1, func(d json.RawMessage) error {
		held.take(string(d), false)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	same(t, ph[0], held)
}

// A phone reads on from the number it has seen, so a tidy must not move an edit below that number,
// nor choose between two edits made in the same moment.
func TestTidyLosesNothingForAPhoneThatIsBehind(t *testing.T) {
	eachStore(t, func(t *testing.T, st phonesync.Store) {
		s := phonesync.NewServer(st)
		a, b, c := newPhone(t, s), newPhone(t, s), newPhone(t, s)
		pad := strings.Repeat("x", 3000)
		for n := range 200 {
			a.edit(fmt.Sprint("d", n), n, pad)
			if n%2 == 0 {
				a.visit(false)
			}
		}
		a.visit(false)
		b.visit(false)
		a.edit("d0", 1000, "new to b")
		a.visit(false)
		a.edit("d1", 1000, "same moment, a")
		c.edit("d1", 1000, "same moment, c")
		c.visit(false)
		a.visit(false)
		if err := s.Tidy(context.Background(), 1); err != nil {
			t.Fatal(err)
		}
		for range 2 {
			a.visit(false)
			b.visit(false)
			c.visit(false)
		}
		same(t, a, b)
		same(t, a, c)
		fresh := newPhone(t, s)
		fresh.visit(false)
		same(t, a, fresh)
	})
}

func TestThreePhonesAtOnce(t *testing.T) {
	eachStore(t, func(t *testing.T, st phonesync.Store) {
		s := phonesync.NewServer(st)
		ph := []*phone{newPhone(t, s), newPhone(t, s), newPhone(t, s)}
		var wg sync.WaitGroup
		for i, p := range ph {
			wg.Go(func() {
				r := rand.New(rand.NewSource(int64(i)))
				for n := range 300 {
					p.edit(fmt.Sprint("d", r.Intn(50)), n, i)
					p.visit(r.Intn(4) == 0)
					if n%60 == 0 {
						if err := s.Tidy(context.Background(), 1); err != nil {
							t.Error(err)
						}
					}
				}
			})
		}
		wg.Wait()
		for range 2 {
			for _, p := range ph {
				p.visit(false)
			}
		}
		same(t, ph[0], ph[1])
		same(t, ph[0], ph[2])
	})
}

// The server was put back from a backup that misses the newest pushes.
func TestRestoredServer(t *testing.T) {
	restored := func(t *testing.T, told bool) {
		st, old := newMemory(), newMemory()
		a := newPhone(t, phonesync.NewServer(st))
		a.edit("x", 1, 1)
		a.visit(false)
		backup := *st.logs[1]
		old.logs[1], old.n = &backup, 10
		a.edit("y", 2, 2)
		a.visit(false)
		a.edit("z", 3, 3)
		a.visit(false)

		if told { // what the operator's command does
			if _, err := old.Renew(context.Background(), 1, backup.Epoch); err != nil {
				t.Fatal(err)
			}
		}
		a.s = phonesync.NewServer(old)
		a.visit(false)
		b := newPhone(t, a.s)
		b.visit(false)
		same(t, a, b)
		if len(b.docs) != 3 {
			t.Fatal(b.docs)
		}
	}
	t.Run("told", func(t *testing.T) { restored(t, true) })
	t.Run("noticed by a phone that is ahead", func(t *testing.T) { restored(t, false) })
	t.Run("from before the first push", func(t *testing.T) {
		a := newPhone(t, phonesync.NewServer(newMemory()))
		a.edit("x", 1, 1)
		a.visit(false)
		empty := newMemory()
		empty.n = 20
		a.s = phonesync.NewServer(empty)
		a.visit(false)
		b := newPhone(t, a.s)
		b.visit(false)
		same(t, a, b)
	})
}

func TestRefusedDocuments(t *testing.T) {
	st := newMemory()
	s := phonesync.NewServer(st)
	ahead := func(d time.Duration) string { return time.Now().UTC().Add(d).Format("2006-01-02T15:04:05.000Z") }
	made := func(uid, edited string) string { return fmt.Sprintf(`{"uid":%q,"edited_at":%q}`, uid, edited) }
	for name, c := range map[string]struct {
		doc   string
		fault phonesync.Fault
	}{
		"next year":             {made("x", ahead(365*24*time.Hour)), phonesync.ClockAhead},
		"three days ahead":      {made("x", ahead(72*time.Hour)), phonesync.ClockAhead},
		"a day ahead":           {made("x", ahead(24*time.Hour)), 0},
		"1970":                  {made("x", "1970-01-01T00:00:00.000Z"), 0},
		"no moment":             {`{"uid":"x"}`, phonesync.Unreadable},
		"another form of time":  {made("x", "2026-01-01T00:00:00Z"), phonesync.Unreadable},
		"an hour of one digit":  {made("x", "2026-01-01T9:00:00.000Z"), phonesync.Unreadable},
		"a decimal comma":       {made("x", "2026-01-01T09:00:00,000Z"), phonesync.Unreadable},
		"another key as uid":    {`{"uid":"x","Uid":"y","edited_at":"` + at(1) + `"}`, phonesync.Unreadable},
		"another key as moment": {`{"uid":"x","edited_at":"` + at(1) + `","EDITED_AT":"` + at(2) + `"}`, phonesync.Unreadable},
		"no uid":                {made("", at(1)), phonesync.Unreadable},
		"uid too long":          {made(strings.Repeat("u", 65), at(1)), phonesync.Unreadable},
		"not an object":         {`[1]`, phonesync.Unreadable},
		"null":                  {`null`, phonesync.Unreadable},
		"uid is a number":       {`{"uid":1,"edited_at":"` + at(1) + `"}`, phonesync.Unreadable},
		"broken text":           {`{"uid":"x","edited_at":"` + at(1) + "\",\"body\":\"\xff\"}", phonesync.Unreadable},
		"too large":             {text("x", 1, false, strings.Repeat("a", 130<<10)), phonesync.TooLarge},
	} {
		before, _ := st.Log(context.Background(), 1)
		good := json.RawMessage(text("good", 1, false, nil))
		_, err := s.Visit(context.Background(), 1, phonesync.Visit{Push: name, Docs: []json.RawMessage{good, json.RawMessage(c.doc)}})
		if c.fault == 0 {
			if err != nil {
				t.Errorf("%s: %v", name, err)
			}
			continue
		}
		var refused *phonesync.DocumentError
		if !errors.As(err, &refused) || refused.Fault != c.fault || len(refused.UID) > 64 {
			t.Errorf("%s: %v, want fault %d", name, err, c.fault)
		}
		if after, _ := st.Log(context.Background(), 1); after != before {
			t.Errorf("%s: part of a refused visit was stored", name)
		}
	}
}

// A megabyte of one letter is stored as a kilobyte. Neither one answer nor the account may grow by it
// without bound.
func TestSqueezedBombs(t *testing.T) {
	eachStore(t, func(t *testing.T, st phonesync.Store) {
		s := phonesync.NewServer(st)
		full := false
		for n := 0; n < 120 && !full; n++ {
			var docs []json.RawMessage
			for i := range 7 {
				docs = append(docs, json.RawMessage(text(fmt.Sprint(n, "-", i), 1, false, strings.Repeat("a", 127<<10))))
			}
			raw, err := s.Visit(context.Background(), 1, phonesync.Visit{Push: fmt.Sprint(n), Docs: docs})
			full = errors.Is(err, phonesync.ErrFull)
			if err != nil && !full {
				t.Fatal(err)
			}
			if len(raw) > 2<<20 {
				t.Fatalf("one answer of %d bytes", len(raw))
			}
		}
		if !full {
			t.Fatal("the account took over 100 MB of text")
		}
		b := newPhone(t, s)
		b.visit(false)
		if b.asked < 30 || len(b.docs) < 400 {
			t.Fatalf("read %d documents in %d requests", len(b.docs), b.asked)
		}
	})
}

// A log full of old versions makes room for itself.
func TestAFullLogIsTidied(t *testing.T) {
	s := phonesync.NewServer(newMemory())
	a := newPhone(t, s)
	letters := []byte("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
	body := make([]byte, 120<<10)
	for n := range 45 {
		for i := range 6 {
			for j := range body {
				body[j] = letters[rand.Intn(len(letters))]
			}
			a.edit(fmt.Sprint(i), n*10+i, string(body))
		}
		a.visit(false)
	}
	b := newPhone(t, s)
	b.visit(false)
	same(t, a, b)
}

// A server that stopped in the middle of a tidy has marked the log as tidied and made no room. The next
// one must tidy it although nothing is new, or the account is full for good.
func TestATidyThatStoppedHalfwayIsDoneAgain(t *testing.T) {
	st := newMemory()
	s := phonesync.NewServer(st)
	a := newPhone(t, s)
	page := strings.Repeat("a", 120<<10)
	visit := func(n int) {
		for i := range 6 {
			a.edit(fmt.Sprint(i), n*10+i, page)
		}
		a.visit(false)
	}
	const room = phonesync.MaxText / (6 * 121 << 10)
	for n := range room {
		visit(n)
	}
	st.stop = true
	if err := s.Tidy(t.Context(), 1); err == nil {
		t.Fatal("it did not stop")
	}
	if log, _ := st.Log(t.Context(), 1); !log.Unfinished || log.Tidied != log.Seq {
		t.Fatalf("%+v", log)
	}
	a.s = phonesync.NewServer(st)
	for n := range 10 {
		visit(room + n)
	}
	if log, _ := st.Log(t.Context(), 1); log.Unfinished || log.Seq != room+10 {
		t.Fatalf("%+v", log)
	}
}

func TestAReadOnlyAccountReceivesButDoesNotStore(t *testing.T) {
	s := phonesync.NewServer(newMemory())
	a, b := newPhone(t, s), newPhone(t, s)
	a.edit("x", 1, 1)
	a.visit(false)
	s.ReadOnly = func(context.Context, int64) (bool, error) { return true, nil }
	b.visit(false)
	same(t, a, b)
	if _, err := s.Visit(context.Background(), 1, phonesync.Visit{Push: "p", Docs: []json.RawMessage{json.RawMessage(text("y", 1, false, 1))}}); !errors.Is(err, phonesync.ErrReadOnly) {
		t.Fatal(err)
	}
}

func TestATidyFollowsManyPushes(t *testing.T) {
	st := newMemory()
	a := newPhone(t, phonesync.NewServer(st))
	for n := range 450 {
		a.edit("x", n, n)
		a.visit(false)
	}
	if n := len(st.logs[1].parcels); n > 200 {
		t.Fatalf("%d parcels of one document", n)
	}
}

// between runs something once, just before the store is asked for a page or for a new epoch.
type between struct {
	phonesync.Store
	since, renew func()
}

func once(fn *func()) {
	if do := *fn; do != nil {
		*fn = nil
		do()
	}
}

func (b *between) Since(ctx context.Context, uid, after, upTo int64, limit, text int) ([]phonesync.Parcel, error) {
	once(&b.since)
	return b.Store.Since(ctx, uid, after, upTo, limit, text)
}

func (b *between) Renew(ctx context.Context, uid int64, was string) (phonesync.Log, error) {
	once(&b.renew)
	return b.Store.Renew(ctx, uid, was)
}

// The answer to a push leaves out that push's parcel. A tidy before the answer is made may have moved
// another phone's document into it.
func TestATidyWhileAPushIsAnswered(t *testing.T) {
	eachStore(t, func(t *testing.T, st phonesync.Store) {
		gap := &between{Store: st}
		s := phonesync.NewServer(gap)
		a, b := newPhone(t, s), newPhone(t, s)
		a.edit("a1", 1, 1)
		a.visit(false)
		b.edit("b1", 2, 2)
		b.visit(false)
		a.edit("a2", 3, 3)
		tidied := false
		gap.since = func() {
			tidied = true
			if err := s.Tidy(context.Background(), 1); err != nil {
				t.Error(err)
			}
		}
		a.visit(false)
		if !tidied || a.docs["b1"] == "" {
			t.Fatalf("tidied %t, a holds %v", tidied, a.docs)
		}
	})
}

// Another phone pushes just as one that is ahead makes the server renew the epoch.
func TestAPushDuringARenewal(t *testing.T) {
	eachStore(t, func(t *testing.T, st phonesync.Store) {
		gap := &between{Store: st}
		s := phonesync.NewServer(gap)
		b := newPhone(t, s)
		b.edit("b1", 1, 1)
		b.visit(false)
		log, err := st.Log(context.Background(), 1)
		if err != nil {
			t.Fatal(err)
		}
		a := newPhone(t, s)
		a.epoch, a.seq = log.Epoch, 9
		pushed := false
		gap.renew = func() {
			pushed = true
			b.edit("b2", 2, 2)
			b.visit(false)
		}
		a.visit(false)
		a.visit(false)
		if !pushed || a.docs["b2"] == "" {
			t.Fatalf("pushed %t, a holds %v", pushed, a.docs)
		}
	})
}

// A tidy that fails is not tried again at every push, and the push itself is answered.
func TestATidyThatFailsRests(t *testing.T) {
	st := &failing{memory: newMemory()}
	a := newPhone(t, phonesync.NewServer(st))
	for n := range 230 {
		a.edit("x", n, n)
		a.visit(false)
	}
	if st.asked != 1 {
		t.Fatalf("tried %d times", st.asked)
	}
}

type failing struct {
	*memory
	asked int
}

func (f *failing) Replace(context.Context, int64, phonesync.Log, int64, []phonesync.Parcel) error {
	f.asked++
	return errors.New("no")
}
