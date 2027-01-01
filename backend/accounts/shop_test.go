package accounts_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/google/uuid"
)

// later moves the clock the notes of gone customers are read by.
func later(t *testing.T) func(time.Duration) {
	at := time.Now()
	accounts.Now = func() time.Time { return at }
	t.Cleanup(func() { accounts.Now = time.Now })
	return func(d time.Duration) { at = at.Add(d) }
}

// company stands in for the payment company.
type company struct {
	mu        sync.Mutex
	answer    error
	asked     []string
	forgotten []string
}

func (c *company) forget(_ context.Context, shopID string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.asked = append(c.asked, shopID)
	if c.answer == nil {
		c.forgotten = append(c.forgotten, shopID)
	}
	return c.answer
}

func shopID(t *testing.T, st accounts.Store, id int64) string {
	t.Helper()
	s, err := st.ShopID(ctx, id)
	if err != nil {
		t.Fatalf("shop id of %d: %v", id, err)
	}
	return s
}

func TestShopID(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		u, other := create(t, st, "one@example.com"), create(t, st, "two@example.com")
		held := func(when, want string) {
			t.Helper()
			for range 2 { // to look makes none
				if got, err := st.HeldShopID(ctx, u.ID); err != nil || got != want {
					t.Fatalf("%s: held %q, %v, want %q", when, got, err, want)
				}
			}
		}
		held("before it is needed", "")

		const at = 4
		var got [at]string
		var wg sync.WaitGroup
		for i := range at {
			wg.Go(func() { got[i], _ = st.ShopID(ctx, u.ID) })
		}
		wg.Wait()
		mine := shopID(t, st, u.ID)
		for _, g := range got {
			if g != mine {
				t.Fatalf("first needs at once got %q", got)
			}
		}
		held("once made", mine)
		// A UUID, which Apple takes as the purchase's account token; nothing of the account is in it.
		if id, err := uuid.Parse(mine); err != nil || id.Version() != 4 || mine != strings.ToLower(mine) || strings.Contains(mine, "one@") || mine == shopID(t, st, other.ID) {
			t.Fatalf("shop id %q", mine)
		}

		// Kept for good: what changes in the account does not change it.
		if _, err := st.SetPassword(ctx, u.ID, "hash", "new", accounts.Identity{}); err != nil {
			t.Fatal(err)
		}
		if _, err := st.SetEmail(ctx, u.ID, "new", "three@example.com"); err != nil {
			t.Fatal(err)
		}
		if err := st.EndSessions(ctx, u.ID); err != nil {
			t.Fatal(err)
		}
		if got := shopID(t, st, u.ID); got != mine {
			t.Fatalf("shop id changed from %q to %q", mine, got)
		}

		if err := st.Delete(ctx, u.ID); err != nil {
			t.Fatal(err)
		}
		_, err := st.ShopID(ctx, u.ID)
		is(t, "shop id of a deleted account", err, accounts.ErrNone)
		held("deleted", "")
	})
}

func TestForgettingACustomer(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		c := &company{answer: errors.New("the company is down")}
		st.OnForgetCustomer(c.forget)
		u := create(t, st, "one@example.com")
		mine := shopID(t, st, u.ID)

		// A failed call neither blocks nor undoes the deletion.
		if err := st.Delete(ctx, u.ID); err != nil {
			t.Fatal(err)
		}
		_, err := st.ByID(ctx, u.ID)
		is(t, "the deleted account", err, accounts.ErrNone)
		create(t, st, "one@example.com")
		if err := st.FinishDeletes(ctx); err == nil {
			t.Fatal("a call that fails is not said")
		}

		// It is tried again until it works.
		c.answer = nil
		for range 2 {
			if err := st.FinishDeletes(ctx); err != nil {
				t.Fatal(err)
			}
		}
		if !slices.Equal(c.forgotten, []string{mine}) || len(c.asked) != 3 {
			t.Fatalf("asked %q, forgot %q", c.asked, c.forgotten)
		}
	})
}

// A deletion is only queued there, and a phone that still knows the shop_id can make the customer again.
func TestAGoneCustomerIsDeletedForThirtyDays(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		pass, c := later(t), &company{}
		st.OnForgetCustomer(c.forget)
		u := create(t, st, "one@example.com")
		shopID(t, st, u.ID)
		if err := errors.Join(st.Delete(ctx, u.ID), st.FinishDeletes(ctx)); err != nil {
			t.Fatal(err)
		}
		asked := func(want int, when string) {
			t.Helper()
			if err := st.FinishDeletes(ctx); err != nil {
				t.Fatal(err)
			}
			if len(c.asked) != want {
				t.Fatalf("%s: asked %d times, want %d", when, len(c.asked), want)
			}
		}
		asked(1, "the same day")
		pass(25 * time.Hour)
		asked(2, "a day later")
		asked(2, "and not again that day")
		pass(31 * 24 * time.Hour)
		asked(3, "after the month, once more")
		pass(25 * time.Hour)
		asked(3, "and then the note is gone")
	})
}

func TestARoundStopsAfterFailuresAndSaysHowMany(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		var ids []string
		for _, at := range []string{"a", "b", "c", "d", "e"} {
			u := create(t, st, at+"@example.com")
			ids = append(ids, shopID(t, st, u.ID))
			if err := st.Delete(ctx, u.ID); err != nil {
				t.Fatal(err)
			}
		}
		c := &company{answer: errors.New("the key is not right")}
		st.OnForgetCustomer(c.forget)
		err := st.FinishDeletes(ctx)
		if err == nil || len(c.asked) != 3 {
			t.Fatalf("asked %d, %v", len(c.asked), err)
		}
		said := err.Error()
		if strings.Count(said, "the key is not right") != 1 || !strings.Contains(said, "3") {
			t.Fatalf("said %q", said)
		}
		for _, id := range ids {
			if strings.Contains(said, id) {
				t.Fatalf("the error names a customer: %q", said)
			}
		}
	})
}

func TestCustomersWaitForAKey(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		// Deleted while nothing can be asked: by a command, or before the server has a key.
		with, without := create(t, st, "one@example.com"), create(t, st, "two@example.com")
		mine := shopID(t, st, with.ID)
		if err := errors.Join(st.Delete(ctx, with.ID), st.FinishDeletes(ctx)); err != nil {
			t.Fatal(err)
		}
		st.OnForgetCustomer(func(context.Context, string) error { return accounts.ErrLater })
		if err := errors.Join(st.Delete(ctx, without.ID), st.FinishDeletes(ctx)); err != nil {
			t.Fatal(err)
		}

		c := &company{}
		st.OnForgetCustomer(c.forget)
		if err := st.FinishDeletes(ctx); err != nil {
			t.Fatal(err)
		}
		// An account that never had a shop_id is nobody's customer.
		if !slices.Equal(c.forgotten, []string{mine}) {
			t.Fatalf("forgot %q, want %q", c.forgotten, mine)
		}
	})
}

func TestTheMonthCountsFromTheFirstAskThatWorked(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		pass, c := later(t), &company{answer: errors.New("down")}
		st.OnForgetCustomer(c.forget)
		u := create(t, st, "one@example.com")
		shopID(t, st, u.ID)
		if err := st.Delete(ctx, u.ID); err != nil {
			t.Fatal(err)
		}
		round := func() int {
			t.Helper()
			before := len(c.asked)
			_ = st.FinishDeletes(ctx)
			return len(c.asked) - before
		}
		// Forty days without an answer: the note is kept, and the month has not begun.
		for range 4 {
			pass(10 * 24 * time.Hour)
			round()
		}
		c.answer = nil
		for _, step := range []time.Duration{time.Hour, 25 * time.Hour, 20 * 24 * time.Hour} {
			pass(step)
			if round() != 1 {
				t.Fatalf("not asked %s on", step)
			}
		}
		pass(11 * 24 * time.Hour)
		if round() != 1 {
			t.Fatal("not asked a last time")
		}
		pass(25 * time.Hour)
		if round() != 0 {
			t.Fatal("still noted a month after the first ask that worked")
		}
	})
}

func TestBrokenNotesDoNotHoldUpTheRest(t *testing.T) {
	eachStore(t, func(t *testing.T, st accounts.Store) {
		pass := later(t)
		broken, forgotten := map[string]bool{}, map[string]bool{}
		for i, at := range []string{"a", "b", "c", "d", "e", "f", "g"} {
			u := create(t, st, at+"@example.com")
			id := shopID(t, st, u.ID)
			// Which three come first is the store's own order, so most are broken.
			broken[id] = i < 6
			if err := st.Delete(ctx, u.ID); err != nil {
				t.Fatal(err)
			}
		}
		st.OnForgetCustomer(func(_ context.Context, id string) error {
			if broken[id] {
				return errors.New("this one never works")
			}
			forgotten[id] = true
			return nil
		})
		// Three broken ones stop a round; the next starts with those not tried for longest.
		for range 3 {
			_ = st.FinishDeletes(ctx)
			pass(time.Hour)
		}
		if len(forgotten) != 1 {
			t.Fatalf("the one that works was not reached: %d", len(forgotten))
		}
	})
}
