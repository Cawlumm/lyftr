package stores

import (
	"database/sql"
	"errors"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
)

// RefreshStore records every refresh token the server has issued, by its jti, so a token
// can be revoked (logout) and a replayed one can be told from a fresh one. Without it a
// refresh token is a bearer secret good for 30 days that nothing can take back, and a thief
// who copies it keeps a session alive alongside its owner for ever, since each refresh
// just hands over the next one.
//
// Times are unix seconds in INTEGER columns: the driver stores time.Time in a form SQLite's
// date functions cannot read (see CLAUDE.md), and nothing here needs more than comparison.
type RefreshStore struct{ db *sql.DB }

func NewRefreshStore(db *sql.DB) *RefreshStore { return &RefreshStore{db: db} }

// Issue records a freshly minted refresh token and drops rows whose tokens have expired
// anyway, which keeps the table to about a month of one person's refreshes.
func (s *RefreshStore) Issue(jti string, uid int64, now, expires time.Time) error {
	return inTxDo(s.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM refresh_tokens WHERE expires_at < ?`, now.Unix()); err != nil {
			return err
		}
		_, err := tx.Exec(
			`INSERT INTO refresh_tokens (jti, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`,
			jti, uid, expires.Unix(), now.Unix())
		return err
	})
}

// Rotate spends a token once. The decision and the write are one transaction on the
// single connection, so two simultaneous refreshes with the same token cannot both see it
// unspent: one gets RotateOK and the other RotateReplay.
func (s *RefreshStore) Rotate(jti string, uid int64, now time.Time) (accounts.Rotation, error) {
	return inTx(s.db, func(tx *sql.Tx) (accounts.Rotation, error) {
		var used, revoked sql.NullInt64
		err := tx.QueryRow(`SELECT used_at, revoked_at FROM refresh_tokens WHERE jti = ? AND user_id = ?`, jti, uid).
			Scan(&used, &revoked)
		if errors.Is(err, sql.ErrNoRows) {
			return accounts.RotateUnknown, nil
		}
		if err != nil {
			return 0, err
		}
		var session accounts.Session
		if used.Valid {
			session.Used = time.Unix(used.Int64, 0)
		}
		if revoked.Valid {
			session.Revoked = time.Unix(revoked.Int64, 0)
		}
		res := session.Rotate(now)
		if res == accounts.RotateOK {
			_, err = tx.Exec(`UPDATE refresh_tokens SET used_at = ? WHERE jti = ?`, session.Used.Unix(), jti)
		}
		return res, err
	})
}

// Revoke marks one token unusable. Unknown or already revoked tokens are not an error:
// logout is idempotent.
func (s *RefreshStore) Revoke(jti string, uid int64, now time.Time) error {
	_, err := s.db.Exec(
		`UPDATE refresh_tokens SET revoked_at = ? WHERE jti = ? AND user_id = ? AND revoked_at IS NULL`,
		now.Unix(), jti, uid)
	return err
}
