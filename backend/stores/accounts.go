package stores

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/google/uuid"
	sqlite "modernc.org/sqlite"
	sqlitelib "modernc.org/sqlite/lib"
)

// AccountStore is the SQLite side of accounts.Store. An account's rows are UserStore's, RefreshStore's
// and ResetStore's; the limits are its own.
type AccountStore struct {
	db    *sql.DB
	users *UserStore
	fresh *RefreshStore
	reset *ResetStore

	outside accounts.Outside
	forget  accounts.Forget
}

var _ accounts.Store = (*AccountStore)(nil)

// none is a missing row in the contract's word.
func none(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return accounts.ErrNone
	}
	return err
}

// taken is the unique index's refusal in the contract's word.
func taken(err error) error {
	var se *sqlite.Error
	if errors.As(err, &se) && se.Code() == sqlitelib.SQLITE_CONSTRAINT_UNIQUE {
		return accounts.ErrEmailTaken
	}
	return err
}

func (s *AccountStore) Create(_ context.Context, email, hash string, consentAt *time.Time, with ...accounts.Identity) (models.User, error) {
	return s.created(email, s.users.Create, hash, consentAt, with)
}

// CreateFirst is Create for a server that takes one account only (UserStore.CreateFirst). It is not in
// the contract: only a server of one's own has that mode.
func (s *AccountStore) CreateFirst(_ context.Context, email, hash string, consentAt *time.Time, with ...accounts.Identity) (models.User, error) {
	return s.created(email, s.users.CreateFirst, hash, consentAt, with)
}

func (s *AccountStore) created(email string, create func(string, string, *time.Time, ...accounts.Identity) (int64, error), hash string, consentAt *time.Time, with []accounts.Identity) (models.User, error) {
	if hash == "" {
		return models.User{}, accounts.ErrEmptyHash
	}
	id, err := create(email, hash, consentAt, with...)
	if err != nil {
		return models.User{}, taken(err)
	}
	u, err := s.users.GetByID(id)
	if err != nil {
		// The account exists; only the moment it was made is missing.
		u = models.User{ID: id, Email: email, Password: hash, TokenVersion: 1}
	}
	return u, nil
}

func (s *AccountStore) ByEmail(_ context.Context, email string) (models.User, error) {
	u, err := s.users.GetByEmail(email)
	return u, none(err)
}

func (s *AccountStore) ByID(_ context.Context, id int64) (models.User, error) {
	u, err := s.users.GetByID(id)
	return u, none(err)
}

func (s *AccountStore) Version(_ context.Context, id int64) (int, error) {
	v, err := s.users.TokenVersion(id)
	return v, none(err)
}

func (s *AccountStore) SetPassword(_ context.Context, id int64, was, hash string, keep accounts.Identity) (int, error) {
	return s.users.ChangePassword(id, was, hash, keep)
}

func (s *AccountStore) SetEmail(_ context.Context, id int64, was, email string) (models.User, error) {
	u, err := s.users.ChangeEmail(id, was, email)
	return u, taken(err)
}

func (s *AccountStore) EndSessions(_ context.Context, id int64) error {
	return s.users.BumpTokenVersion(id)
}

func (s *AccountStore) Delete(ctx context.Context, id int64) error {
	shopID, err := s.HeldShopID(ctx, id)
	if err != nil {
		return err
	}
	// The trigger of shopMigration notes the shop_id in the same step, however a user row goes.
	if err := s.users.Delete(id); err != nil {
		return err
	}
	if shopID != "" {
		if err := s.forgetNotes(context.WithoutCancel(ctx), []accounts.Gone{{ShopID: shopID}}); err != nil {
			log.Printf("deleted account %d, its customer to be forgotten later: %v", id, err)
		}
	}
	// The account is gone, so this is no longer the person's to hear of or to wait for.
	if err := s.removeGone(context.WithoutCancel(ctx), `WHERE user_id = ?`, id); err != nil {
		log.Printf("deleted account %d, finishing later: %v", id, err)
	}
	return nil
}

func (s *AccountStore) OnDelete(outside accounts.Outside) {
	s.outside = outside
	s.users.HoldGoneIdentities()
}

func (s *AccountStore) ShopID(ctx context.Context, id int64) (string, error) {
	var shopID string
	// One statement, so that two first needs get one answer.
	err := s.db.QueryRowContext(ctx, `UPDATE users SET shop_id = COALESCE(shop_id, ?) WHERE id = ? RETURNING shop_id`, uuid.NewString(), id).Scan(&shopID)
	return shopID, none(err)
}

func (s *AccountStore) HeldShopID(ctx context.Context, id int64) (shopID string, err error) {
	err = s.db.QueryRowContext(ctx, `SELECT COALESCE(shop_id, '') FROM users WHERE id = ?`, id).Scan(&shopID)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return shopID, err
}

func (s *AccountStore) OnForgetCustomer(forget accounts.Forget) { s.forget = forget }

// The notes' dates are Unix seconds, and null or 0 is never.
func unixOrNull(t time.Time) any {
	if t.IsZero() {
		return nil
	}
	return t.Unix()
}

func atUnix(seconds int64) time.Time {
	if seconds == 0 {
		return time.Time{}
	}
	return time.Unix(seconds, 0)
}

// forget asks the payment company about these notes (accounts.ForgetAll).
func (s *AccountStore) forgetNotes(ctx context.Context, notes []accounts.Gone) error {
	return accounts.ForgetAll(ctx, s.forget, notes, func(n accounts.Gone) error {
		_, err := s.db.ExecContext(ctx, `UPDATE gone_customers SET noted_at = ?, asked_at = ?, tried_at = ? WHERE shop_id = ?`, unixOrNull(n.First), unixOrNull(n.Asked), unixOrNull(n.Tried), n.ShopID)
		return err
	}, func(shopID string) error {
		_, err := s.db.ExecContext(ctx, `DELETE FROM gone_customers WHERE shop_id = ?`, shopID)
		return err
	})
}

func (s *AccountStore) FinishDeletes(ctx context.Context) error {
	return errors.Join(s.removeGone(ctx, ""), s.forgetCustomers(ctx))
}

func (s *AccountStore) forgetCustomers(ctx context.Context) error {
	if s.forget == nil {
		return nil
	}
	rows, err := s.db.QueryContext(ctx, `SELECT shop_id, COALESCE(noted_at, 0), COALESCE(asked_at, 0), COALESCE(tried_at, 0) FROM gone_customers`)
	if err != nil {
		return err
	}
	var all []accounts.Gone
	for rows.Next() {
		var n accounts.Gone
		var first, asked, tried int64
		if err := rows.Scan(&n.ShopID, &first, &asked, &tried); err != nil {
			rows.Close()
			return err
		}
		n.First, n.Asked, n.Tried = atUnix(first), atUnix(asked), atUnix(tried)
		all = append(all, n)
	}
	// Closed before the calls: the server has one connection.
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return err
	}
	return s.forgetNotes(ctx, all)
}

// removeGone hands the identities that were kept to Outside, and forgets those it has removed.
func (s *AccountStore) removeGone(ctx context.Context, where string, args ...any) error {
	if s.outside == nil {
		return nil
	}
	rows, err := s.db.QueryContext(ctx, `SELECT provider, subject FROM gone_identities `+where, args...)
	if err != nil {
		return err
	}
	var all []accounts.Identity
	for rows.Next() {
		var i accounts.Identity
		if err := rows.Scan(&i.Provider, &i.Subject); err != nil {
			rows.Close()
			return err
		}
		all = append(all, i)
	}
	// Closed before Outside is called: the server has one connection, and Outside reads.
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return err
	}
	var failed error
	for _, i := range all {
		err := s.outside(ctx, i)
		if err == nil {
			_, err = s.db.ExecContext(ctx, `DELETE FROM gone_identities WHERE provider = ? AND subject = ?`, i.Provider, i.Subject)
		}
		failed = errors.Join(failed, err)
	}
	return failed
}

func (s *AccountStore) KeepSession(_ context.Context, jti, after string, id int64, now, expires time.Time) error {
	return s.fresh.Issue(jti, after, id, now, expires)
}

func (s *AccountStore) Rotate(_ context.Context, jti string, id int64, now time.Time) (accounts.Rotation, error) {
	return s.fresh.Rotate(jti, id, now)
}

func (s *AccountStore) Revoke(_ context.Context, jti string, id int64, now time.Time) error {
	return s.fresh.Revoke(jti, id, now)
}

func (s *AccountStore) KeepCode(_ context.Context, id int64, hash string, now time.Time) error {
	return s.reset.Issue(id, hash, now)
}

func (s *AccountStore) HasCode(_ context.Context, id int64, hash string, now time.Time) (bool, error) {
	return s.reset.Works(id, hash, now)
}

func (s *AccountStore) UseCode(_ context.Context, u models.User, code, hash string, now time.Time) error {
	return s.reset.Complete(u, code, hash, now)
}

func (s *AccountStore) Spent(_ context.Context, now time.Time, use accounts.Use) (bool, error) {
	var ms int64
	err := s.db.QueryRow(`SELECT whole_at FROM limits WHERE name = ?`, use.Row()).Scan(&ms)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}
	_, wait := use.Take(time.UnixMilli(ms), now)
	return wait > 0, nil
}

func (s *AccountStore) Take(_ context.Context, now time.Time, uses ...accounts.Use) (time.Duration, error) {
	return inTx(s.db, func(tx *sql.Tx) (time.Duration, error) {
		next := make([]time.Time, len(uses))
		for i, u := range uses {
			var ms int64
			err := tx.QueryRow(`SELECT whole_at FROM limits WHERE name = ?`, u.Row()).Scan(&ms)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return 0, err
			}
			var wait time.Duration
			if next[i], wait = u.Take(time.UnixMilli(ms), now); wait > 0 {
				return wait, nil
			}
		}
		if _, err := tx.Exec(`DELETE FROM limits WHERE whole_at < ?`, now.UnixMilli()); err != nil {
			return 0, err
		}
		for i, u := range uses {
			if _, err := tx.Exec(`INSERT INTO limits (name, whole_at) VALUES (?1, ?2)
				ON CONFLICT (name) DO UPDATE SET whole_at = ?2`, u.Row(), next[i].UnixMilli()); err != nil {
				return 0, err
			}
		}
		return 0, nil
	})
}

func (s *AccountStore) GiveBack(_ context.Context, uses ...accounts.Use) error {
	return inTxDo(s.db, func(tx *sql.Tx) error {
		for _, u := range uses {
			if _, err := tx.Exec(`UPDATE limits SET whole_at = whole_at - ? WHERE name = ?`, u.Every.Milliseconds(), u.Row()); err != nil {
				return err
			}
		}
		return nil
	})
}
