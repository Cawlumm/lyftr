package accounts

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"
)

// A customer's deletion is only queued at the payment company, and a phone that still knows the shop_id
// can make the customer again. So the note of a deleted account is kept, the deletion is asked for again
// once a day for ForgetFor from the first ask that worked, and then the note goes.
const (
	ForgetFor   = 30 * 24 * time.Hour
	ForgetAgain = 24 * time.Hour
	// A round that fails this often in a row stops: the rest would fail the same way.
	forgetFailures = 3
)

// Now is the clock the notes are read by, which a test moves.
var Now = time.Now

// Gone is the note of a deleted account's customer: the first and the last ask that worked, and the last
// try whatever it came to. Zero is never.
type Gone struct {
	ShopID              string
	First, Asked, Tried time.Time
}

// ForgetAll asks forget for every note that is due, the longest not tried first, so that ones that always
// fail cannot hold up the rest. keep writes a note back, drop removes it.
func ForgetAll(ctx context.Context, forget Forget, notes []Gone, keep func(Gone) error, drop func(shopID string) error) error {
	if forget == nil {
		return nil
	}
	var failed, inARow int
	var last, store error
	slices.SortStableFunc(notes, func(a, b Gone) int { return a.Tried.Compare(b.Tried) })
	for _, n := range notes {
		now := Now()
		if !n.Asked.IsZero() && now.Sub(n.Asked) < ForgetAgain {
			continue
		}
		wait, cancel := context.WithTimeout(ctx, ForgetWait)
		err := forget(wait, n.ShopID)
		cancel()
		switch {
		case errors.Is(err, ErrLater):
		case err != nil:
			failed, inARow, last = failed+1, inARow+1, err
			n.Tried = now
			store = errors.Join(store, keep(n))
		default:
			inARow = 0
			if n.First.IsZero() {
				n.First = now
			}
			if n.Asked, n.Tried = now, now; now.Sub(n.First) >= ForgetFor {
				store = errors.Join(store, drop(n.ShopID))
			} else {
				store = errors.Join(store, keep(n))
			}
		}
		if inARow == forgetFailures {
			break
		}
	}
	// A count and one reason: no list of customers goes to a log.
	if failed > 0 {
		return errors.Join(fmt.Errorf("%d customer deletions failed, the last: %w", failed, last), store)
	}
	return store
}
