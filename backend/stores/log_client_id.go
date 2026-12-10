package stores

import (
	"database/sql"
	"errors"
	"fmt"
)

// ErrEntryDeleted: the client_id names a food or weight entry this user saved and then deleted
// or replaced. The save it repeats already happened; answering with a new row would undo that.
var ErrEntryDeleted = errors.New("entry was deleted")

// nullableClientID stores NULL, never ”, for a save that sent no client_id, so the partial
// unique index only ever sees real ids.
func nullableClientID(id string) any {
	if id == "" {
		return nil
	}
	return id
}

// tombstoneLogIDs remembers the client_id of every row `where` selects, in the caller's
// transaction, before that transaction deletes or replaces the rows.
func tombstoneLogIDs(tx *sql.Tx, table, where string, args ...any) error {
	if _, err := tx.Exec(`INSERT OR IGNORE INTO deleted_log_client_ids (user_id, client_id)
		SELECT user_id, client_id FROM `+table+` WHERE client_id IS NOT NULL AND `+where, args...); err != nil {
		return fmt.Errorf("remember deleted client_id: %w", err)
	}
	return nil
}

// logIDDeleted reports whether the user's client_id was deleted or replaced.
func logIDDeleted(tx *sql.Tx, uid int64, clientID string) (bool, error) {
	var n int
	err := tx.QueryRow(`SELECT COUNT(*) FROM deleted_log_client_ids WHERE user_id = ? AND client_id = ?`, uid, clientID).Scan(&n)
	return n > 0, err
}
