package accounts_test

import (
	"context"
	"errors"
	"math/rand/v2"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/stores"
)

// eachStore runs a test against every side of the Store contract.
func eachStore(t *testing.T, fn func(t *testing.T, st accounts.Store)) {
	t.Run("sqlite", func(t *testing.T) { fn(t, openSQLite(t)) })
	t.Run("memory", func(t *testing.T) { fn(t, newMemory()) })
}

// openSQLite opens a database file as the server does.
func openSQLite(t *testing.T) accounts.Store {
	t.Helper()
	prev, prevDB := config.C, db.DB
	config.C = &config.Config{DBPath: filepath.Join(t.TempDir(), "accounts.db")}
	db.Connect()
	conn := db.DB
	t.Cleanup(func() { conn.Close(); config.C, db.DB = prev, prevDB })
	return stores.New(conn).Accounts
}

var ctx = context.Background()

func create(t *testing.T, st accounts.Store, email string) models.User {
	t.Helper()
	u, err := st.Create(ctx, email, "hash", nil)
	if err != nil {
		t.Fatalf("create %s: %v", email, err)
	}
	return u
}

func is(t *testing.T, what string, err, want error) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Fatalf("%s: %v, want %v", what, err, want)
	}
}

func version(t *testing.T, st accounts.Store, id int64, want int) {
	t.Helper()
	if v, err := st.Version(ctx, id); err != nil || v != want {
		t.Fatalf("version = %d %v, want %d", v, err, want)
	}
}

func TestAccounts(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		u := create(t, st, "Person@Example.com")
		if u.ID < 1 || u.ID > accounts.MaxID || u.Email != "Person@Example.com" || u.Password != "hash" || u.TokenVersion != 1 || u.CreatedAt.IsZero() {
			t.Fatalf("created %+v", u)
		}
		for _, same := range []string{"Person@Example.com", "person@example.com", "PERSON@EXAMPLE.COM"} {
			if got, err := st.ByEmail(ctx, same); err != nil || got.ID != u.ID || got.Email != u.Email || got.Password != "hash" {
				t.Fatalf("by %s = %+v %v", same, got, err)
			}
			_, err := st.Create(ctx, same, "hash", nil)
			is(t, "a second account for "+same, err, accounts.ErrEmailTaken)
		}
		// Key and the side must agree on what one address is, also where Unicode would fold more.
		create(t, st, "ü@example.com")
		if accounts.Key("Ü@example.com") == accounts.Key("ü@example.com") {
			t.Fatal("Key folds more than A to Z")
		}
		create(t, st, "Ü@example.com")

		_, err := st.ByEmail(ctx, "nobody@example.com")
		is(t, "by an unknown address", err, accounts.ErrNone)
		_, err = st.ByID(ctx, 999)
		is(t, "by an unknown id", err, accounts.ErrNone)
		_, err = st.Version(ctx, 999)
		is(t, "version of nobody", err, accounts.ErrNone)
		_, err = st.Create(ctx, "empty@example.com", "", nil)
		is(t, "an empty hash", err, accounts.ErrEmptyHash)

		if err := st.EndSessions(ctx, u.ID); err != nil {
			t.Fatal(err)
		}
		version(t, st, u.ID, 2)
		if err := st.EndSessions(ctx, 999); err != nil {
			t.Fatal(err)
		}

		if v, err := st.SetPassword(ctx, u.ID, "hash", "new"); err != nil || v != 3 {
			t.Fatalf("set password = %d %v", v, err)
		}
		_, err = st.SetPassword(ctx, u.ID, "hash", "other")
		is(t, "against an old hash", err, accounts.ErrPasswordChanged)
		_, err = st.SetPassword(ctx, u.ID, "new", "")
		is(t, "an empty new hash", err, accounts.ErrEmptyHash)

		_, err = st.SetEmail(ctx, u.ID, "hash", "moved@example.com")
		is(t, "address against an old hash", err, accounts.ErrPasswordChanged)
		_, err = st.SetEmail(ctx, u.ID, "new", "ü@EXAMPLE.com")
		is(t, "somebody else's address", err, accounts.ErrEmailTaken)
		if got, err := st.SetEmail(ctx, u.ID, "new", "person@example.com"); err != nil || got.TokenVersion != 3 || got.Email != "person@example.com" {
			t.Fatalf("another spelling = %+v %v", got, err)
		}
		if got, err := st.SetEmail(ctx, u.ID, "new", "moved@example.com"); err != nil || got.TokenVersion != 4 || got.ID != u.ID || got.CreatedAt.IsZero() {
			t.Fatalf("moved = %+v %v", got, err)
		}
		create(t, st, "person@example.com") // free again

		if err := st.Delete(ctx, u.ID); err != nil {
			t.Fatal(err)
		}
		if err := st.Delete(ctx, u.ID); err != nil {
			t.Fatalf("a second time: %v", err)
		}
		_, err = st.ByEmail(ctx, "moved@example.com")
		is(t, "after delete", err, accounts.ErrNone)
		if again := create(t, st, "moved@example.com"); again.ID == u.ID || again.TokenVersion != 1 {
			t.Fatalf("a new account got the old one's id: %+v", again)
		}
	})
}

func TestSessions(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		a, b := create(t, st, "a@example.com").ID, create(t, st, "b@example.com").ID
		now := time.Now()
		rotate := func(jti string, id int64, at time.Time, want accounts.Rotation) {
			t.Helper()
			if got, err := st.Rotate(ctx, jti, id, at); err != nil || got != want {
				t.Fatalf("rotate %s = %v %v, want %v", jti, got, err, want)
			}
		}
		for _, jti := range []string{"one", "two"} {
			if err := st.KeepSession(ctx, jti, a, now, now.Add(30*24*time.Hour)); err != nil {
				t.Fatal(err)
			}
		}
		rotate("none", a, now, accounts.RotateUnknown)
		rotate("one", b, now, accounts.RotateUnknown)
		rotate("one", a, now, accounts.RotateOK)
		rotate("one", a, now.Add(accounts.RefreshGrace-time.Minute), accounts.RotateReplay)
		rotate("one", a, now.Add(accounts.RefreshGrace+time.Minute), accounts.RotateReuse)
		if err := errors.Join(st.Revoke(ctx, "two", b, now), st.Revoke(ctx, "none", a, now)); err != nil {
			t.Fatal(err)
		}
		rotate("two", a, now, accounts.RotateOK)
		if err := errors.Join(st.Revoke(ctx, "two", a, now), st.Revoke(ctx, "two", a, now)); err != nil {
			t.Fatal(err)
		}
		rotate("two", a, now, accounts.RotateRevoked)
	})
}

func TestCodes(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		id := create(t, st, "a@example.com").ID
		now := time.Now()
		_, err := st.TryCode(ctx, id, now)
		is(t, "without a code", err, accounts.ErrNoReset)
		if locked, err := st.KeepCode(ctx, id, "code", now); locked || err != nil {
			t.Fatal(locked, err)
		}
		_, err = st.TryCode(ctx, id, now.Add(accounts.CodeLife))
		is(t, "when it ran out", err, accounts.ErrNoReset)
		if got, err := st.TryCode(ctx, id, now); err != nil || got != "code" {
			t.Fatal(got, err)
		}
		is(t, "another code", st.UseCode(ctx, id, "other", "hash", "new"), accounts.ErrNoReset)
		is(t, "another password", st.UseCode(ctx, id, "code", "other", "new"), accounts.ErrNoReset)
		is(t, "an empty hash", st.UseCode(ctx, id, "code", "hash", ""), accounts.ErrEmptyHash)
		version(t, st, id, 1)
		if err := st.UseCode(ctx, id, "code", "hash", "new"); err != nil {
			t.Fatalf("after refusals that must change nothing: %v", err)
		}
		version(t, st, id, 2)
		is(t, "twice", st.UseCode(ctx, id, "code", "new", "newer"), accounts.ErrNoReset)
	})
}

// Each of these is a race that two requests, or two servers, run against each other.
func TestAtOnce(t *testing.T) {
	const many = 20
	count := func(fn func() bool) int {
		var n atomic.Int32
		var wg sync.WaitGroup
		for range many {
			wg.Go(func() {
				if fn() {
					n.Add(1)
				}
			})
		}
		wg.Wait()
		return int(n.Load())
	}
	eachStore(t, func(t *testing.T, st accounts.Store) {
		now := time.Now()
		if n := count(func() bool { _, err := st.Create(ctx, "one@example.com", "hash", nil); return err == nil }); n != 1 {
			t.Errorf("%d accounts for one address", n)
		}
		u, err := st.ByEmail(ctx, "one@example.com")
		if err != nil {
			t.Fatal(err)
		}
		if err := st.KeepSession(ctx, "jti", u.ID, now, now.Add(time.Hour)); err != nil {
			t.Fatal(err)
		}
		if n := count(func() bool { r, err := st.Rotate(ctx, "jti", u.ID, now); return err == nil && r == accounts.RotateOK }); n != 1 {
			t.Errorf("a token was spent %d times", n)
		}
		if _, err := st.KeepCode(ctx, u.ID, "code", now); err != nil {
			t.Fatal(err)
		}
		if n := count(func() bool { _, err := st.TryCode(ctx, u.ID, now); return err == nil }); n != 5 {
			t.Errorf("a code took %d tries", n)
		}
		l := accounts.Use{Limit: accounts.Limit{Name: "l", Burst: 7, Every: time.Hour}, By: "a"}
		if n := count(func() bool { w, err := st.Take(ctx, now, l); return err == nil && w == 0 }); n != 7 {
			t.Errorf("a limit of 7 let %d through", n)
		}
		if n := count(func() bool { _, err := st.SetPassword(ctx, u.ID, "hash", "new"); return err == nil }); n != 1 {
			t.Errorf("%d changes against one hash", n)
		}
	})
}

func TestLimits(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		now := time.Now().Truncate(time.Millisecond)
		small := accounts.Limit{Name: "small", Burst: 2, Every: time.Minute}
		large := accounts.Limit{Name: "large", Burst: 3, Every: time.Hour}
		a, b, all := accounts.Use{Limit: small, By: "a"}, accounts.Use{Limit: small, By: "b"}, accounts.Use{Limit: large}
		take := func(at time.Time, want time.Duration, uses ...accounts.Use) {
			t.Helper()
			if wait, err := st.Take(ctx, at, uses...); err != nil || wait != want {
				t.Fatalf("take = %v %v, want %v", wait, err, want)
			}
		}
		take(now, 0, a, all)
		take(now, 0, a, all)
		take(now, time.Minute, all, a) // a has none left, so the one of all is not spent
		take(now, 0, b, all)
		take(now, time.Hour, b, all)
		take(now, 0, b) // nor was b's
		take(now.Add(time.Minute-time.Millisecond), time.Millisecond, a)
		take(now.Add(time.Minute), 0, a)
		take(now.Add(time.Minute), time.Minute, a)
		if err := st.GiveBack(ctx, a); err != nil {
			t.Fatal(err)
		}
		take(now.Add(time.Minute), 0, a)
		// Whole again after a rest, and not more than whole.
		take(now.Add(time.Hour), 0, a)
		take(now.Add(time.Hour), 0, a)
		take(now.Add(time.Hour), time.Minute, a)
		if err := st.GiveBack(ctx, accounts.Use{Limit: small, By: "nobody"}); err != nil {
			t.Fatal(err)
		}
	})
}

// memory is the contract in as few lines as it takes. Its ids have no order, as a side may do.
type memory struct {
	mu       sync.Mutex
	users    map[int64]models.User
	sessions map[string]*memorySession
	codes    map[int64]accounts.Code
	limits   map[string]time.Time
}

type memorySession struct {
	accounts.Session
	id int64
}

func newMemory() *memory {
	return &memory{users: map[int64]models.User{}, sessions: map[string]*memorySession{}, codes: map[int64]accounts.Code{}, limits: map[string]time.Time{}}
}

func (m *memory) find(email string) (models.User, bool) {
	for _, u := range m.users {
		if accounts.Key(u.Email) == accounts.Key(email) {
			return u, true
		}
	}
	return models.User{}, false
}

func (m *memory) Create(_ context.Context, email, hash string, _ *time.Time) (models.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if hash == "" {
		return models.User{}, accounts.ErrEmptyHash
	}
	if _, ok := m.find(email); ok {
		return models.User{}, accounts.ErrEmailTaken
	}
	u := models.User{ID: rand.Int64N(accounts.MaxID) + 1, Email: email, Password: hash, TokenVersion: 1, CreatedAt: time.Now()}
	m.users[u.ID] = u
	return u, nil
}

func (m *memory) ByEmail(_ context.Context, email string) (models.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if u, ok := m.find(email); ok {
		return u, nil
	}
	return models.User{}, accounts.ErrNone
}

func (m *memory) ByID(_ context.Context, id int64) (models.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if u, ok := m.users[id]; ok {
		return u, nil
	}
	return models.User{}, accounts.ErrNone
}

func (m *memory) Version(ctx context.Context, id int64) (int, error) {
	u, err := m.ByID(ctx, id)
	return u.TokenVersion, err
}

func (m *memory) set(id int64, was, hash string) (int, error) {
	if hash == "" {
		return 0, accounts.ErrEmptyHash
	}
	u, ok := m.users[id]
	if !ok || u.Password != was {
		return 0, accounts.ErrPasswordChanged
	}
	u.Password = hash
	u.TokenVersion++
	m.users[id] = u
	return u.TokenVersion, nil
}

func (m *memory) SetPassword(_ context.Context, id int64, was, hash string) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.set(id, was, hash)
}

func (m *memory) SetEmail(_ context.Context, id int64, was, email string) (models.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if other, ok := m.find(email); ok && other.ID != id {
		return models.User{}, accounts.ErrEmailTaken
	}
	u, ok := m.users[id]
	if !ok || u.Password != was {
		return models.User{}, accounts.ErrPasswordChanged
	}
	if accounts.Key(u.Email) != accounts.Key(email) {
		u.TokenVersion++
	}
	u.Email = email
	m.users[id] = u
	return u, nil
}

func (m *memory) EndSessions(_ context.Context, id int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if u, ok := m.users[id]; ok {
		u.TokenVersion++
		m.users[id] = u
	}
	return nil
}

func (m *memory) Delete(_ context.Context, id int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.users, id)
	delete(m.codes, id)
	return nil
}

func (m *memory) KeepSession(_ context.Context, jti string, id int64, _, _ time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sessions[jti] = &memorySession{id: id}
	return nil
}

func (m *memory) Rotate(_ context.Context, jti string, id int64, now time.Time) (accounts.Rotation, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if s := m.sessions[jti]; s != nil && s.id == id {
		return s.Rotate(now), nil
	}
	return accounts.RotateUnknown, nil
}

func (m *memory) Revoke(_ context.Context, jti string, id int64, now time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if s := m.sessions[jti]; s != nil && s.id == id {
		s.Revoked = now
	}
	return nil
}

func (m *memory) KeepCode(_ context.Context, id int64, hash string, now time.Time) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	c := m.codes[id]
	locked := c.Renew(hash, now)
	m.codes[id] = c
	return locked, nil
}

func (m *memory) TryCode(_ context.Context, id int64, now time.Time) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	c := m.codes[id]
	hash, err := c.Try(now)
	m.codes[id] = c
	return hash, err
}

func (m *memory) UseCode(_ context.Context, id int64, code, was, hash string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if hash != "" && m.codes[id].Hash != code {
		return accounts.ErrNoReset
	}
	if _, err := m.set(id, was, hash); errors.Is(err, accounts.ErrPasswordChanged) {
		return accounts.ErrNoReset
	} else if err != nil {
		return err
	}
	delete(m.codes, id)
	return nil
}

func (m *memory) Take(_ context.Context, now time.Time, uses ...accounts.Use) (time.Duration, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	next := map[string]time.Time{}
	for _, u := range uses {
		at, wait := u.Take(m.limits[u.Row()], now)
		if wait > 0 {
			return wait, nil
		}
		next[u.Row()] = at
	}
	for row, at := range next {
		m.limits[row] = at
	}
	return 0, nil
}

func (m *memory) GiveBack(_ context.Context, uses ...accounts.Use) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, u := range uses {
		if at, ok := m.limits[u.Row()]; ok {
			m.limits[u.Row()] = at.Add(-u.Every)
		}
	}
	return nil
}
