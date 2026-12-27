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
	a, s := Accounts{d}, Sync{d}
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

// A slow server that was overtaken while it tidied must not delete what the other one has moved.
func TestAReplaceThatWasOvertakenDeletesNothing(t *testing.T) {
	d := open(t)
	if _, err := d.person(1).Set(ctx, person{Version: 1}); err != nil {
		t.Fatal(err)
	}
	s := Sync{d}
	for _, push := range []string{"a", "b", "c"} {
		if _, _, err := s.Append(ctx, 1, push, body(push)); err != nil {
			t.Fatal(err)
		}
	}
	found, err := d.parcel(1, 2).Get(ctx)
	if err != nil {
		t.Fatal(err)
	}
	moved := body("a and b")
	moved.Seq = 2
	if err := s.Replace(ctx, 1, 0, 3, []phonesync.Parcel{moved}); err != nil {
		t.Fatal(err)
	}
	if _, err := d.parcel(1, 2).Delete(ctx, asItWas(found)); overtaken(err) != errOvertaken {
		t.Fatal("deleted, or another error:", err)
	}
	left, err := s.Since(ctx, 1, 0, 9, 9, 99)
	if err != nil || len(left) != 1 || string(left[0].Body) != "a and b" {
		t.Fatal(left, err)
	}
}
