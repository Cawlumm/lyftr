package stores

import (
	"context"
	"database/sql"
	"errors"

	"github.com/Cawlumm/lyftr-backend/phonephotos"
	sqlite "modernc.org/sqlite"
	sqlitelib "modernc.org/sqlite/lib"
)

// PhonePhotoStore is the SQLite side of phonephotos.Store. The photos are in the database, so they go
// with the account's row and into its backups.
type PhonePhotoStore struct{ db *sql.DB }

var _ phonephotos.Store = (*PhonePhotoStore)(nil)

func NewPhonePhotoStore(db *sql.DB) *PhonePhotoStore { return &PhonePhotoStore{db: db} }

func (s *PhonePhotoStore) Put(ctx context.Context, uid int64, p phonephotos.Photo) (added bool, err error) {
	if !phonephotos.ValidID(p.ID) {
		return false, phonephotos.ErrID
	}
	err = inTxDo(s.db, func(tx *sql.Tx) error {
		var there bool
		var held int
		if err := tx.QueryRowContext(ctx, `SELECT
			EXISTS (SELECT 1 FROM phone_photos WHERE user_id = ?1 AND photo_id = ?2),
			(SELECT COUNT(*) FROM phone_photos WHERE user_id = ?1)`, uid, p.ID).Scan(&there, &held); err != nil || there {
			return err
		}
		if held >= phonephotos.MaxPhotos {
			return phonephotos.ErrFull
		}
		added = true
		_, err := tx.ExecContext(ctx, `INSERT INTO phone_photos (user_id, photo_id, thumb, body) VALUES (?, ?, ?, ?)`, uid, p.ID, p.Thumb, p.Full)
		// The foreign key refuses one for an account that is gone.
		var se *sqlite.Error
		if errors.As(err, &se) && se.Code() == sqlitelib.SQLITE_CONSTRAINT_FOREIGNKEY {
			return phonephotos.ErrNobody
		}
		return err
	})
	if err != nil {
		return false, err
	}
	return added, nil
}

func (s *PhonePhotoStore) Has(ctx context.Context, uid int64, id string) (there bool, err error) {
	err = s.db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM phone_photos WHERE user_id = ? AND photo_id = ?)`, uid, id).Scan(&there)
	return there, err
}

func (s *PhonePhotoStore) IDs(ctx context.Context, uid int64) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT photo_id FROM phone_photos WHERE user_id = ? ORDER BY photo_id`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (s *PhonePhotoStore) Get(ctx context.Context, uid int64, id string, thumb bool) (data []byte, err error) {
	column := "body"
	if thumb {
		column = "thumb"
	}
	err = s.db.QueryRowContext(ctx, `SELECT `+column+` FROM phone_photos WHERE user_id = ? AND photo_id = ?`, uid, id).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		err = phonephotos.ErrNone
	}
	return data, err
}

func (s *PhonePhotoStore) Delete(ctx context.Context, uid int64, id string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM phone_photos WHERE user_id = ? AND photo_id = ?`, uid, id)
	return err
}
