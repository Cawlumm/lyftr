//go:build firestore

package firestore

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/phonesync"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

var ctx = context.Background()

// open is firestoretest.Open, which a test inside the package cannot use.
func open(t *testing.T) *DB {
	t.Helper()
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("NOT TESTED: FIRESTORE_EMULATOR_HOST is not set")
	}
	d, err := Open(ctx, "test-"+random(8))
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
	if _, err := d.person(u.ID).Set(ctx, person{Gone: true}); err != nil { // the first step, and no more
		t.Fatal(err)
	}
	if _, err := a.ByID(ctx, u.ID); !errors.Is(err, accounts.ErrNone) {
		t.Fatal(err)
	}
	if _, _, err := s.Append(ctx, u.ID, "q", body("y")); !errors.Is(err, phonesync.ErrNobody) {
		t.Fatal(err)
	}
	if err := d.FinishDeletes(ctx); err != nil {
		t.Fatal(err)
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

// Deleting an account takes several steps, and the person may hang up after the first.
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
	defer hangUp()
	watched := make(chan struct{})
	it := d.person(u.ID).Snapshots(ctx)
	defer it.Stop()
	if _, err := it.Next(); err != nil {
		t.Fatal(err)
	}
	go func() {
		defer close(watched)
		_, _ = it.Next() // the account is marked as gone
		hangUp()
	}()
	err = d.remove(gone, u.ID)
	<-watched
	if err != nil && !errors.Is(err, context.Canceled) && status.Code(err) != codes.Canceled {
		t.Fatal(err)
	}
	if _, err := d.person(u.ID).Get(ctx); !missing(err) {
		t.Fatal("the account is still there:", err)
	}
	if _, err := d.parcel(u.ID, 1).Get(ctx); !missing(err) {
		t.Fatal("its log is still there:", err)
	}
}

// Firestore runs a transaction again when its answer got lost, also one that was stored.
func TestAChangeThatWasStoredAlreadyIsNotRefused(t *testing.T) {
	d := open(t)
	a, now := Accounts{d}, time.Now()
	consent := now.UTC().Truncate(time.Microsecond)
	u, err := a.Create(ctx, "a@example.com", "hash", &consent)
	if err != nil {
		t.Fatal(err)
	}
	var p person
	if s, err := d.person(u.ID).Get(ctx); err != nil || s.DataTo(&p) != nil || p.Consent == nil || !p.Consent.Equal(consent) {
		t.Fatalf("the consent was not kept: %+v %v", p, err)
	}
	for range 2 {
		if v, err := a.SetPassword(ctx, u.ID, "hash", "second"); err != nil || v != 2 {
			t.Fatal(v, err)
		}
		if err := a.KeepSession(ctx, "jti", "", u.ID, now, now.Add(time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	u.Password = "second"
	if err := a.KeepCode(ctx, u.ID, "code", now); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := a.UseCode(ctx, u, "code", "third", now); err != nil {
			t.Fatal(err)
		}
	}
	if v, err := a.Version(ctx, u.ID); err != nil || v != 3 {
		t.Fatal(v, err)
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
// other one does all its work between two steps of the slow one.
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
