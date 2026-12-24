package db

import (
	"log"
	"strings"
)

// uidMigration gives every row of an account an id that means the same on every server and
// phone, which the export carries and a restore matches on. A row a client named keeps that
// name (uid = client_id), so an entry the phone still holds in its outbox is recognised.
//
// Triggers do the filling and remembering, so no store has to: a new row gets a uid, and a
// deleted document (not its children, which live and die with it) is remembered in
// deleted_uids, so that restoring an older file does not bring it back. Neither fires work for
// an account being deleted: by then the users row is gone.
//
// restore_aliases holds the ids of file rows a restore found already held under another: alias
// leads to the row with uid, and only if the rows agree where derived is set.
//
// A document a restore added also keeps old_uid, the id an export from before uids would have
// called it where the file was made. Its number here is another, so it cannot be worked out again.
//
// One transaction and one flag: a crash part way redoes all of it.
func uidMigration() {
	const flag = "row_uids"
	done, err := hasMigrationFlag(flag)
	if err != nil {
		log.Fatalf("uid migration: check flag: %v", err)
	}
	if done {
		return
	}
	// A random version 4 UUID, evaluated once for each row it is written to.
	const random = `lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' ||
		substr('89ab', (random() & 3) + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))`
	second := func(column string) string { return "replace(substr(" + column + ", 1, 19), 'T', ' ')" }
	tables := []struct {
		name     string
		clientID bool
		// Set on a document: the kind the restore knows it by, when it was made, and the two
		// things it says it is (restore's label and at), kept as name and brand.
		kind, made, label, brand string
	}{
		{name: "workouts", clientID: true, kind: "workout", made: "OLD.created_at", label: "OLD.name", brand: second("OLD.started_at")},
		{name: "workout_exercises"}, {name: "sets", clientID: true},
		{name: "programs", clientID: true, kind: "program", made: "OLD.created_at", label: "OLD.name", brand: "''"},
		{name: "program_days", clientID: true}, {name: "program_exercises", clientID: true}, {name: "program_sets"},
		{name: "weight_logs", clientID: true, kind: "weight", made: "OLD.created_at", label: "OLD.logged_on", brand: "''"},
		{name: "food_logs", clientID: true, kind: "food", made: "OLD.created_at", label: "OLD.name", brand: second("OLD.logged_at")},
		{name: "saved_foods", kind: "saved_food", made: "OLD.created_at", label: "OLD.name", brand: "OLD.brand"},
		// An own food has no creation time: its name and brand tell it apart.
		{name: "own_foods", kind: "own_food", made: "''", label: "OLD.name", brand: "OLD.brand"},
	}
	// Checked outside the transaction: the one connection is the transaction's once it begins.
	has := map[string]bool{}
	for _, t := range tables {
		for _, column := range []string{"uid", "old_uid"} {
			if has[t.name+"."+column], err = hasColumn(t.name, column); err != nil {
				log.Fatalf("uid migration: check %s.%s: %v", t.name, column, err)
			}
		}
	}
	tx, err := DB.Begin()
	if err != nil {
		log.Fatalf("uid migration: %v", err)
	}
	defer tx.Rollback()
	exec := func(q string) {
		if _, err := tx.Exec(q); err != nil {
			tx.Rollback()
			log.Fatalf("uid migration: %v\n%s", err, q)
		}
	}
	exec(`CREATE TABLE IF NOT EXISTS deleted_uids (
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		uid     TEXT    NOT NULL,
		-- What a file from before uids says of the row, so that it is still known as deleted.
		kind    TEXT    NOT NULL DEFAULT '',
		row_id  INTEGER NOT NULL DEFAULT 0,
		made    TEXT    NOT NULL DEFAULT '',
		name    TEXT    NOT NULL DEFAULT '',
		brand   TEXT    NOT NULL DEFAULT '',
		old_uid TEXT    NOT NULL DEFAULT '',
		PRIMARY KEY (user_id, uid)
	)`)
	exec(`CREATE TABLE IF NOT EXISTS restore_aliases (
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		alias   TEXT    NOT NULL,
		derived INTEGER NOT NULL,
		uid     TEXT    NOT NULL,
		PRIMARY KEY (user_id, alias, uid)
	)`)
	for _, t := range tables {
		value, newValue := random, random
		if t.clientID {
			value = "COALESCE(NULLIF(client_id, ''), " + random + ")"
			newValue = "COALESCE(NULLIF(NEW.client_id, ''), " + random + ")"
		}
		r := strings.NewReplacer("{t}", t.name, "{value}", value, "{new}", newValue)
		if !has[t.name+".uid"] {
			exec(r.Replace(`ALTER TABLE {t} ADD COLUMN uid TEXT`))
		}
		exec(r.Replace(`UPDATE {t} SET uid = {value} WHERE uid IS NULL`))
		exec(r.Replace(`CREATE TRIGGER IF NOT EXISTS trg_{t}_uid AFTER INSERT ON {t} WHEN NEW.uid IS NULL
			BEGIN UPDATE {t} SET uid = {new} WHERE id = NEW.id; END`))
		if t.kind != "" {
			r := strings.NewReplacer("{t}", t.name, "{kind}", t.kind, "{made}", t.made, "{name}", t.label, "{brand}", t.brand)
			if !has[t.name+".old_uid"] {
				exec(r.Replace(`ALTER TABLE {t} ADD COLUMN old_uid TEXT`))
			}
			exec(r.Replace(`CREATE INDEX IF NOT EXISTS idx_{t}_uid ON {t}(user_id, uid)`))
			exec(r.Replace(`CREATE TRIGGER IF NOT EXISTS trg_{t}_gone AFTER DELETE ON {t}
				WHEN OLD.uid IS NOT NULL AND EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id)
				BEGIN INSERT OR IGNORE INTO deleted_uids (user_id, uid, kind, row_id, made, name, brand, old_uid)
					VALUES (OLD.user_id, OLD.uid, '{kind}', OLD.id, COALESCE({made}, ''), {name}, {brand}, COALESCE(OLD.old_uid, '')); END`))
		}
	}
	exec(`INSERT OR IGNORE INTO migration_flags (name) VALUES ('` + flag + `')`)
	if err := tx.Commit(); err != nil {
		log.Fatalf("uid migration commit: %v", err)
	}
	log.Println("migration: every account row has a uid")
}
