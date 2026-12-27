package seed

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/Cawlumm/lyftr-backend/utils"
)

// ResetDemo deletes EVERY account and builds the demo account again, its data ending at now.
// Only the public demo may call it (the demo-reset subcommand, fly/reset.sh).
//
// One transaction, so it can run beside the server: a request sees the old data or the new,
// and a failure at any step leaves the old in place. The exercise catalog and its ids are not
// touched. The demo account keeps its id and token version, so a visitor's open page keeps
// working; its refresh tokens go, so they are signed out when their access token runs out.
func ResetDemo(db *sql.DB, primer CatalogPrimer, now time.Time) error {
	if primer != nil {
		primeDemoExercises(db, primer)
	}

	// Read before the transaction: one that starts by reading cannot wait for the server's write
	// lock, it fails at once.
	var id sql.NullInt64
	version := 1
	err := db.QueryRow(`SELECT id, token_version FROM users WHERE email = ? COLLATE NOCASE ORDER BY id LIMIT 1`, DemoEmail).Scan(&id, &version)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("reading the demo account: %w", err)
	}
	hash, err := utils.HashPassword(DemoPassword)
	if err != nil {
		return err
	}

	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Everything an account owns cascades from its row. Custom exercises have no foreign key.
	if _, err := tx.Exec(`DELETE FROM users`); err != nil {
		return fmt.Errorf("deleting accounts: %w", err)
	}
	if _, err := tx.Exec(`DELETE FROM exercises WHERE owner_user_id IS NOT NULL`); err != nil {
		return fmt.Errorf("deleting custom exercises: %w", err)
	}
	res, err := tx.Exec(`INSERT INTO users (id, email, password_hash, token_version) VALUES (?, ?, ?, ?)`,
		id, DemoEmail, hash, version)
	if err != nil {
		return fmt.Errorf("creating the demo account: %w", err)
	}
	userID, err := res.LastInsertId()
	if err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO user_settings (user_id, onboarded_at) VALUES (?, ?)`,
		userID, now.UTC().Format(time.RFC3339)); err != nil {
		return fmt.Errorf("settings: %w", err)
	}
	if err := buildDemoData(tx, userID, now); err != nil {
		return err
	}
	return tx.Commit()
}
