package stores

import (
	"database/sql"
	"errors"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/models"
)

// ResetStore holds the codes that let somebody who lost their password set a new one. It sees only
// hashes of them.
type ResetStore struct{ db *sql.DB }

func NewResetStore(db *sql.DB) *ResetStore { return &ResetStore{db: db} }

// Issue adds a code beside those the account has. ErrNone if there is no such account.
func (s *ResetStore) Issue(uid int64, hash string, now time.Time) error {
	return inTxDo(s.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM reset_codes WHERE expires_at <= ?`, now.Unix()); err != nil {
			return err
		}
		return stored(tx.Exec(`INSERT INTO reset_codes (user_id, code_hash, expires_at) SELECT id, ?, ? FROM users WHERE id = ?`,
			hash, now.Add(accounts.CodeLife).Unix(), uid))
	})
}

// Works tells whether the account has this code and it has not run out.
func (s *ResetStore) Works(uid int64, hash string, now time.Time) (ok bool, err error) {
	err = s.db.QueryRow(`SELECT EXISTS (SELECT 1 FROM reset_codes WHERE user_id = ? AND code_hash = ? AND expires_at > ?)`,
		uid, hash, now.Unix()).Scan(&ok)
	return ok, err
}

// Complete sets the new password for a code that works, and ends every session as ChangePassword
// does. All codes go with it. ErrNoReset if the code no longer works, or the address or the password
// is no longer the one in u.
func (s *ResetStore) Complete(u models.User, code, newHash string, now time.Time) error {
	if newHash == "" {
		return accounts.ErrEmptyHash
	}
	return inTxDo(s.db, func(tx *sql.Tx) error {
		err := stored(tx.Exec(`UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP
			WHERE id = ? AND password_hash = ? AND email = ?
			  AND EXISTS (SELECT 1 FROM reset_codes WHERE user_id = users.id AND code_hash = ? AND expires_at > ?)`,
			newHash, u.ID, u.Password, u.Email, code, now.Unix()))
		if errors.Is(err, accounts.ErrNone) {
			return accounts.ErrNoReset
		}
		if err != nil {
			return err
		}
		if _, err = tx.Exec(`DELETE FROM reset_codes WHERE user_id = ?`, u.ID); err != nil {
			return err
		}
		return dropUnconfirmedTx(tx, u.ID, accounts.Identity{})
	})
}

// stored is ErrNone for a write that found no account to write for.
func stored(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n > 0 {
		return err
	}
	return accounts.ErrNone
}
