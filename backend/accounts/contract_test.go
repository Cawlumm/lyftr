package accounts_test

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"math/rand/v2"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/google/uuid"
)

// eachStore runs a test against every side of the Store contract.
func eachStore(t *testing.T, fn func(t *testing.T, st accounts.Store)) {
	t.Run("sqlite", func(t *testing.T) { fn(t, openSQLite(t)) })
	t.Run("memory", func(t *testing.T) { fn(t, newMemory()) })
	if openFirestore != nil {
		t.Run("firestore", func(t *testing.T) { fn(t, openFirestore(t)) })
	}
}

// openFirestore is set in a build with the tag firestore.
var openFirestore func(t *testing.T) accounts.Store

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

		if v, err := st.SetPassword(ctx, u.ID, "hash", "new", accounts.Identity{}); err != nil || v != 3 {
			t.Fatalf("set password = %d %v", v, err)
		}
		_, err = st.SetPassword(ctx, u.ID, "hash", "other", accounts.Identity{})
		is(t, "against an old hash", err, accounts.ErrPasswordChanged)
		_, err = st.SetPassword(ctx, u.ID, "new", "", accounts.Identity{})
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
		again := create(t, st, "moved@example.com")
		if again.ID == u.ID || again.TokenVersion != 1 {
			t.Fatalf("a new account got the old one's id: %+v", again)
		}
		// Nor when the one that goes is the newest.
		if err := st.Delete(ctx, again.ID); err != nil {
			t.Fatal(err)
		}
		if next := create(t, st, "moved@example.com"); next.ID == again.ID {
			t.Fatalf("a new account got the newest one's id: %+v", next)
		}
	})
}

// A request may still be on its way when its account is deleted, here or on another server.
func TestNothingIsStoredForAnAccountThatIsGone(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		now := time.Now()
		u := create(t, st, "a@example.com")
		if err := errors.Join(st.KeepSession(ctx, "old", "", u.ID, now, now.Add(time.Hour)), st.KeepCode(ctx, u.ID, "code", now)); err != nil {
			t.Fatal(err)
		}
		if err := st.Delete(ctx, u.ID); err != nil {
			t.Fatal(err)
		}
		is(t, "a session", st.KeepSession(ctx, "new", "", u.ID, now, now.Add(time.Hour)), accounts.ErrNone)
		is(t, "a successor", st.KeepSession(ctx, "next", "old", u.ID, now, now.Add(time.Hour)), accounts.ErrNone)
		for _, jti := range []string{"old", "new", "next"} {
			if r, err := st.Rotate(ctx, jti, u.ID, now); err != nil || r != accounts.RotateUnknown {
				t.Fatalf("rotate %s = %v %v", jti, r, err)
			}
		}
		is(t, "a code", st.KeepCode(ctx, u.ID, "late", now), accounts.ErrNone)
		for _, code := range []string{"code", "late"} {
			if ok, err := st.HasCode(ctx, u.ID, code, now); ok || err != nil {
				t.Fatal(code, ok, err)
			}
			is(t, "using "+code, st.UseCode(ctx, u, code, "new", now), accounts.ErrNoReset)
		}
		_, err := st.SetPassword(ctx, u.ID, "hash", "new", accounts.Identity{})
		is(t, "a password", err, accounts.ErrPasswordChanged)
		_, err = st.SetEmail(ctx, u.ID, "hash", "b@example.com")
		is(t, "an address", err, accounts.ErrPasswordChanged)
		if err := errors.Join(st.Revoke(ctx, "old", u.ID, now), st.EndSessions(ctx, u.ID)); err != nil {
			t.Fatal(err)
		}
		is(t, "an identity", st.Join(ctx, u.ID, "hash", identity("apple", "s", u.Email)), accounts.ErrPasswordChanged)
		_, err = st.ByIdentity(ctx, "apple", "s")
		is(t, "by that identity", err, accounts.ErrNone)
		_, err = st.ByID(ctx, u.ID)
		is(t, "afterwards", err, accounts.ErrNone)
	})
}

func identity(provider, subject, email string) accounts.Identity {
	return accounts.Identity{Provider: provider, Subject: subject, Email: email, Added: time.Unix(1700000000, 0).UTC()}
}

func TestIdentities(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		belongs := func(provider, subject string, want int64) {
			t.Helper()
			u, err := st.ByIdentity(ctx, provider, subject)
			if want == 0 {
				is(t, provider+" "+subject, err, accounts.ErrNone)
			} else if err != nil || u.ID != want || u.Email == "" || u.Password == "" || u.TokenVersion < 1 {
				t.Fatalf("%s %s = %+v %v, want account %d", provider, subject, u, err, want)
			}
		}
		holds := func(id int64, want ...accounts.Identity) {
			t.Helper()
			got, err := st.Identities(ctx, id)
			if err != nil || !slices.EqualFunc(got, want, func(a, b accounts.Identity) bool {
				return a.Provider == b.Provider && a.Subject == b.Subject && a.Email == b.Email && a.Added.Equal(b.Added)
			}) {
				t.Fatalf("identities = %+v %v, want %+v", got, err, want)
			}
		}
		none := accounts.NoPassword()
		apple := identity("apple", "one", "A@example.com")
		a, err := st.Create(ctx, "a@example.com", none, nil, apple)
		if err != nil || a.Password != none {
			t.Fatal(a, err)
		}
		b := create(t, st, "b@example.com")
		belongs("apple", "one", a.ID)
		belongs("google", "one", 0)
		holds(a.ID, apple)
		holds(b.ID)
		holds(999)

		// Nothing is left of an account that was refused.
		_, err = st.Create(ctx, "c@example.com", "hash", nil, identity("google", "new", "c@example.com"), apple)
		is(t, "a second account for one person", err, accounts.ErrIdentityTaken)
		_, err = st.ByEmail(ctx, "c@example.com")
		is(t, "the refused account", err, accounts.ErrNone)
		belongs("google", "new", 0)
		_, err = st.Create(ctx, "A@example.com", "hash", nil, identity("google", "new", "a@example.com"))
		is(t, "an address in use", err, accounts.ErrEmailTaken)
		belongs("google", "new", 0)

		google := identity("google", "two", "b@example.com")
		is(t, "against an old hash", st.Join(ctx, b.ID, "old", google), accounts.ErrPasswordChanged)
		is(t, "another account's", st.Join(ctx, b.ID, "hash", apple), accounts.ErrIdentityTaken)
		holds(b.ID)
		for range 2 {
			if err := st.Join(ctx, b.ID, "hash", google); err != nil {
				t.Fatal(err)
			}
		}
		if err := st.Join(ctx, a.ID, none, identity("google", "three", "a@example.com")); err != nil {
			t.Fatal(err)
		}
		holds(a.ID, apple, identity("google", "three", "a@example.com"))
		// Another one from the same provider takes its place, and the first is free again.
		if err := st.Join(ctx, a.ID, none, identity("google", "four", "a@example.com")); err != nil {
			t.Fatal(err)
		}
		belongs("google", "three", 0)
		belongs("google", "four", a.ID)
		version(t, st, a.ID, 1)

		// A reset by mail leaves what confirms the address, in any spelling, and nothing else.
		now := time.Now()
		if a, err = st.SetEmail(ctx, a.ID, none, "moved@example.com"); err != nil {
			t.Fatal(err)
		}
		a.Password = none
		moved := identity("google", "four", "MOVED@example.com")
		if err := errors.Join(st.Join(ctx, a.ID, none, moved), st.KeepCode(ctx, a.ID, "code", now), st.UseCode(ctx, a, "code", "hash", now)); err != nil {
			t.Fatal(err)
		}
		holds(a.ID, moved)
		belongs("apple", "one", 0)

		// So does a new password, but for the one the person has just signed in with.
		if err := errors.Join(st.Join(ctx, a.ID, "hash", identity("google", "four", "old@example.com")), st.Join(ctx, a.ID, "hash", identity("apple", "one", "old@example.com"))); err != nil {
			t.Fatal(err)
		}
		if _, err := st.SetPassword(ctx, a.ID, "hash", "next", identity("google", "four", "")); err != nil {
			t.Fatal(err)
		}
		holds(a.ID, identity("google", "four", "old@example.com"))
		belongs("apple", "one", 0)
		if _, err := st.SetPassword(ctx, a.ID, "next", "hash", identity("google", "somebody else", "")); err != nil {
			t.Fatal(err)
		}
		holds(a.ID)
		if err := st.Join(ctx, a.ID, "hash", moved); err != nil {
			t.Fatal(err)
		}
		if _, err := st.SetPassword(ctx, a.ID, "hash", "next", accounts.Identity{}); err != nil {
			t.Fatal(err)
		}
		holds(a.ID, moved)
		belongs("google", "four", a.ID)

		if err := st.Delete(ctx, a.ID); err != nil {
			t.Fatal(err)
		}
		belongs("google", "four", 0)
		holds(a.ID)
		if _, err := st.Create(ctx, "again@example.com", none, nil, moved); err != nil {
			t.Fatal("somebody who left cannot come back:", err)
		}
		belongs("google", "two", b.ID)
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
		keep := func(jti, after string) {
			t.Helper()
			if err := st.KeepSession(ctx, jti, after, a, now, now.Add(30*24*time.Hour)); err != nil {
				t.Fatal(err)
			}
		}
		revoke := func(jti string, id int64) {
			t.Helper()
			if err := st.Revoke(ctx, jti, id, now); err != nil {
				t.Fatal(err)
			}
		}
		keep("one", "")
		keep("two", "")
		rotate("none", a, now, accounts.RotateUnknown)
		rotate("one", b, now, accounts.RotateUnknown)
		rotate("one", a, now, accounts.RotateOK)
		rotate("one", a, now.Add(accounts.RefreshGrace-time.Minute), accounts.RotateReplay)
		rotate("one", a, now.Add(accounts.RefreshGrace+time.Minute), accounts.RotateReuse)
		revoke("two", b)
		revoke("none", a)
		rotate("two", a, now, accounts.RotateOK)
		revoke("two", a)
		revoke("two", a)
		rotate("two", a, now, accounts.RotateRevoked)

		// Whichever token of a session is revoked, all of it ends, and nothing else.
		for _, end := range []string{"first", "second", "third"} {
			keep(end+"-other", "")
			for i, jti := range []string{"first", "second", "third"} {
				keep(end+jti, []string{"", end + "first", end + "second"}[i])
			}
			rotate(end+"first", a, now, accounts.RotateOK)
			revoke(end+end, a)
			for _, jti := range []string{"first", "second", "third"} {
				rotate(end+jti, a, now, accounts.RotateRevoked)
			}
			// A refresh that was answered while the person signed out.
			keep(end+"late", end+"third")
			rotate(end+"late", a, now, accounts.RotateRevoked)
			rotate(end+"-other", a, now, accounts.RotateOK)
		}
	})
}

func TestCodes(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		u, b := create(t, st, "a@example.com"), create(t, st, "b@example.com")
		now := time.Now()
		works := func(id int64, code string, at time.Time, want bool) {
			t.Helper()
			if ok, err := st.HasCode(ctx, id, code, at); err != nil || ok != want {
				t.Fatalf("%s works = %v %v, want %v", code, ok, err, want)
			}
		}
		works(u.ID, "", now, false)
		works(u.ID, "first", now, false)
		// Later ones do not take the earlier away, and wrong ones take nothing away.
		for i, code := range []string{"first", "second", "third"} {
			if err := st.KeepCode(ctx, u.ID, code, now.Add(time.Duration(i)*time.Minute)); err != nil {
				t.Fatal(err)
			}
		}
		for range 30 {
			works(u.ID, "wrong", now, false)
		}
		late := now.Add(2 * time.Minute)
		for _, code := range []string{"first", "second", "third"} {
			works(u.ID, code, late, true)
			works(b.ID, code, late, false)
		}
		works(u.ID, "first", now.Add(accounts.CodeLife), false)
		works(u.ID, "third", now.Add(accounts.CodeLife), true)

		moved, changed := u, u
		moved.Email, changed.Password = "old@example.com", "other"
		is(t, "a wrong code", st.UseCode(ctx, u, "wrong", "new", late), accounts.ErrNoReset)
		is(t, "one that ran out", st.UseCode(ctx, u, "first", "new", now.Add(accounts.CodeLife)), accounts.ErrNoReset)
		is(t, "another account's", st.UseCode(ctx, b, "first", "new", late), accounts.ErrNoReset)
		is(t, "another address", st.UseCode(ctx, moved, "first", "new", late), accounts.ErrNoReset)
		is(t, "another password", st.UseCode(ctx, changed, "first", "new", late), accounts.ErrNoReset)
		is(t, "an empty hash", st.UseCode(ctx, u, "first", "", late), accounts.ErrEmptyHash)
		version(t, st, u.ID, 1)
		if err := st.UseCode(ctx, u, "first", "new", late); err != nil {
			t.Fatalf("after refusals that must change nothing: %v", err)
		}
		version(t, st, u.ID, 2)
		u.Password = "new"
		for _, code := range []string{"first", "second", "third"} {
			works(u.ID, code, late, false)
			is(t, code+" afterwards", st.UseCode(ctx, u, code, "newer", late), accounts.ErrNoReset)
		}
	})
}

// Each of these is a race that two requests, or two servers, run against each other.
func TestAtOnce(t *testing.T) {
	many := 20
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
		// Firestore's emulator holds each account locked for seconds when many want it.
		if many = 20; strings.HasSuffix(t.Name(), "/firestore") {
			many = 10
		}
		now := time.Now()
		if n := count(func() bool { _, err := st.Create(ctx, "one@example.com", "hash", nil); return err == nil }); n != 1 {
			t.Errorf("%d accounts for one address", n)
		}
		var n atomic.Int32
		who := identity("apple", "one", "one@example.com")
		if n := count(func() bool {
			_, err := st.Create(ctx, fmt.Sprintf("apple%d@example.com", n.Add(1)), "hash", nil, who)
			return err == nil
		}); n != 1 {
			t.Errorf("%d accounts for one person", n)
		}
		u, err := st.ByEmail(ctx, "one@example.com")
		if err != nil {
			t.Fatal(err)
		}
		if err := st.KeepSession(ctx, "jti", "", u.ID, now, now.Add(time.Hour)); err != nil {
			t.Fatal(err)
		}
		if n := count(func() bool { r, err := st.Rotate(ctx, "jti", u.ID, now); return err == nil && r == accounts.RotateOK }); n != 1 {
			t.Errorf("a token was spent %d times", n)
		}
		if err := st.KeepCode(ctx, u.ID, "code", now); err != nil {
			t.Fatal(err)
		}
		if n := count(func() bool { return st.UseCode(ctx, u, "code", "hash", now) == nil }); n != 1 {
			t.Errorf("a code worked %d times", n)
		}
		l := accounts.Use{Limit: accounts.Limit{Name: "l", Burst: 7, Every: time.Hour}, By: "a"}
		if n := count(func() bool { w, err := st.Take(ctx, now, l); return err == nil && w == 0 }); n != 7 {
			t.Errorf("a limit of 7 let %d through", n)
		}
		if n := count(func() bool {
			_, err := st.SetPassword(ctx, u.ID, "hash", "new", accounts.Identity{})
			return err == nil
		}); n != 1 {
			t.Errorf("%d changes against one hash", n)
		}

		// Two that raise the version: neither may be lost, or sessions one of them ended go on.
		before, err := st.Version(ctx, u.ID)
		if err != nil {
			t.Fatal(err)
		}
		if n := count(func() bool { return st.EndSessions(ctx, u.ID) == nil }); n != many {
			t.Fatal(n)
		}
		version(t, st, u.ID, before+many)
		if n := count(func() bool {
			_, err := st.SetPassword(ctx, u.ID, "new", "newer", accounts.Identity{})
			return errors.Join(err, st.EndSessions(ctx, u.ID)) == nil
		}); n != 1 {
			t.Errorf("%d changes against one hash", n)
		}
		version(t, st, u.ID, before+2*many+1)

		// One address, wanted by a new account and by one that moves.
		var got atomic.Int32
		var wg sync.WaitGroup
		for i := range many {
			wg.Go(func() {
				var err error
				if i%2 == 0 {
					_, err = st.Create(ctx, "wanted@example.com", "hash", nil)
				} else if u, e := st.Create(ctx, fmt.Sprintf("mover%d@example.com", i), "hash", nil); e != nil {
					t.Error(e)
				} else {
					_, err = st.SetEmail(ctx, u.ID, "hash", "Wanted@example.com")
				}
				if err == nil {
					got.Add(1)
				} else if !errors.Is(err, accounts.ErrEmailTaken) {
					t.Error(err)
				}
			})
		}
		wg.Wait()
		if got.Load() != 1 {
			t.Errorf("%d accounts got one address", got.Load())
		}

		// A session is ended while it is being renewed: no token of it may work afterwards.
		for i := range many {
			old, next := fmt.Sprint("old", i), fmt.Sprint("next", i)
			if err := st.KeepSession(ctx, old, "", u.ID, now, now.Add(time.Hour)); err != nil {
				t.Fatal(err)
			}
			wg.Go(func() {
				if r, err := st.Rotate(ctx, old, u.ID, now); err != nil {
					t.Error(err)
				} else if r == accounts.RotateOK {
					if err := st.KeepSession(ctx, next, old, u.ID, now, now.Add(time.Hour)); err != nil {
						t.Error(err)
					}
				}
			})
			wg.Go(func() {
				if err := st.Revoke(ctx, old, u.ID, now); err != nil {
					t.Error(err)
				}
			})
			wg.Wait()
			for _, jti := range []string{old, next} {
				if r, err := st.Rotate(ctx, jti, u.ID, now); err != nil || (r != accounts.RotateRevoked && r != accounts.RotateUnknown) {
					t.Fatalf("%s after the session ended: %v %v", jti, r, err)
				}
			}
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
		spent := func(at time.Time, u accounts.Use, want bool) {
			t.Helper()
			for range 3 { // looking spends nothing
				if got, err := st.Spent(ctx, at, u); err != nil || got != want {
					t.Fatalf("spent = %v %v, want %v", got, err, want)
				}
			}
		}
		spent(now, a, false)
		take(now, 0, a, all)
		spent(now, a, false)
		take(now, 0, a, all)
		spent(now, a, true)
		spent(now.Add(time.Minute), a, false)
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
		// Spent by a server whose clock was a year ahead: nobody waits a year.
		c := accounts.Use{Limit: small, By: "c"}
		take(now.Add(365*24*time.Hour), 0, c)
		take(now, time.Minute, c)
	})
}

// memory is the contract in as few lines as it takes. Its ids have no order, as a side may do.
type memory struct {
	mu       sync.Mutex
	users    map[int64]models.User
	sessions map[string]*memorySession
	codes    map[int64]map[string]time.Time
	social   map[int64]map[string]accounts.Identity
	limits   map[string]time.Time

	outside accounts.Outside
	gone    []accounts.Identity // still to be handed to outside

	shop      map[int64]string
	customers map[string]accounts.Gone // of deleted accounts, still to be handed to forget
	forget    accounts.Forget
}

type memorySession struct {
	accounts.Session
	id    int64
	first string // the token its session began with
}

func newMemory() *memory {
	return &memory{users: map[int64]models.User{}, sessions: map[string]*memorySession{}, codes: map[int64]map[string]time.Time{}, social: map[int64]map[string]accounts.Identity{}, limits: map[string]time.Time{}, shop: map[int64]string{}, customers: map[string]accounts.Gone{}}
}

func (m *memory) find(email string) (models.User, bool) {
	for _, u := range m.users {
		if accounts.Key(u.Email) == accounts.Key(email) {
			return u, true
		}
	}
	return models.User{}, false
}

func (m *memory) Create(_ context.Context, email, hash string, _ *time.Time, with ...accounts.Identity) (models.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if hash == "" {
		return models.User{}, accounts.ErrEmptyHash
	}
	if _, ok := m.find(email); ok {
		return models.User{}, accounts.ErrEmailTaken
	}
	u := models.User{ID: rand.Int64N(accounts.MaxID) + 1, Email: email, Password: hash, TokenVersion: 1, CreatedAt: time.Now()}
	for _, i := range with {
		if m.holder(i.Provider, i.Subject) != 0 {
			return models.User{}, accounts.ErrIdentityTaken
		}
	}
	m.users[u.ID], m.social[u.ID] = u, map[string]accounts.Identity{}
	for _, i := range with {
		m.social[u.ID][i.Provider] = i
	}
	return u, nil
}

// holder is the account of an identity, 0 for none.
func (m *memory) holder(provider, subject string) int64 {
	for id, all := range m.social {
		if i, ok := all[provider]; ok && i.Subject == subject {
			return id
		}
	}
	return 0
}

func (m *memory) ByIdentity(ctx context.Context, provider, subject string) (models.User, error) {
	m.mu.Lock()
	id := m.holder(provider, subject)
	m.mu.Unlock()
	return m.ByID(ctx, id)
}

func (m *memory) Identities(_ context.Context, id int64) (all []accounts.Identity, _ error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, provider := range slices.Sorted(maps.Keys(m.social[id])) {
		all = append(all, m.social[id][provider])
	}
	return all, nil
}

func (m *memory) Join(_ context.Context, id int64, was string, with accounts.Identity) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if u, ok := m.users[id]; !ok || u.Password != was {
		return accounts.ErrPasswordChanged
	}
	if other := m.holder(with.Provider, with.Subject); other != 0 && other != id {
		return accounts.ErrIdentityTaken
	}
	m.social[id][with.Provider] = with
	return nil
}

func (m *memory) ShopID(_ context.Context, id int64) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.users[id]; !ok {
		return "", accounts.ErrNone
	}
	if m.shop[id] == "" {
		m.shop[id] = uuid.NewString()
	}
	return m.shop[id], nil
}

func (m *memory) HeldShopID(_ context.Context, id int64) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.users[id]; !ok {
		return "", nil
	}
	return m.shop[id], nil
}

func (m *memory) OnForgetCustomer(forget accounts.Forget) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.forget = forget
}

func (m *memory) forgetCustomers(ctx context.Context) error {
	m.mu.Lock()
	all, forget := slices.Collect(maps.Values(m.customers)), m.forget
	m.mu.Unlock()
	return accounts.ForgetAll(ctx, forget, all, func(n accounts.Gone) error {
		m.mu.Lock()
		defer m.mu.Unlock()
		m.customers[n.ShopID] = n
		return nil
	}, func(shopID string) error {
		m.mu.Lock()
		defer m.mu.Unlock()
		delete(m.customers, shopID)
		return nil
	})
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

func (m *memory) SetPassword(_ context.Context, id int64, was, hash string, keep accounts.Identity) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	v, err := m.set(id, was, hash)
	if err == nil {
		maps.DeleteFunc(m.social[id], func(_ string, i accounts.Identity) bool {
			return !i.Same(keep) && !i.Confirms(m.users[id].Email)
		})
	}
	return v, err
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

func (m *memory) OnDelete(outside accounts.Outside) { m.outside = outside }

func (m *memory) FinishDeletes(ctx context.Context) error {
	m.mu.Lock()
	all := m.gone
	m.gone = nil
	m.mu.Unlock()
	var failed error
	for _, i := range all {
		if err := m.outside(ctx, i); err != nil {
			failed = errors.Join(failed, err)
			m.mu.Lock()
			m.gone = append(m.gone, i)
			m.mu.Unlock()
		}
	}
	return errors.Join(failed, m.forgetCustomers(ctx))
}

func (m *memory) Delete(ctx context.Context, id int64) error {
	defer func() { _ = m.forgetCustomers(ctx) }()
	m.mu.Lock()
	if m.outside != nil {
		m.gone = slices.AppendSeq(m.gone, maps.Values(m.social[id]))
		defer func() { _ = m.FinishDeletes(ctx) }()
	}
	defer m.mu.Unlock()
	if m.shop[id] != "" {
		m.customers[m.shop[id]] = accounts.Gone{ShopID: m.shop[id]}
		delete(m.shop, id)
	}
	delete(m.users, id)
	delete(m.codes, id)
	delete(m.social, id)
	maps.DeleteFunc(m.sessions, func(_ string, s *memorySession) bool { return s.id == id })
	return nil
}

func (m *memory) KeepSession(_ context.Context, jti, after string, id int64, _, _ time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.users[id]; !ok {
		return accounts.ErrNone
	}
	s := &memorySession{id: id, first: jti}
	if before := m.sessions[after]; before != nil && before.id == id {
		s.first, s.Revoked = before.first, before.Revoked
	}
	m.sessions[jti] = s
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
	if ended := m.sessions[jti]; ended != nil && ended.id == id {
		for _, s := range m.sessions {
			if s.first == ended.first {
				s.Revoked = now
			}
		}
	}
	return nil
}

func (m *memory) KeepCode(_ context.Context, id int64, hash string, now time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.users[id]; !ok {
		return accounts.ErrNone
	}
	if m.codes[id] == nil {
		m.codes[id] = map[string]time.Time{}
	}
	m.codes[id][hash] = now.Add(accounts.CodeLife)
	return nil
}

func (m *memory) HasCode(_ context.Context, id int64, hash string, now time.Time) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.codes[id][hash].After(now), nil
}

func (m *memory) UseCode(_ context.Context, u models.User, code, hash string, now time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if hash == "" {
		return accounts.ErrEmptyHash
	}
	if !m.codes[u.ID][code].After(now) || m.users[u.ID].Email != u.Email {
		return accounts.ErrNoReset
	}
	if _, err := m.set(u.ID, u.Password, hash); err != nil {
		return accounts.ErrNoReset
	}
	delete(m.codes, u.ID)
	maps.DeleteFunc(m.social[u.ID], func(_ string, i accounts.Identity) bool { return !i.Confirms(u.Email) })
	return nil
}

func (m *memory) Spent(_ context.Context, now time.Time, use accounts.Use) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	_, wait := use.Take(m.limits[use.Row()], now)
	return wait > 0, nil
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

// What is kept beside the database is removed too, at once or by a later FinishDeletes.
func TestDeletedIdentitiesAreHandedOutside(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		var down bool
		var handed []string
		st.OnDelete(func(ctx context.Context, i accounts.Identity) error {
			// The account is gone by now, and the store can be read.
			if _, err := st.ByIdentity(ctx, i.Provider, i.Subject); !errors.Is(err, accounts.ErrNone) {
				t.Errorf("still there: %v", err)
			}
			if down {
				return errors.New("no answer")
			}
			handed = append(handed, i.Provider+" "+i.Subject)
			return nil
		})
		want := func(what string, all ...string) {
			t.Helper()
			slices.Sort(handed)
			if !slices.Equal(handed, all) {
				t.Fatal(what, handed)
			}
			handed = nil
		}
		with := func(email, subject string) int64 {
			t.Helper()
			u, err := st.Create(ctx, email, "hash", nil, identity("password", subject, email), identity("google", subject, email))
			if err != nil {
				t.Fatal(err)
			}
			return u.ID
		}

		stays := with("stays@example.com", "stays")
		id := with("a@example.com", "a")
		is(t, "delete", st.Delete(ctx, id), nil)
		want("at once", "google a", "password a")
		is(t, "finish", st.FinishDeletes(ctx), nil)
		want("only once")

		down = true
		id = with("b@example.com", "b")
		is(t, "delete while it cannot", st.Delete(ctx, id), nil)
		_, err := st.ByID(ctx, id)
		is(t, "gone at once", err, accounts.ErrNone)
		with("b@example.com", "b2") // the address is free
		if st.FinishDeletes(ctx) == nil {
			t.Fatal("finished without an answer")
		}
		down = false
		is(t, "finish", st.FinishDeletes(ctx), nil)
		want("later", "google b", "password b")
		is(t, "finish again", st.FinishDeletes(ctx), nil)
		want("only once")
		if _, err := st.ByID(ctx, stays); err != nil {
			t.Fatal(err)
		}
	})
}

// A use that costs several is refused only when none is left, and then counted whole.
func TestAUseOfSeveral(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	u := accounts.Use{Limit: accounts.Limit{Name: "x", Burst: 4, Every: time.Hour}, Cost: 3}
	whole, wait := u.Take(time.Time{}, now)
	if wait != 0 || whole != now.Add(3*time.Hour) {
		t.Fatal(whole, wait)
	}
	if whole, wait = u.Take(whole, now); wait != 0 || whole != now.Add(6*time.Hour) {
		t.Fatal("the last may go over:", whole, wait)
	}
	if _, wait = u.Take(whole, now); wait == 0 {
		t.Fatal("and then no more")
	}
}
