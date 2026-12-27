package phonesync_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/phonesync"
	"github.com/Cawlumm/lyftr-backend/stores"
)

// eachStore runs a test against every implementation of the Store contract. people are accounts that
// exist; no other does.
var people = []int64{1, 2}

func eachStore(t *testing.T, fn func(t *testing.T, st phonesync.Store)) {
	t.Run("sqlite", func(t *testing.T) { fn(t, openSQLite(t)) })
	t.Run("memory", func(t *testing.T) { fn(t, newMemory()) })
	if openFirestore != nil {
		t.Run("firestore", func(t *testing.T) { fn(t, openFirestore(t)) })
	}
}

// openFirestore is set in a build with the tag firestore.
var openFirestore func(t *testing.T) phonesync.Store

// openSQLite opens a database file as the server does.
func openSQLite(t *testing.T) *stores.SyncStore {
	t.Helper()
	prev, prevDB := config.C, db.DB
	config.C = &config.Config{DBPath: filepath.Join(t.TempDir(), "sync.db")}
	db.Connect()
	conn := db.DB
	t.Cleanup(func() { conn.Close(); config.C, db.DB = prev, prevDB })
	for _, uid := range people {
		if _, err := conn.Exec(`INSERT INTO users (id, email, password_hash) VALUES (?, ? || '@example.com', 'x')`, uid, uid); err != nil {
			t.Fatal(err)
		}
	}
	return stores.NewSyncStore(conn)
}

func parcel(text string) phonesync.Parcel {
	return phonesync.Parcel{Docs: 1, Size: len(text), Body: []byte(text)}
}

func numbers(ps []phonesync.Parcel) (out []int64) {
	for _, p := range ps {
		out = append(out, p.Seq)
	}
	return out
}

func equal(t *testing.T, what string, got, want []int64) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("%s = %v, want %v", what, got, want)
	}
	for i := range got {
		if got[i] != want[i] {
			t.Fatalf("%s = %v, want %v", what, got, want)
		}
	}
}

func TestContract(t *testing.T) {
	ctx := context.Background()
	must := func(t *testing.T, err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	add := func(t *testing.T, st phonesync.Store, uid int64, push, text string) phonesync.Log {
		t.Helper()
		log, added, err := st.Append(ctx, uid, push, parcel(text))
		if err != nil || !added {
			t.Fatalf("append %s: %v %v", push, added, err)
		}
		return log
	}

	eachStore(t, func(t *testing.T, st phonesync.Store) {
		if log, err := st.Log(ctx, 1); err != nil || log != (phonesync.Log{}) {
			t.Fatalf("an account that never synced has %+v, %v", log, err)
		}
		first := add(t, st, 1, "a", "one")
		if first.Seq != 1 || first.Epoch == "" {
			t.Fatalf("first = %+v", first)
		}
		if again, added, err := st.Append(ctx, 1, "a", parcel("one")); err != nil || added || again != first {
			t.Fatalf("the same push again = %+v %v %v", again, added, err)
		}
		if log := add(t, st, 1, "b", "two"); log.Seq != 2 || log.Epoch != first.Epoch {
			t.Fatalf("second = %+v", log)
		}
		add(t, st, 1, "c", "three")
		other := add(t, st, 2, "a", "theirs")
		if other.Seq != 1 || other.Epoch == first.Epoch {
			t.Fatalf("another account's log is not its own: %+v", other)
		}

		since := func(after, upTo int64, limit, text int) []phonesync.Parcel {
			t.Helper()
			ps, err := st.Since(ctx, 1, after, upTo, limit, text)
			must(t, err)
			return ps
		}
		all := since(0, 3, 10, 1000)
		equal(t, "all", numbers(all), []int64{1, 2, 3})
		if !bytes.Equal(all[2].Body, []byte("three")) || all[2].Size != 5 || all[2].Docs != 1 {
			t.Fatalf("third = %+v", all[2])
		}
		equal(t, "after is left out and upTo is in", numbers(since(1, 2, 10, 1000)), []int64{2})
		equal(t, "limit", numbers(since(0, 3, 2, 1000)), []int64{1, 2})
		equal(t, "text", numbers(since(0, 3, 10, 4)), []int64{1, 2})
		equal(t, "always one", numbers(since(0, 3, 10, 1)), []int64{1})
		equal(t, "none", numbers(since(3, 3, 10, 1000)), nil)

		was, err := st.Log(ctx, 1)
		must(t, err)
		one := parcel("both")
		one.Seq = 2
		must(t, st.Replace(ctx, 1, was, 2, []phonesync.Parcel{one}))
		equal(t, "after a replace", numbers(since(0, 9, 10, 1000)), []int64{2, 3})
		if log, _ := st.Log(ctx, 1); log.Tidied != 2 || log.Unfinished || log.Seq != 3 || log.Epoch != first.Epoch {
			t.Fatalf("after a replace = %+v", log)
		}
		late := parcel("made before the other")
		late.Seq = 1
		must(t, st.Replace(ctx, 1, was, 3, []phonesync.Parcel{late}))
		equal(t, "after a replace that came too late", numbers(since(0, 9, 10, 1000)), []int64{2, 3})

		renewed, err := st.Renew(ctx, 1, first.Epoch)
		if err != nil || renewed.Epoch == first.Epoch || renewed.Seq != 3 {
			t.Fatalf("renewed = %+v %v", renewed, err)
		}
		if log, err := st.Renew(ctx, 1, first.Epoch); err != nil || log != renewed {
			t.Fatalf("a second renewal of an old epoch = %+v %v", log, err)
		}

		if _, _, err := st.Append(ctx, 99, "a", parcel("x")); !errors.Is(err, phonesync.ErrNobody) {
			t.Fatalf("append for nobody = %v", err)
		}
		if _, err := st.Renew(ctx, 99, ""); !errors.Is(err, phonesync.ErrNobody) {
			t.Fatalf("renew for nobody = %v", err)
		}
		must(t, st.Replace(ctx, 99, was, 5, []phonesync.Parcel{one}))
		if ps, err := st.Since(ctx, 99, 0, 9, 9, 9); err != nil || len(ps) != 0 {
			t.Fatalf("a replace for nobody left %v %v", ps, err)
		}

		// The ways to be full, and a replace makes room again.
		var fill error
		n := 0
		for ; fill == nil && n < 100; n++ {
			_, _, fill = st.Append(ctx, 2, fmt.Sprint("big", n), phonesync.Parcel{Size: 10, Body: make([]byte, 900<<10)})
		}
		if !errors.Is(fill, phonesync.ErrFull) || n != phonesync.MaxStored/(900<<10)+1 {
			t.Fatalf("past MaxStored = %v after %d", fill, n)
		}
		full, _ := st.Log(ctx, 2)
		must(t, st.Replace(ctx, 2, full, full.Seq, nil))
		if _, _, err := st.Append(ctx, 2, "airy", phonesync.Parcel{Size: phonesync.MaxText, Body: []byte("x")}); err != nil {
			t.Fatal(err)
		}
		log, added, err := st.Append(ctx, 2, "more", parcel("x"))
		if !errors.Is(err, phonesync.ErrFull) || added || log.Seq != 0 {
			t.Fatalf("past MaxText = %+v %v %v", log, added, err)
		}
		if log, _ := st.Log(ctx, 2); log.Seq != full.Seq+1 {
			t.Fatalf("a refused parcel took a number: %+v", log)
		}
		full, _ = st.Log(ctx, 2)
		must(t, st.Replace(ctx, 2, full, full.Seq, nil))
		crowd := phonesync.Parcel{Docs: phonesync.MaxDocs, Size: 10, Body: []byte("x")}
		if _, _, err := st.Append(ctx, 2, "crowd", crowd); err != nil {
			t.Fatal(err)
		}
		if _, _, err := st.Append(ctx, 2, "one more", parcel("x")); !errors.Is(err, phonesync.ErrFull) {
			t.Fatalf("past MaxDocs = %v", err)
		}
	})
}

// memory is the second implementation, which keeps the contract from being whatever SQLite does.
type memory struct {
	mu   chan struct{}
	logs map[int64]*memoryLog
	n    int
	stop bool // the next Replace stops after its first step
}

type memoryLog struct {
	phonesync.Log
	push    string
	parcels []phonesync.Parcel
}

func newMemory() *memory { return &memory{mu: make(chan struct{}, 1), logs: map[int64]*memoryLog{}} }

func (m *memory) lock() func() { m.mu <- struct{}{}; return func() { <-m.mu } }

func (m *memory) epoch() string { m.n++; return string(rune('A' + m.n)) }

func (m *memory) open(uid int64) (*memoryLog, error) {
	if l := m.logs[uid]; l != nil {
		return l, nil
	}
	for _, p := range people {
		if p == uid {
			m.logs[uid] = &memoryLog{Log: phonesync.Log{Epoch: m.epoch()}}
			return m.logs[uid], nil
		}
	}
	return nil, phonesync.ErrNobody
}

func (m *memory) Log(_ context.Context, uid int64) (phonesync.Log, error) {
	defer m.lock()()
	if l := m.logs[uid]; l != nil {
		return l.Log, nil
	}
	return phonesync.Log{}, nil
}

func (m *memory) Append(_ context.Context, uid int64, push string, p phonesync.Parcel) (phonesync.Log, bool, error) {
	defer m.lock()()
	l, err := m.open(uid)
	if err != nil {
		return phonesync.Log{}, false, err
	}
	if l.push == push {
		return l.Log, false, nil
	}
	stored, text, docs := len(p.Body), p.Size, p.Docs
	for _, q := range l.parcels {
		stored, text, docs = stored+len(q.Body), text+q.Size, docs+q.Docs
	}
	if stored > phonesync.MaxStored || text > phonesync.MaxText || docs > phonesync.MaxDocs {
		return phonesync.Log{}, false, phonesync.ErrFull
	}
	l.Seq++
	p.Seq, l.push = l.Seq, push
	l.parcels = append(l.parcels, p)
	return l.Log, true, nil
}

func (m *memory) Since(_ context.Context, uid int64, after, upTo int64, limit, text int) (out []phonesync.Parcel, _ error) {
	defer m.lock()()
	if l := m.logs[uid]; l != nil {
		for _, p := range l.parcels {
			if p.Seq > after && p.Seq <= upTo && len(out) < limit && text > 0 {
				out = append(out, p)
				text -= p.Size
			}
		}
	}
	return out, nil
}

func (m *memory) Replace(_ context.Context, uid int64, was phonesync.Log, upTo int64, parcels []phonesync.Parcel) error {
	defer m.lock()()
	l := m.logs[uid]
	if l == nil || l.Tidied != was.Tidied || l.Tidies != was.Tidies {
		return nil
	}
	l.Tidied, l.Unfinished = upTo, true
	l.Tidies++
	if m.stop {
		m.stop = false
		return errors.New("stopped halfway")
	}
	now := append([]phonesync.Parcel{}, parcels...)
	for _, p := range l.parcels {
		if p.Seq > upTo {
			now = append(now, p)
		}
	}
	l.parcels, l.Unfinished = now, false
	return nil
}

func (m *memory) Renew(_ context.Context, uid int64, was string) (phonesync.Log, error) {
	defer m.lock()()
	l, err := m.open(uid)
	if err != nil {
		return phonesync.Log{}, err
	}
	if l.Epoch == was {
		l.Epoch = m.epoch()
	}
	return l.Log, nil
}
