package stores

import (
	"database/sql"
	"errors"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
)

// ResetStore holds the codes that let somebody who lost their password set a new one. It sees only
// hashes of them.
type ResetStore struct{ db *sql.DB }

func NewResetStore(db *sql.DB) *ResetStore { return &ResetStore{db: db} }

func readCode(tx *sql.Tx, uid int64) (c accounts.Code, err error) {
	err = tx.QueryRow(`SELECT code_hash, expires_at, tries, fails, fails_from, locked_until FROM password_resets WHERE user_id = ?`, uid).
		Scan(&c.Hash, &c.Expires, &c.Tries, &c.Fails, &c.FailsFrom, &c.LockedUntil)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return c, err
}

func writeCode(tx *sql.Tx, uid int64, c accounts.Code) error {
	_, err := tx.Exec(`INSERT OR REPLACE INTO password_resets (user_id, code_hash, expires_at, tries, fails, fails_from, locked_until)
		VALUES (?, ?, ?, ?, ?, ?, ?)`, uid, c.Hash, c.Expires, c.Tries, c.Fails, c.FailsFrom, c.LockedUntil)
	return err
}

// Issue makes hash the account's only code. It reports locked, and changes nothing, while the
// account takes no codes.
func (s *ResetStore) Issue(uid int64, hash string, now time.Time) (locked bool, err error) {
	return inTx(s.db, func(tx *sql.Tx) (bool, error) {
		c, err := readCode(tx, uid)
		if err != nil || c.Renew(hash, now) {
			return err == nil, err
		}
		return false, writeCode(tx, uid, c)
	})
}

// Try spends one try and answers with the hash to compare with.
func (s *ResetStore) Try(uid int64, now time.Time) (hash string, err error) {
	return inTx(s.db, func(tx *sql.Tx) (string, error) {
		c, err := readCode(tx, uid)
		if err != nil {
			return "", err
		}
		hash, err := c.Try(now)
		if err != nil {
			return "", err
		}
		return hash, writeCode(tx, uid, c)
	})
}

// Complete sets the new password for a code that was right, and ends every session as ChangePassword
// does. The code goes with it, so it works once. ErrNoReset if the code was used or replaced, or the
// password changed, since Try.
func (s *ResetStore) Complete(uid int64, codeHash, oldHash, newHash string) error {
	if newHash == "" {
		return accounts.ErrEmptyHash
	}
	return inTxDo(s.db, func(tx *sql.Tx) error {
		for _, q := range []struct {
			sql  string
			args []any
		}{
			{`DELETE FROM password_resets WHERE user_id = ? AND code_hash = ?`, []any{uid, codeHash}},
			{`UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP
			  WHERE id = ? AND password_hash = ?`, []any{newHash, uid, oldHash}},
		} {
			res, err := tx.Exec(q.sql, q.args...)
			if err != nil {
				return err
			}
			if n, err := res.RowsAffected(); err != nil || n == 0 {
				return errors.Join(err, accounts.ErrNoReset)
			}
		}
		return nil
	})
}
