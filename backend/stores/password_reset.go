package stores

import (
	"database/sql"
	"errors"
	"time"
)

// ResetStore holds the codes that let somebody who lost their password set a new one. It sees only
// hashes of them.
type ResetStore struct{ db *sql.DB }

func NewResetStore(db *sql.DB) *ResetStore { return &ResetStore{db: db} }

const (
	// ResetCodeLife is how long a code works, and resetTries how many tries it takes.
	ResetCodeLife = 15 * time.Minute
	resetTries    = 5
	// Wrong tries are also counted over all of an account's codes: resetFails within resetWindow, and
	// no code works for resetLock.
	resetFails  = 10
	resetWindow = time.Hour
	resetLock   = time.Hour
)

// ErrNoReset means there is no code to try: none was asked for, it ran out, or it was tried too often.
var ErrNoReset = errors.New("no password reset to complete")

// Issue makes hash the account's only code. It reports locked, and changes nothing, while the
// account takes no codes.
func (s *ResetStore) Issue(uid int64, hash string, now time.Time) (locked bool, err error) {
	return inTx(s.db, func(tx *sql.Tx) (bool, error) {
		var until int64
		err := tx.QueryRow(`SELECT locked_until FROM password_resets WHERE user_id = ?`, uid).Scan(&until)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return false, err
		}
		if until > now.Unix() {
			return true, nil
		}
		_, err = tx.Exec(`INSERT INTO password_resets (user_id, code_hash, expires_at) VALUES (?1, ?2, ?3)
			ON CONFLICT (user_id) DO UPDATE SET code_hash = ?2, expires_at = ?3, tries = 0`, uid, hash, now.Add(ResetCodeLife).Unix())
		return false, err
	})
}

// Try spends one try and answers with the hash to compare with. The try is counted before anybody
// knows whether it is right, so that many at once cannot share one.
func (s *ResetStore) Try(uid int64, now time.Time) (hash string, err error) {
	return inTx(s.db, func(tx *sql.Tx) (string, error) {
		var hash string
		var expires, from, until int64
		var tries, fails int
		err := tx.QueryRow(`SELECT code_hash, expires_at, tries, fails, fails_from, locked_until FROM password_resets WHERE user_id = ?`, uid).
			Scan(&hash, &expires, &tries, &fails, &from, &until)
		if errors.Is(err, sql.ErrNoRows) {
			return "", ErrNoReset
		}
		if err != nil {
			return "", err
		}
		if hash == "" || expires <= now.Unix() || tries >= resetTries || until > now.Unix() {
			return "", ErrNoReset
		}
		if now.Sub(time.Unix(from, 0)) >= resetWindow {
			fails, from = 0, now.Unix()
		}
		if fails++; fails >= resetFails {
			fails, until = 0, now.Add(resetLock).Unix()
		}
		_, err = tx.Exec(`UPDATE password_resets SET tries = tries + 1, fails = ?, fails_from = ?, locked_until = ? WHERE user_id = ?`, fails, from, until, uid)
		return hash, err
	})
}

// Complete sets the new password for a code that was right, and ends every session as ChangePassword
// does. The code goes with it, so it works once. ErrNoReset if the code was used or replaced, or the
// password changed, since Try.
func (s *ResetStore) Complete(uid int64, codeHash, oldHash, newHash string) error {
	if newHash == "" {
		return ErrEmptyHash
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
				return errors.Join(err, ErrNoReset)
			}
		}
		return nil
	})
}
