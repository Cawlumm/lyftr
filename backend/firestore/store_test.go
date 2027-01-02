//go:build firestore

package firestore

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	fs "cloud.google.com/go/firestore"
	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/phonephotos"
	"github.com/Cawlumm/lyftr-backend/phonesync"
	"google.golang.org/api/option"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

var ctx = context.Background()

// open is firestoretest.Open, which a test inside the package cannot use.
func open(t *testing.T) *DB {
	t.Helper()
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("NOT TESTED: FIRESTORE_EMULATOR_HOST is not set")
	}
	d, err := Open(ctx, "test-"+random(8), "(default)")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { d.Close() })
	return d
}

func body(text string) phonesync.Parcel {
	return phonesync.Parcel{Docs: 1, Size: len(text), Body: []byte(text)}
}

// A server that stops between the steps of a deletion leaves an account that is gone for everybody, and
// the next one to start does the rest.
func TestADeletionThatStoppedHalfwayIsFinished(t *testing.T) {
	d := open(t)
	a, s := Accounts{d}, Sync{DB: d}
	u, err := a.Create(ctx, "a@example.com", "hash", nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := a.KeepSession(ctx, "jti", "", u.ID, time.Now(), time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.Append(ctx, u.ID, "p", body("x")); err != nil {
		t.Fatal(err)
	}
	// More full photos than one step deletes.
	p := Photos{d}
	for n := range 25 {
		if _, err := p.Put(ctx, u.ID, phonephotos.Photo{ID: fmt.Sprintf("%032x", n), Full: make([]byte, phonephotos.MaxStored), Thumb: []byte("t")}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := d.person(u.ID).Set(ctx, person{Gone: true}); err != nil { // the first step, and no more
		t.Fatal(err)
	}
	if _, err := a.ByID(ctx, u.ID); !errors.Is(err, accounts.ErrNone) {
		t.Fatal(err)
	}
	if _, _, err := s.Append(ctx, u.ID, "q", body("y")); !errors.Is(err, phonesync.ErrNobody) {
		t.Fatal(err)
	}
	if _, err := p.Put(ctx, u.ID, phonephotos.Photo{ID: fmt.Sprintf("%032x", 99), Full: []byte("f"), Thumb: []byte("t")}); !errors.Is(err, phonephotos.ErrNobody) {
		t.Fatal(err)
	}
	if err := d.FinishDeletes(ctx); err != nil {
		t.Fatal(err)
	}
	for _, c := range []*fs.CollectionRef{d.photos(u.ID), d.photoFiles(u.ID)} {
		if left, err := c.Documents(ctx).GetAll(); err != nil || len(left) != 0 {
			t.Fatal("its photos are still there:", c.ID, len(left), err)
		}
	}
	if _, err := d.person(u.ID).Get(ctx); !missing(err) {
		t.Fatal("the account is still there:", err)
	}
	if _, err := d.session("jti").Get(ctx); !missing(err) {
		t.Fatal("its session is still there:", err)
	}
	if _, err := d.parcel(u.ID, 1).Get(ctx); !missing(err) {
		t.Fatal("its log is still there:", err)
	}
}

// Deleting an account takes several steps, and the person may hang up before the last.
func TestADeletionGoesOnWithoutTheCaller(t *testing.T) {
	d := open(t)
	u, err := Accounts{d}.Create(ctx, "a@example.com", "hash", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := (Sync{DB: d}).Append(ctx, u.ID, "p", body("x")); err != nil {
		t.Fatal(err)
	}
	gone, hangUp := context.WithCancel(ctx)
	hangUp()
	if err := d.remove(gone, u.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := d.person(u.ID).Get(ctx); !missing(err) {
		t.Fatal("the account is still there:", err)
	}
	if _, err := d.parcel(u.ID, 1).Get(ctx); !missing(err) {
		t.Fatal("its log is still there:", err)
	}
}

// losing is open, but the answer to the first commit of each call that is watched gets lost, after which the
// client runs the transaction again.
func losing(t *testing.T) (d *DB, lose *atomic.Bool) {
	t.Helper()
	open(t) // skips without an emulator
	lose = new(atomic.Bool)
	conn, err := grpc.NewClient("passthrough:///"+os.Getenv("FIRESTORE_EMULATOR_HOST"),
		grpc.WithTransportCredentials(insecure.NewCredentials()),
		grpc.WithUnaryInterceptor(func(ctx context.Context, method string, req, reply any, cc *grpc.ClientConn, call grpc.UnaryInvoker, opts ...grpc.CallOption) error {
			err := call(metadata.AppendToOutgoingContext(ctx, "authorization", "Bearer owner"), method, req, reply, cc, opts...)
			if err == nil && strings.HasSuffix(method, "/Commit") && lose.CompareAndSwap(true, false) {
				return status.Error(codes.Aborted, "the answer got lost")
			}
			return err
		}))
	if err != nil {
		t.Fatal(err)
	}
	c, err := fs.NewClient(ctx, "test-"+random(8), option.WithGRPCConn(conn))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	return &DB{c: c}, lose
}

func TestAChangeWhoseAnswerGotLostIsNotRefused(t *testing.T) {
	d, lose := losing(t)
	a, now := Accounts{d}, time.Now()
	consent := now.UTC().Truncate(time.Microsecond)
	lost := func(what string, do func() error) {
		t.Helper()
		lose.Store(true)
		if err := do(); err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		if lose.Load() {
			t.Fatalf("%s: no answer got lost", what)
		}
	}
	var u models.User
	lost("create", func() (err error) { u, err = a.Create(ctx, "a@example.com", "hash", &consent); return err })
	var p person
	if s, err := d.person(u.ID).Get(ctx); err != nil || s.DataTo(&p) != nil || p.Consent == nil || !p.Consent.Equal(consent) {
		t.Fatalf("the consent was not kept: %+v %v", p, err)
	}
	lost("session", func() error { return a.KeepSession(ctx, "jti", "", u.ID, now, now.Add(time.Hour)) })
	lost("password", func() error {
		v, err := a.SetPassword(ctx, u.ID, "hash", "second", accounts.Identity{})
		if err == nil && v != 2 {
			return fmt.Errorf("version %d", v)
		}
		return err
	})
	u.Password = "second"
	lost("keep a code", func() error { return a.KeepCode(ctx, u.ID, "code", now) })
	lost("use a code", func() error { return a.UseCode(ctx, u, "code", "third", now) })
	lost("address", func() error { _, err := a.SetEmail(ctx, u.ID, "third", "b@example.com"); return err })
	who := accounts.Identity{Provider: "apple", Subject: "s", Email: "b@example.com", Added: now}
	once := accounts.Use{Limit: accounts.Limit{Name: "once", Burst: 1, Every: time.Hour}, By: "a"}
	lost("a limit of one", func() error {
		wait, err := a.Take(ctx, now, once)
		if err == nil && wait > 0 {
			return errors.New("refused")
		}
		return err
	})
	if wait, err := a.Take(ctx, now, once); err != nil || wait == 0 {
		t.Fatal("a limit of one let two through:", wait, err)
	}
	lost("join", func() error { return a.Join(ctx, u.ID, "third", who) })
	lost("create with an identity", func() error {
		_, err := a.Create(ctx, "c@example.com", "hash", nil, accounts.Identity{Provider: "google", Subject: "s", Email: "c@example.com", Added: now})
		return err
	})
	lost("sign out everywhere", func() error { return a.EndSessions(ctx, u.ID) })
	if v, err := a.Version(ctx, u.ID); err != nil || v != 5 {
		t.Fatal(v, err)
	}
	if err := a.UseCode(ctx, u, "code", "third", now); !errors.Is(err, accounts.ErrNoReset) {
		t.Fatal("a code worked twice:", err)
	}
}

// logOf gives account 1 a log of the texts, one in each parcel.
func logOf(t *testing.T, d *DB, texts ...string) Sync {
	t.Helper()
	if _, err := d.person(1).Set(ctx, person{Version: 1}); err != nil {
		t.Fatal(err)
	}
	for _, text := range texts {
		if _, _, err := (Sync{DB: d}).Append(ctx, 1, text, body(text)); err != nil {
			t.Fatal(err)
		}
	}
	return Sync{DB: d}
}

func merged(seq int64, text string) phonesync.Parcel {
	p := body(text)
	p.Seq = seq
	return p
}

// A slow server that was overtaken while it tidied must not delete what the other one has moved. The
// other one does all its work between two steps of the slow one, and leaves the third parcel as it was.
func TestAReplaceThatWasOvertakenDeletesNothing(t *testing.T) {
	d := open(t)
	s := logOf(t, d, "a", "b", "c")
	was, err := s.Log(ctx, 1)
	if err != nil {
		t.Fatal(err)
	}
	slow := s
	slow.marked = func() {
		now, err := s.Log(ctx, 1)
		if err != nil || !now.Unfinished {
			t.Fatalf("%+v %v", now, err)
		}
		if err := s.Replace(ctx, 1, now, 3, []phonesync.Parcel{merged(2, "a and b"), merged(3, "c")}); err != nil {
			t.Fatal(err)
		}
	}
	if err := slow.Replace(ctx, 1, was, 3, []phonesync.Parcel{merged(3, "a, b and c")}); !errors.Is(err, errOvertaken) {
		t.Fatal(err)
	}
	left, err := s.Since(ctx, 1, 0, 9, 9, 99)
	if err != nil || len(left) != 2 || string(left[0].Body) != "a and b" || string(left[1].Body) != "c" {
		t.Fatal(left, err)
	}
	if log, err := s.Log(ctx, 1); err != nil || log.Unfinished {
		t.Fatalf("%+v %v", log, err)
	}
}

// A replace that stops after its first step says so, and one made after it puts everything right.
func TestAReplaceThatStoppedHalfwayIsDoneAgain(t *testing.T) {
	d := open(t)
	s := logOf(t, d, "a", "b")
	was, _ := s.Log(ctx, 1)
	stopping, stop := context.WithCancel(ctx)
	halfway := s
	halfway.marked = stop
	if err := halfway.Replace(stopping, 1, was, 2, []phonesync.Parcel{merged(2, "both")}); err == nil {
		t.Fatal("it did not stop")
	}
	log, err := s.Log(ctx, 1)
	if err != nil || !log.Unfinished || log.Tidied != 2 {
		t.Fatalf("%+v %v", log, err)
	}
	if err := s.Replace(ctx, 1, log, 2, []phonesync.Parcel{merged(2, "both")}); err != nil {
		t.Fatal(err)
	}
	var p person
	if snap, err := d.person(1).Get(ctx); err != nil || snap.DataTo(&p) != nil || p.Sync.Unfinished || p.Sync.Text != 4 || p.Sync.Docs != 1 {
		t.Fatalf("%+v %v", p.Sync, err)
	}
}

// A copy brings back who had left, and its numbers mean nothing to the phones any more.
func TestADatabasePutBackIsMadeFit(t *testing.T) {
	d := open(t)
	a, s := Accounts{d}, Sync{DB: d}
	var ids []int64
	for _, email := range []string{"stays@example.com", "left@example.com", "never-synced@example.com"} {
		u, err := a.Create(ctx, email, "hash", nil)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, u.ID)
	}
	for _, id := range ids[:2] {
		if _, _, err := s.Append(ctx, id, "p", body("x")); err != nil {
			t.Fatal(err)
		}
	}
	before, err := s.Log(ctx, ids[0])
	if err != nil {
		t.Fatal(err)
	}
	if n, err := d.Restored(ctx, []int64{ids[1], 12345}); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	if after, err := s.Log(ctx, ids[0]); err != nil || after.Epoch == before.Epoch || after.Epoch == "" || after.Seq != 1 {
		t.Fatalf("%+v %v", after, err)
	}
	if _, err := a.ByID(ctx, ids[1]); !errors.Is(err, accounts.ErrNone) {
		t.Fatal("somebody who had left is back:", err)
	}
	if log, err := s.Log(ctx, ids[2]); err != nil || log.Epoch != "" {
		t.Fatalf("%+v %v", log, err)
	}
}
