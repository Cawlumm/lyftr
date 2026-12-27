package stores

import (
	"context"
	"database/sql"
	"errors"

	"github.com/Cawlumm/lyftr-backend/phonesync"
	sqlite "modernc.org/sqlite"
	sqlitelib "modernc.org/sqlite/lib"
)

// SyncStore is the SQLite side of phonesync.Store.
type SyncStore struct{ db *sql.DB }

var _ phonesync.Store = (*SyncStore)(nil)

func NewSyncStore(db *sql.DB) *SyncStore { return &SyncStore{db: db} }

// newEpoch is SQL, so that every epoch is made in one way.
const newEpoch = `lower(hex(randomblob(8)))`

type syncRow struct {
	phonesync.Log
	bytes, text, docs int64
	push              string
}

func readSyncRow(q interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}, ctx context.Context, uid int64) (syncRow, error) {
	var r syncRow
	err := q.QueryRowContext(ctx, `SELECT epoch, seq, tidied, bytes, text, docs, last_push FROM sync_logs WHERE user_id = ?`, uid).
		Scan(&r.Epoch, &r.Seq, &r.Tidied, &r.bytes, &r.text, &r.docs, &r.push)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return r, err
}

// start makes the account's log. The foreign key refuses one for an account that is gone.
func start(ctx context.Context, tx *sql.Tx, uid int64) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO sync_logs (user_id, epoch) VALUES (?, `+newEpoch+`)`, uid)
	var se *sqlite.Error
	if errors.As(err, &se) && se.Code() == sqlitelib.SQLITE_CONSTRAINT_FOREIGNKEY {
		return phonesync.ErrNobody
	}
	return err
}

func (s *SyncStore) Log(ctx context.Context, uid int64) (phonesync.Log, error) {
	r, err := readSyncRow(s.db, ctx, uid)
	return r.Log, err
}

func (s *SyncStore) Append(ctx context.Context, uid int64, push string, p phonesync.Parcel) (log phonesync.Log, added bool, err error) {
	err = inTxDo(s.db, func(tx *sql.Tx) error {
		r, err := readSyncRow(tx, ctx, uid)
		if err == nil && r.Epoch == "" {
			if err = start(ctx, tx, uid); err == nil {
				r, err = readSyncRow(tx, ctx, uid)
			}
		}
		if err != nil {
			return err
		}
		log = r.Log
		if r.push == push {
			return nil
		}
		bytes, text, docs := r.bytes+int64(len(p.Body)), r.text+int64(p.Size), r.docs+int64(p.Docs)
		if bytes > phonesync.MaxStored || text > phonesync.MaxText || docs > phonesync.MaxDocs {
			return phonesync.ErrFull
		}
		log.Seq++
		added = true
		if _, err := tx.ExecContext(ctx, `INSERT INTO sync_parcels (user_id, seq, docs, size, body) VALUES (?, ?, ?, ?, ?)`, uid, log.Seq, p.Docs, p.Size, p.Body); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `UPDATE sync_logs SET seq = ?, bytes = ?, text = ?, docs = ?, last_push = ? WHERE user_id = ?`, log.Seq, bytes, text, docs, push, uid)
		return err
	})
	if err != nil {
		return phonesync.Log{}, false, err
	}
	return log, added, nil
}

func (s *SyncStore) Since(ctx context.Context, uid int64, after, upTo int64, limit, text int) ([]phonesync.Parcel, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT seq, docs, size, body FROM sync_parcels WHERE user_id = ? AND seq > ? AND seq <= ? ORDER BY seq LIMIT ?`, uid, after, upTo, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []phonesync.Parcel
	for text > 0 && rows.Next() {
		var p phonesync.Parcel
		if err := rows.Scan(&p.Seq, &p.Docs, &p.Size, &p.Body); err != nil {
			return nil, err
		}
		out = append(out, p)
		text -= p.Size
	}
	return out, rows.Err()
}

func (s *SyncStore) Replace(ctx context.Context, uid int64, was phonesync.Log, upTo int64, parcels []phonesync.Parcel) error {
	return inTxDo(s.db, func(tx *sql.Tx) error {
		// The log may have been tidied, or the account deleted, since the parcels were read.
		if r, err := readSyncRow(tx, ctx, uid); err != nil || r.Epoch == "" || r.Tidied != was.Tidied {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM sync_parcels WHERE user_id = ? AND seq <= ?`, uid, upTo); err != nil {
			return err
		}
		for _, p := range parcels {
			if _, err := tx.ExecContext(ctx, `INSERT INTO sync_parcels (user_id, seq, docs, size, body)
				VALUES (?, ?, ?, ?, ?)`, uid, p.Seq, p.Docs, p.Size, p.Body); err != nil {
				return err
			}
		}
		_, err := tx.ExecContext(ctx, `UPDATE sync_logs SET tidied = ?2,
			bytes = (SELECT COALESCE(SUM(LENGTH(body)), 0) FROM sync_parcels WHERE user_id = ?1),
			text  = (SELECT COALESCE(SUM(size), 0) FROM sync_parcels WHERE user_id = ?1),
			docs  = (SELECT COALESCE(SUM(docs), 0) FROM sync_parcels WHERE user_id = ?1)
			WHERE user_id = ?1`, uid, upTo)
		return err
	})
}

func (s *SyncStore) Renew(ctx context.Context, uid int64, was string) (log phonesync.Log, err error) {
	err = inTxDo(s.db, func(tx *sql.Tx) error {
		r, err := readSyncRow(tx, ctx, uid)
		if err != nil {
			return err
		}
		if r.Epoch == "" {
			err = start(ctx, tx, uid)
		} else {
			_, err = tx.ExecContext(ctx, `UPDATE sync_logs SET epoch = `+newEpoch+` WHERE user_id = ? AND epoch = ?`, uid, was)
		}
		if err != nil {
			return err
		}
		r, err = readSyncRow(tx, ctx, uid)
		log = r.Log
		return err
	})
	return log, err
}

// RenewAll gives every log a new epoch, for the operator who has put the database back from a backup.
func (s *SyncStore) RenewAll() (int64, error) {
	res, err := s.db.Exec(`UPDATE sync_logs SET epoch = ` + newEpoch)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
