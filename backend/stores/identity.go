package stores

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/models"
)

func (s *AccountStore) ByIdentity(ctx context.Context, provider, subject string) (models.User, error) {
	var id int64
	err := s.db.QueryRow(`SELECT user_id FROM social_identities WHERE provider = ? AND subject = ?`, provider, subject).Scan(&id)
	if err != nil {
		return models.User{}, none(err)
	}
	return s.ByID(ctx, id)
}

func (s *AccountStore) Identities(_ context.Context, id int64) ([]accounts.Identity, error) {
	rows, err := s.db.Query(`SELECT provider, subject, email, added_at FROM social_identities WHERE user_id = ? ORDER BY provider`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var all []accounts.Identity
	for rows.Next() {
		var i accounts.Identity
		var added int64
		if err := rows.Scan(&i.Provider, &i.Subject, &i.Email, &added); err != nil {
			return nil, err
		}
		i.Added = time.Unix(added, 0).UTC()
		all = append(all, i)
	}
	return all, rows.Err()
}

func (s *AccountStore) Join(_ context.Context, id int64, was string, with accounts.Identity) error {
	return inTxDo(s.db, func(tx *sql.Tx) error {
		var same bool
		err := tx.QueryRow(`SELECT password_hash = ? FROM users WHERE id = ?`, was, id).Scan(&same)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if !same {
			return accounts.ErrPasswordChanged
		}
		return joinTx(tx, id, with)
	})
}

func joinTx(tx *sql.Tx, id int64, with accounts.Identity) error {
	var holder int64
	err := tx.QueryRow(`SELECT user_id FROM social_identities WHERE provider = ? AND subject = ?`, with.Provider, with.Subject).Scan(&holder)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err == nil && holder != id {
		return accounts.ErrIdentityTaken
	}
	_, err = tx.Exec(`INSERT INTO social_identities (user_id, provider, subject, email, added_at) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (user_id, provider) DO UPDATE SET subject = excluded.subject, email = excluded.email, added_at = excluded.added_at`,
		id, with.Provider, with.Subject, with.Email, with.Added.Unix())
	return err
}

// dropUnconfirmedTx takes away what accounts.Identity.Confirms does not hold for, but not keep.
// Both compare the letters
// A to Z in either case.
func dropUnconfirmedTx(tx *sql.Tx, id int64, keep accounts.Identity) error {
	_, err := tx.Exec(`DELETE FROM social_identities WHERE user_id = ?1 AND NOT (provider = ?2 AND subject = ?3)
		AND email != (SELECT email FROM users WHERE id = ?1) COLLATE NOCASE`, id, keep.Provider, keep.Subject)
	return err
}
