package db

import (
	"path/filepath"
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
)

// Of the programs made before the mark only those a starter request made are one: not one made by hand,
// and not one a restore added, which has a client_id too.
func TestExistingStarterPlansAreMarked(t *testing.T) {
	prev, prevDB := config.C, DB
	config.C = &config.Config{DBPath: filepath.Join(t.TempDir(), "lyftr.db")}
	t.Cleanup(func() { config.C, DB = prev, prevDB })
	Connect()
	defer DB.Close()
	exec := func(q string) {
		t.Helper()
		if _, err := DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	// The database as it was.
	exec(`ALTER TABLE programs DROP COLUMN starter`)
	exec(`INSERT INTO users (id, email, password_hash) VALUES (1, 'one@example.com', 'hash')`)
	exec(`INSERT INTO programs (user_id, name, client_id) VALUES (1, 'starter', '11111111-1111-4111-8111-111111111111')`)
	exec(`INSERT INTO programs (user_id, name) VALUES (1, 'own')`)
	exec(`INSERT INTO programs (user_id, name, client_id, old_uid) VALUES (1, 'restored', '22222222-2222-4222-8222-222222222222', '')`)

	programStarterMigration()
	programStarterMigration() // a second boot changes nothing

	var marked string
	if err := DB.QueryRow(`SELECT group_concat(name) FROM programs WHERE starter = 1`).Scan(&marked); err != nil || marked != "starter" {
		t.Fatalf("marked %q %v", marked, err)
	}
}
