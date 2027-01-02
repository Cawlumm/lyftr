package db

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/models"

	// The backfill resolves stored zones, and the production image (alpine) ships no
	// /usr/share/zoneinfo. controllers blank-imports this too; both are needed, since
	// relying on another package's import would break silently if that one moved.
	_ "time/tzdata"
)

func migrate() error {
	_, err := DB.Exec(schema)
	return err
}

// alterMigrations adds columns/tables that postdate the initial schema.
// Each operation is idempotent: it checks before altering.
func alterMigrations() {
	rows, err := DB.Query("PRAGMA table_info(food_logs)")
	if err == nil {
		hasFiber, hasImageURL := false, false
		for rows.Next() {
			var cid int
			var name, typ string
			var notnull int
			var dflt interface{}
			var pk int
			if err := rows.Scan(&cid, &name, &typ, &notnull, &dflt, &pk); err != nil {
				log.Printf("migrations: scan error: %v", err)
				continue
			}
			if name == "fiber" {
				hasFiber = true
			}
			if name == "image_url" {
				hasImageURL = true
			}
		}
		rows.Close()
		if !hasFiber {
			if _, err := DB.Exec(`ALTER TABLE food_logs ADD COLUMN fiber REAL NOT NULL DEFAULT 0`); err != nil {
				log.Fatalf("alter food_logs add fiber: %v", err)
			}
			log.Println("migration: added food_logs.fiber")
		}
		if !hasImageURL {
			if _, err := DB.Exec(`ALTER TABLE food_logs ADD COLUMN image_url TEXT NOT NULL DEFAULT ''`); err != nil {
				log.Fatalf("alter food_logs add image_url: %v", err)
			}
			log.Println("migration: added food_logs.image_url")
		}
	}

	// Per-exercise rest timer (#33). Existing rows seed to 90s (on); 0 = off.
	ensureColumn("program_exercises", "rest_seconds", `ALTER TABLE program_exercises ADD COLUMN rest_seconds INTEGER NOT NULL DEFAULT 90`)
	ensureColumn("workout_exercises", "rest_seconds", `ALTER TABLE workout_exercises ADD COLUMN rest_seconds INTEGER NOT NULL DEFAULT 90`)

	// Supersets (#227). A label that only means something inside one workout or one
	// program day; NULL = not in a superset, which is what every existing row is.
	ensureColumn("program_exercises", "superset_group", `ALTER TABLE program_exercises ADD COLUMN superset_group INTEGER`)
	ensureColumn("workout_exercises", "superset_group", `ALTER TABLE workout_exercises ADD COLUMN superset_group INTEGER`)

	// Progressive-overload suggestions (#40). Nullable = "no pending suggestion";
	// a suggestion exists when suggested_reps IS NOT NULL (weight+reps staged together).
	// The user reviews + approves these on the routine; approving copies them into target_*.
	ensureColumn("program_sets", "suggested_weight", `ALTER TABLE program_sets ADD COLUMN suggested_weight REAL`)
	ensureColumn("program_sets", "suggested_reps", `ALTER TABLE program_sets ADD COLUMN suggested_reps INTEGER`)
	ensureColumn("program_sets", "suggested_is_pr", `ALTER TABLE program_sets ADD COLUMN suggested_is_pr INTEGER NOT NULL DEFAULT 0`)

	multiDayProgramsMigration()

	// Lets a logged workout be attributed back to the routine it came from, so a
	// program's cycle position (Program.CurrentDayIndex) can be derived from what was
	// actually logged — see ProgramStore.currentDayIndex. Best-effort/no FK:
	// deleting a program must never take workout history down with it.
	ensureColumn("workouts", "program_id", `ALTER TABLE workouts ADD COLUMN program_id INTEGER`)
	ensureIndex("idx_workouts_program", `CREATE INDEX IF NOT EXISTS idx_workouts_program ON workouts(program_id)`)

	// Bumped whenever the account's credentials change, and carried in every token as
	// the "ver" claim. Refresh compares the two and refuses a token minted before the
	// bump, which is the only way a stateless JWT can be revoked: without it a stolen
	// refresh token outlives a password change by its full 30-day life, defeating the
	// entire point of changing the password. Existing rows start at 1, matching the
	// tokens already in the wild, so nobody is signed out by the upgrade itself.
	ensureColumn("users", "token_version", `ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1`)

	// The zone the server buckets this user's day-scoped data in. Defaults to UTC,
	// which is exactly the behaviour every existing row was written under, so this
	// column changes nothing until a client reports a real zone.
	ensureColumn("user_settings", "timezone", `ALTER TABLE user_settings ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC'`)

	// #170. '' rather than NULL because the settings upsert COALESCEs over NULL to mean
	// "absent from this PATCH", so "no name" needs to be a different value from "unset".
	// Every existing row reads '' and the clients fall back to the email, as before.
	ensureColumn("user_settings", "display_name", `ALTER TABLE user_settings ADD COLUMN display_name TEXT NOT NULL DEFAULT ''`)

	workoutProgramDayMigration()

	normalizeWorkoutStartedAt()
	normalizeFoodLoggedAt()
	normalizeWeightLoggedAt()

	// The day a diary entry belongs to, and the offset a workout started at, stored
	// ON THE ROW instead of derived from the account's current zone at read time.
	//
	// Other fitness trackers arrived at the same split independently: a food log
	// entry is a plain date (`2019-03-21`) with no time component, a weight entry
	// carries a separate local date and time, and an *activity* keeps a real instant
	// with the offset inline (`2019-01-03T12:08:29.000-08:00`). Workout sessions are
	// stored as a plain date while their log rows stay timestamps.
	//
	// Why a date for the diary but an offset for the workout, rather than one shape
	// for both: a back-dated meal has no real instant — we invent local noon for it —
	// so an offset on that invented instant would be invented too. The date is the
	// honest primitive there. A workout genuinely happened at a moment, and duration
	// and ordering depend on that moment, so it keeps the instant and gains the
	// offset that makes its local day recoverable forever.
	//
	// These run AFTER the normalize* calls above: the backfill derives days from
	// logged_at/started_at, so those must already be UTC or the derived day inherits
	// the stale zone.
	ensureColumn("food_logs", "logged_on", `ALTER TABLE food_logs ADD COLUMN logged_on TEXT NOT NULL DEFAULT ''`)
	ensureColumn("weight_logs", "logged_on", `ALTER TABLE weight_logs ADD COLUMN logged_on TEXT NOT NULL DEFAULT ''`)
	ensureColumn("workouts", "tz_offset_minutes", `ALTER TABLE workouts ADD COLUMN tz_offset_minutes INTEGER`)
	ensureIndex("idx_food_logs_user_day", `CREATE INDEX IF NOT EXISTS idx_food_logs_user_day ON food_logs(user_id, logged_on)`)
	ensureIndex("idx_weight_logs_user_day", `CREATE INDEX IF NOT EXISTS idx_weight_logs_user_day ON weight_logs(user_id, logged_on)`)
	backfillLocalDays()

	// Identity for the open-exercise-db row this exercise mirrors.
	//
	// Lyftr keeps its own INTEGER id as the primary key and does not adopt oedb's
	// UUID as one: workout_exercises and program_exercises FK into exercises(id)
	// with no cascade, so that key is load-bearing in user data that predates oedb
	// entirely. oedb_id is the join key upward, not the identity downward.
	//
	// Nullable on purpose. A row with oedb_id IS NULL is one oedb does not know
	// about — a pre-migration row whose name did not match, or (later) a
	// user-created exercise not yet contributed. SQLite treats NULLs as distinct in
	// a UNIQUE index, so any number of them coexist while still forbidding two rows
	// claiming the same upstream exercise.
	ensureColumn("exercises", "oedb_id", `ALTER TABLE exercises ADD COLUMN oedb_id TEXT`)
	ensureColumn("exercises", "slug", `ALTER TABLE exercises ADD COLUMN slug TEXT`)
	ensureIndex("idx_exercises_oedb_id", `CREATE UNIQUE INDEX IF NOT EXISTS idx_exercises_oedb_id ON exercises(oedb_id)`)

	// Set when a complete English export no longer lists this oedb_id. The row is hidden
	// from list and search but kept for every reference: workout_exercises and
	// program_exercises FK it with no cascade. NULL means present, or never upstream.
	ensureColumn("exercises", "upstream_missing_at", `ALTER TABLE exercises ADD COLUMN upstream_missing_at DATETIME`)

	normalizeExerciseTaxonomy()

	// The product a diary entry was, so it survives into Recent and can be matched
	// against Favorites. Entries written before this default to '' — the same value the
	// unbranded case uses, which is exactly how they already compared.
	ensureColumn("food_logs", "brand", `ALTER TABLE food_logs ADD COLUMN brand TEXT NOT NULL DEFAULT ''`)

	// The serving as a number, so an entry can be re-opened and edited by weight rather
	// than by a servings multiplier. serving_size stays: it is the label the user reads
	// ("1 Tbsp (15 ml)"), free text from OpenFoodFacts and not parseable.
	//
	// 0 is "we don't know", which is the honest value for every row written before this
	// and for products OpenFoodFacts has no quantity for. Those keep working — the
	// clients fall back to servings — so there is nothing to backfill and no guessing.
	ensureColumn("food_logs", "serving_quantity", `ALTER TABLE food_logs ADD COLUMN serving_quantity REAL NOT NULL DEFAULT 0`)
	ensureColumn("food_logs", "serving_unit", `ALTER TABLE food_logs ADD COLUMN serving_unit TEXT NOT NULL DEFAULT ''`)
	ensureColumn("saved_foods", "serving_quantity", `ALTER TABLE saved_foods ADD COLUMN serving_quantity REAL NOT NULL DEFAULT 0`)
	ensureColumn("saved_foods", "serving_unit", `ALTER TABLE saved_foods ADD COLUMN serving_unit TEXT NOT NULL DEFAULT ''`)

	// Favorites is a bookmark list: starring a food saves it *unscaled* — the servings
	// stepper scales at log time instead — so two rows with the same user/name/brand
	// carry no information the first one didn't. They are the same star pressed twice.
	//
	// Both the order and the condition matter. ensureIndex is log.Fatal on failure and
	// CREATE UNIQUE INDEX fails against a table that still holds duplicates, so creating
	// it unconditionally would refuse to boot exactly the installs that have the bug.
	if dedupeSavedFoods() {
		ensureIndex("idx_saved_foods_unique",
			`CREATE UNIQUE INDEX IF NOT EXISTS idx_saved_foods_unique ON saved_foods(user_id, name, brand)`)
	}

	// Email identity is SQLite's NOCASE collation, which folds ASCII A-Z only: domains are
	// ASCII or punycode and SMTPUTF8 local parts are rare, so 'É@x.com' and 'é@x.com' stay
	// two addresses. The BINARY UNIQUE on the column stays (SQLite cannot drop it without
	// rebuilding the table); it is harmless, since byte-identical addresses are NOCASE-equal.
	// No migration_flags row: the collision check must re-run every boot until it is clean.
	if emailsFoldUnique() {
		ensureIndex("idx_users_email_nocase",
			`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_nocase ON users(email COLLATE NOCASE)`)
	}

	// exercises.name and .description are English: only Materialize writes them, and only
	// from text oedb served in English, so there is nothing to backfill. Every other
	// language lives here, one row per (exercise, locale), and a reader falls through to
	// the base row field by field (stores.translationJoin). The cascade is required, not
	// tidy: deleting an exercise with foreign keys on would otherwise fail on its first
	// translation row.
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS exercise_translations (
		  id          INTEGER PRIMARY KEY AUTOINCREMENT,
		  exercise_id INTEGER NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
		  locale      TEXT    NOT NULL,
		  name        TEXT    NOT NULL DEFAULT '',
		  description TEXT    NOT NULL DEFAULT '',
		  origin      TEXT    NOT NULL DEFAULT 'human' CHECK (origin IN ('human', 'machine')),
		  UNIQUE (exercise_id, locale)
		)`); err != nil {
		log.Fatalf("create exercise_translations: %v", err)
	}

	// The last catalog pass, so a restart can tell a catalog synced an hour ago from one
	// never synced and skip the boot pass (stores.RunCatalogSync). One row; times are
	// RFC3339 UTC text, because the driver's own time format defeats SQLite's date
	// functions. Nothing to backfill: an install upgrading to this syncs once at boot.
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS catalog_sync (
		  id              INTEGER PRIMARY KEY CHECK (id = 1),
		  last_attempt_at TEXT NOT NULL,
		  last_synced_at  TEXT,
		  last_failure    TEXT
		)`); err != nil {
		log.Fatalf("create catalog_sync: %v", err)
	}
	// Where the last clean pass read the catalog ("api" or "snapshot:<url>") and when that
	// copy was generated (RFC3339 UTC), so a snapshot older than what is already applied is
	// refused and an unchanged one is not re-imported. NULL until a pass records them.
	ensureColumn("catalog_sync", "catalog_source", `ALTER TABLE catalog_sync ADD COLUMN catalog_source TEXT`)
	ensureColumn("catalog_sync", "catalog_manifest_source", `ALTER TABLE catalog_sync ADD COLUMN catalog_manifest_source TEXT`)
	ensureColumn("catalog_sync", "catalog_generated_at", `ALTER TABLE catalog_sync ADD COLUMN catalog_generated_at TEXT`)

	adminMigration()

	// One row per refresh token issued, keyed by its jti claim (see stores.RefreshStore).
	// Tokens minted before this existed carry no jti and keep working on token_version
	// alone until their first refresh, which replaces them with one that is tracked.
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS refresh_tokens (
		  jti        TEXT    PRIMARY KEY,
		  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		  expires_at INTEGER NOT NULL,
		  created_at INTEGER NOT NULL,
		  used_at    INTEGER,
		  revoked_at INTEGER
		)`); err != nil {
		log.Fatalf("create refresh_tokens: %v", err)
	}
	ensureIndex("idx_refresh_tokens_expires", `CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires ON refresh_tokens(expires_at)`)
	ensureIndex("idx_refresh_tokens_user", `CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id)`)

	customExercisesMigration()
	instructionsMigration()
	trackingTypeMigration()
	workoutImportKeyMigration()
	workoutClientIDMigration()
	deletedWorkoutClientIDsMigration()
	logClientIDMigration()
	userConsentMigration()
	onboardingMigration()
	programClientIDMigration()
	setsByExerciseIndexMigration()
	exerciseImageEndMigration()
	programRowClientIDMigration()
	usualFoodMigration()
	setClientIDMigration()
	devicePreferencesMigration()
	programRemovalMigration()
	uidMigration()
	phoneSyncMigration()
	passwordResetMigration()
	limitsMigration()
	sessionMigration()
	identityMigration()
	workoutExercisesIndexMigration()
	firstWeightMigration()
	goneIdentityMigration()
	targetsChosenMigration()
	weightHiddenMigration()
	shopMigration()
	goneCustomerDatesMigration()
	goneCustomerTriedMigration()
	programStarterMigration()
	coveredDaysMigration()
	keptDocumentsMigration()
	phonePhotosMigration()
}

// exerciseImageEndMigration keeps the catalog's second picture, the end of the movement. A sync
// that finds its manifest unchanged writes nothing, and a restart inside the interval does not
// sync at all, so the boot that adds the column also forgets when the last pass was clean: the
// next one runs at once and imports. The snapshot's own stamp stays, so an older copy is still
// refused. Both happen in one transaction, so a crash in between redoes both.
func exerciseImageEndMigration() {
	has, err := hasColumn("exercises", "image_url_end")
	if err != nil {
		log.Fatalf("check exercises.image_url_end: %v", err)
	}
	if has {
		return
	}
	tx, err := DB.Begin()
	if err != nil {
		log.Fatalf("image_url_end migration: %v", err)
	}
	defer tx.Rollback()
	for _, q := range []string{
		`ALTER TABLE exercises ADD COLUMN image_url_end TEXT NOT NULL DEFAULT ''`,
		`UPDATE catalog_sync SET last_synced_at = NULL`,
	} {
		if _, err := tx.Exec(q); err != nil {
			log.Fatalf("image_url_end migration: %v", err)
		}
	}
	if err := tx.Commit(); err != nil {
		log.Fatalf("image_url_end migration commit: %v", err)
	}
	log.Println("migration: added exercises.image_url_end")
}

// trackingTypeMigration gives every exercise the kind of set it asks for (cardio and timed work
// log time and distance, not weight and reps), lets a user override that on a catalog row, and
// gives routine sets time and distance targets.
//
// The backfill runs once, for catalog and custom rows alike: a sync that finds its manifest
// unchanged writes nothing, so nothing else would ever fill the column on an existing install.
// Its SQL is the rule as it stood when this shipped, frozen on purpose; stores.DefaultTrackingType
// is the live rule every sync writes, and TestTrackingTypeBackfillMatchesDefault holds the two
// equal. The overrides table is created after the flag so a failed backfill retries.
func trackingTypeMigration() {
	ensureColumn("exercises", "tracking_type", `ALTER TABLE exercises ADD COLUMN tracking_type TEXT NOT NULL DEFAULT 'weight_reps'`)
	done, err := hasMigrationFlag("tracking_type_backfill")
	if err != nil {
		log.Printf("trackingTypeMigration: check flag: %v (skipping this boot)", err)
	} else if !done {
		if _, err := DB.Exec(`UPDATE exercises SET tracking_type = CASE
			WHEN category = 'cardio' THEN 'distance_time'
			WHEN category = 'stretching' OR slug = 'plank' THEN 'time'
			ELSE 'weight_reps' END`); err != nil {
			log.Fatalf("backfill exercises.tracking_type: %v", err)
		}
		setMigrationFlag("tracking_type_backfill")
	}
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS exercise_tracking_overrides (
		  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		  exercise_id   INTEGER NOT NULL REFERENCES exercises(id),
		  tracking_type TEXT    NOT NULL,
		  PRIMARY KEY (user_id, exercise_id)
		)`); err != nil {
		log.Fatalf("create exercise_tracking_overrides: %v", err)
	}
	ensureColumn("program_sets", "target_duration", `ALTER TABLE program_sets ADD COLUMN target_duration INTEGER NOT NULL DEFAULT 0`)
	ensureColumn("program_sets", "target_distance", `ALTER TABLE program_sets ADD COLUMN target_distance REAL NOT NULL DEFAULT 0`)
}

// customExercisesMigration lets a user own exercises. A custom row has owner_user_id set; a
// catalog row has it NULL. SQLite cannot ADD COLUMN with a CURRENT_TIMESTAMP default, so
// created_at is written on insert.
//
// The base schema's global UNIQUE(name) would forbid a custom exercise named like a catalog
// one (and one user's name like another's), so it is replaced by a catalog-only index. It is
// replaced in place under the same name rather than by editing the schema constant: the
// schema's CREATE ... IF NOT EXISTS idx_exercises_name then finds an index of that name and
// is a no-op on every later boot, so fresh and migrated databases end identical and the
// base schema stays append-only. Drop and create share one transaction so no insert can
// land in between with no uniqueness at all.
func customExercisesMigration() {
	ensureColumn("exercises", "owner_user_id", `ALTER TABLE exercises ADD COLUMN owner_user_id INTEGER`)
	ensureColumn("exercises", "custom_uuid", `ALTER TABLE exercises ADD COLUMN custom_uuid TEXT`)
	ensureColumn("exercises", "archived_at", `ALTER TABLE exercises ADD COLUMN archived_at DATETIME`)
	ensureColumn("exercises", "merged_into_id", `ALTER TABLE exercises ADD COLUMN merged_into_id INTEGER`)
	ensureColumn("exercises", "created_at", `ALTER TABLE exercises ADD COLUMN created_at DATETIME`)

	var def sql.NullString
	err := DB.QueryRow(`SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_exercises_name'`).Scan(&def)
	if err != nil && err != sql.ErrNoRows {
		log.Fatalf("read idx_exercises_name: %v", err)
	}
	if err == sql.ErrNoRows || !strings.Contains(strings.ToUpper(def.String), " WHERE ") {
		tx, err := DB.Begin()
		if err != nil {
			log.Fatalf("begin idx_exercises_name swap: %v", err)
		}
		if _, err := tx.Exec(`DROP INDEX IF EXISTS idx_exercises_name`); err != nil {
			tx.Rollback()
			log.Fatalf("drop idx_exercises_name: %v", err)
		}
		if _, err := tx.Exec(`CREATE UNIQUE INDEX idx_exercises_name ON exercises(name) WHERE owner_user_id IS NULL`); err != nil {
			tx.Rollback()
			log.Fatalf("create idx_exercises_name: %v", err)
		}
		if err := tx.Commit(); err != nil {
			log.Fatalf("commit idx_exercises_name swap: %v", err)
		}
		log.Println("migration: idx_exercises_name now covers catalog exercises only")
	}

	ensureIndex("idx_exercises_owner_name", `CREATE UNIQUE INDEX IF NOT EXISTS idx_exercises_owner_name
		ON exercises(owner_user_id, name COLLATE NOCASE) WHERE owner_user_id IS NOT NULL AND archived_at IS NULL`)
	ensureIndex("idx_exercises_custom_uuid", `CREATE UNIQUE INDEX IF NOT EXISTS idx_exercises_custom_uuid ON exercises(custom_uuid)`)
	ensureIndex("idx_exercises_owner", `CREATE INDEX IF NOT EXISTS idx_exercises_owner ON exercises(owner_user_id)`)

	// The custom exercise's one optional photo: a random id naming two files beside the database.
	ensureColumn("exercises", "photo_id", `ALTER TABLE exercises ADD COLUMN photo_id TEXT`)
}

// instructionsMigration gives every exercise its instructions as a JSON list of steps
// (exercises.instructions, and exercise_translations.instructions for the other
// languages). description stays, always holding the numbered join of the list, for app
// builds that predate the list and read only description.
//
// The backfill parses each existing description once; the flag keeps a later boot from
// re-deriving a list someone has since emptied on purpose. Only rows still at '[]' with a
// description are touched, so a row that already has steps is never rewritten.
func instructionsMigration() {
	ensureColumn("exercises", "instructions", `ALTER TABLE exercises ADD COLUMN instructions TEXT NOT NULL DEFAULT '[]'`)
	ensureColumn("exercise_translations", "instructions", `ALTER TABLE exercise_translations ADD COLUMN instructions TEXT NOT NULL DEFAULT '[]'`)

	const flag = "instructions_from_description"
	done, err := hasMigrationFlag(flag)
	if err != nil {
		log.Printf("instructionsMigration: check flag: %v (skipping this boot)", err)
		return
	}
	if done {
		return
	}
	for _, table := range []string{"exercises", "exercise_translations"} {
		if err := backfillInstructions(table); err != nil {
			// Leave the flag unset so the next boot retries.
			log.Printf("instructionsMigration: backfill %s: %v (retrying next boot)", table, err)
			return
		}
	}
	setMigrationFlag(flag)
}

func backfillInstructions(table string) error {
	tx, err := DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	rows, err := tx.Query(`SELECT id, description FROM ` + table + ` WHERE instructions = '[]' AND description <> ''`)
	if err != nil {
		return err
	}
	type fix struct {
		id    int64
		steps string
	}
	var fixes []fix
	for rows.Next() {
		var id int64
		var desc string
		if err := rows.Scan(&id, &desc); err != nil {
			rows.Close()
			return err
		}
		steps := models.StepsFromText(desc)
		if len(steps) == 0 {
			continue
		}
		raw, err := json.Marshal(steps)
		if err != nil {
			rows.Close()
			return err
		}
		fixes = append(fixes, fix{id, string(raw)})
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	for _, f := range fixes {
		if _, err := tx.Exec(`UPDATE `+table+` SET instructions = ? WHERE id = ?`, f.steps, f.id); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	log.Printf("migration: backfilled instructions on %d %s rows", len(fixes), table)
	return nil
}

// adminMigration adds users.is_admin and, once, makes the earliest-created account the
// admin. The /admin routes had no role check at all, so every account could trigger a
// catalog sync. The backfill runs only on the boot that adds the column: re-running it
// every boot would re-promote someone after an admin had deliberately been removed.
// The seeded demo account is skipped (its password is public), and an install whose only
// account is the demo one has no admin until a real user registers (createUserTx).
func adminMigration() {
	has, err := hasColumn("users", "is_admin")
	if err != nil {
		log.Printf("migrations: check users.is_admin: %v (skipping this boot)", err)
		return
	}
	if has {
		return
	}
	if _, err := DB.Exec(`ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0`); err != nil {
		log.Fatalf("alter users add is_admin: %v", err)
	}
	if _, err := DB.Exec(`UPDATE users SET is_admin = 1
		WHERE id = (SELECT MIN(id) FROM users WHERE email != ? COLLATE NOCASE)`, config.DemoEmail); err != nil {
		log.Fatalf("backfill users.is_admin: %v", err)
	}
	log.Println("migration: added users.is_admin; the earliest non-demo account is the admin")
}

// emailsFoldUnique reports whether no two addresses differ only in letter case, i.e.
// whether the case-insensitive unique index may be created. Accounts hold separate user
// data, so a collision is logged and left alone, never merged or deleted. False means
// "not now", never a reason to fail the boot.
func emailsFoldUnique() bool {
	const skip = "migrations: email collision check: %v (skipping the case-insensitive email index this boot)"
	rows, err := DB.Query(`SELECT group_concat(email, ', ') FROM users GROUP BY email COLLATE NOCASE HAVING COUNT(*) > 1`)
	if err != nil {
		log.Printf(skip, err)
		return false
	}
	var groups []string
	for rows.Next() {
		var g string
		if err := rows.Scan(&g); err != nil {
			rows.Close()
			log.Printf(skip, err)
			return false
		}
		groups = append(groups, g)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		log.Printf(skip, err)
		return false
	}
	for _, g := range groups {
		log.Printf("migrations: accounts %s differ only in letter case; each still signs in with its exact spelling. Lyftr will not merge or delete them. To enforce case-insensitive addresses, remove the one you do not want with: docker compose exec backend ./lyftr-api delete-account <exact address> (it lists what will be deleted and asks you to confirm); the index is created on the next start.", g)
	}
	return len(groups) == 0
}

// dedupeSavedFoods collapses duplicate stars, keeping the lowest id in each
// (user_id, name, brand) group — the one starred first.
//
// Reports whether saved_foods is known to be free of duplicates, i.e. whether the
// unique index may safely be created. False means "not now", never a reason to fail
// the boot.
//
// Deleting rows in a migration deserves an argument. Nothing can edit a saved food
// (there is no PATCH), and starring copies whichever search result was on screen, so
// two rows sharing a user, name and brand differ at most in macros sourced from two
// search hits for the same product. Neither is more authoritative, both render
// identically in the list, and either one logs the same way. Keeping the earliest is
// arbitrary but stable, and the row is one tap to recreate.
func dedupeSavedFoods() bool {
	done, err := hasMigrationFlag("dedupe_saved_foods")
	if err != nil {
		log.Printf("migrations: dedupe saved_foods flag: %v (skipping the unique index this boot)", err)
		return false
	}
	if done {
		return true
	}
	res, err := DB.Exec(`
		DELETE FROM saved_foods
		WHERE id NOT IN (
			SELECT MIN(id) FROM saved_foods GROUP BY user_id, name, brand
		)`)
	if err != nil {
		// Leave the flag unset so the next boot retries, and tell the caller not to
		// create the index — CREATE UNIQUE INDEX would fail against the duplicates still
		// there, and ensureIndex is log.Fatal, so a transient error on this one DELETE
		// would stop the server starting. Running without the index is the far smaller
		// problem: the clients still check before starring, so the worst case is the
		// duplicate this migration exists to remove. Note the server-side guard genuinely
		// is absent there — with no index there is no unique violation for CreateSaved to
		// resolve, so it takes the plain insert path and answers 201.
		log.Printf("migrations: dedupe saved_foods: %v (skipping the unique index this boot)", err)
		return false
	}
	if n, _ := res.RowsAffected(); n > 0 {
		log.Printf("migration: removed %d duplicate saved_foods row(s)", n)
	}
	setMigrationFlag("dedupe_saved_foods")
	return true
}

// normalizeExerciseTaxonomy rewrites the eight taxonomy values Lyftr inherited
// verbatim from free-exercise-db into the slug forms open-exercise-db serves.
//
// Lyftr's seeder copied upstream's display strings ("body only", "lower back")
// straight into the column. oedb normalizes the same vocabulary to slugs
// ("body-only", "lower-back"). Once exercises arrive from oedb, a database left
// unconverted holds both spellings of the same concept, and every equipment
// filter silently returns half its rows.
//
// Safe to rewrite in place: no user-owned row stores a taxonomy string. Workouts
// and programs reference exercises by id, so this touches presentation values
// only. The set is closed and was verified against both corpora — these are the
// only values that differ, in either direction.
func normalizeExerciseTaxonomy() {
	done, err := hasMigrationFlag("normalize_exercise_taxonomy")
	if err != nil || done {
		return
	}

	// secondary_muscles is a JSON array in a TEXT column, so it is rewritten with
	// string replacement over the encoded form rather than by decoding each row.
	// The quotes are part of the match: they pin the replacement to a whole JSON
	// string element, so a value that merely contains another as a substring cannot
	// be corrupted from the middle.
	stmts := []struct {
		sql  string
		args []any
	}{
		{`UPDATE exercises SET equipment = ? WHERE equipment = ?`, []any{"body-only", "body only"}},
		{`UPDATE exercises SET equipment = ? WHERE equipment = ?`, []any{"e-z-curl-bar", "e-z curl bar"}},
		{`UPDATE exercises SET equipment = ? WHERE equipment = ?`, []any{"exercise-ball", "exercise ball"}},
		{`UPDATE exercises SET equipment = ? WHERE equipment = ?`, []any{"foam-roll", "foam roll"}},
		{`UPDATE exercises SET equipment = ? WHERE equipment = ?`, []any{"medicine-ball", "medicine ball"}},
		// oedb has no empty equipment: upstream's blank becomes the explicit "none".
		{`UPDATE exercises SET equipment = ? WHERE equipment = ?`, []any{"none", ""}},
		{`UPDATE exercises SET category = ? WHERE category = ?`, []any{"olympic-weightlifting", "olympic weightlifting"}},
		{`UPDATE exercises SET muscle_group = ? WHERE muscle_group = ?`, []any{"lower-back", "lower back"}},
		{`UPDATE exercises SET muscle_group = ? WHERE muscle_group = ?`, []any{"middle-back", "middle back"}},
		{`UPDATE exercises SET secondary_muscles = replace(secondary_muscles, ?, ?)`, []any{`"lower back"`, `"lower-back"`}},
		{`UPDATE exercises SET secondary_muscles = replace(secondary_muscles, ?, ?)`, []any{`"middle back"`, `"middle-back"`}},
	}

	tx, err := DB.Begin()
	if err != nil {
		log.Printf("migration: normalize exercise taxonomy: begin: %v", err)
		return
	}
	changed := int64(0)
	for _, s := range stmts {
		res, err := tx.Exec(s.sql, s.args...)
		if err != nil {
			tx.Rollback()
			log.Printf("migration: normalize exercise taxonomy: %v", err)
			return
		}
		if n, err := res.RowsAffected(); err == nil {
			changed += n
		}
	}
	if err := tx.Commit(); err != nil {
		log.Printf("migration: normalize exercise taxonomy: commit: %v", err)
		return
	}
	setMigrationFlag("normalize_exercise_taxonomy")
	if changed > 0 {
		log.Printf("migration: normalized %d exercise taxonomy values to oedb slugs", changed)
	}
}

// backfillLocalDays fills the stored day/offset for rows written before those
// columns existed.
//
// Deliberately behaviour-preserving: it derives each row's day with exactly the rule
// the read path used before this change — the instant, resolved in that user's stored
// zone. So upgrading an existing server moves nothing. What changes is that the answer
// is now frozen on the row instead of recomputed against a zone that can change.
//
// That also means the backfill inherits whatever the account zone says today. For a
// user who already travelled before upgrading, their old entries are pinned to the
// day their *current* zone implies, which may not be the day they lived through. That
// is not recoverable — the write-time zone was never stored, which is the whole reason
// for this change — and it is strictly no worse than the derive-every-time behaviour
// it replaces.
func backfillLocalDays() {
	done, err := hasMigrationFlag("backfill_local_days")
	if err != nil {
		log.Printf("backfillLocalDays: check flag: %v (skipping this boot)", err)
		return
	}
	if done {
		return
	}
	locs := map[string]*time.Location{}
	loadLoc := func(name string) *time.Location {
		if l, ok := locs[name]; ok {
			return l
		}
		l, err := time.LoadLocation(name)
		if err != nil {
			log.Printf("backfillLocalDays: unknown zone %q, using UTC for those rows", name)
			l = time.UTC
		}
		locs[name] = l
		return l
	}

	for _, t := range []struct{ table, column string }{
		{"food_logs", "logged_at"},
		{"weight_logs", "logged_at"},
	} {
		if err := backfillDayColumn(t.table, t.column, loadLoc); err != nil {
			log.Printf("backfillLocalDays(%s): %v (skipping this boot, will retry)", t.table, err)
			return
		}
	}
	if err := backfillWorkoutOffsets(loadLoc); err != nil {
		log.Printf("backfillLocalDays(workouts): %v (skipping this boot, will retry)", err)
		return
	}
	setMigrationFlag("backfill_local_days")
}

// scanStoredTime reads a timestamp column whatever shape the driver hands back, and
// reports whether it could be read at all.
//
// Shared by both backfills on purpose. They had the same bug and only one was fixed:
// scanning straight into time.Time makes a single legacy value the driver cannot parse
// fail the scan, and since the caller returns on error, one unreadable row abandoned the
// rest of the upgrade and never set the completion flag — so every later boot retried and
// failed identically. Keeping the read in one place is what stops that fix drifting apart
// again.
func scanStoredTime(v any) (time.Time, bool) {
	switch tv := v.(type) {
	case time.Time:
		return tv, true
	case string:
		return parseStoredTime(tv)
	case []byte:
		return parseStoredTime(string(tv))
	default:
		return time.Time{}, false
	}
}

// backfillDayColumn sets table.logged_on from table.<column> resolved in the owning
// user's zone. Users with no settings row fall back to UTC, matching userLocation.
func backfillDayColumn(table, column string, loadLoc func(string) *time.Location) error {
	rows, err := DB.Query(fmt.Sprintf(`
		SELECT t.id, t.%[2]s, COALESCE(s.timezone, 'UTC')
		FROM %[1]s t LEFT JOIN user_settings s ON s.user_id = t.user_id
		WHERE t.logged_on = ''`, table, column))
	if err != nil {
		return err
	}
	type fix struct {
		id  int64
		day string
	}
	var fixes []fix
	for rows.Next() {
		var id int64
		var v any
		var zone string
		if err := rows.Scan(&id, &v, &zone); err != nil {
			rows.Close()
			return err
		}
		at, ok := scanStoredTime(v)
		if !ok {
			log.Printf("backfillDayColumn(%s.%s): row %d: unreadable value %v left unset", table, column, id, v)
			continue
		}
		fixes = append(fixes, fix{id, at.In(loadLoc(zone)).Format("2006-01-02")})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if len(fixes) == 0 {
		return nil
	}
	tx, err := DB.Begin()
	if err != nil {
		return err
	}
	stmt, err := tx.Prepare(fmt.Sprintf(`UPDATE %s SET logged_on = ? WHERE id = ?`, table))
	if err != nil {
		tx.Rollback()
		return err
	}
	for _, f := range fixes {
		if _, err := stmt.Exec(f.day, f.id); err != nil {
			stmt.Close()
			tx.Rollback()
			return err
		}
	}
	stmt.Close()
	if err := tx.Commit(); err != nil {
		return err
	}
	log.Printf("migration: backfilled %s.logged_on for %d rows", table, len(fixes))
	return nil
}

// backfillWorkoutOffsets sets workouts.tz_offset_minutes from the owning user's zone
// at that workout's instant — .Zone() rather than a fixed offset, so a workout logged
// in July gets the summer offset and one logged in January gets the winter one.
func backfillWorkoutOffsets(loadLoc func(string) *time.Location) error {
	rows, err := DB.Query(`
		SELECT w.id, w.started_at, COALESCE(s.timezone, 'UTC')
		FROM workouts w LEFT JOIN user_settings s ON s.user_id = w.user_id
		WHERE w.tz_offset_minutes IS NULL`)
	if err != nil {
		return err
	}
	type fix struct {
		id      int64
		minutes int
	}
	var fixes []fix
	for rows.Next() {
		var id int64
		var v any
		var zone string
		if err := rows.Scan(&id, &v, &zone); err != nil {
			rows.Close()
			return err
		}
		at, ok := scanStoredTime(v)
		if !ok {
			log.Printf("backfillWorkoutOffsets: row %d: unreadable started_at %v left unset", id, v)
			continue
		}
		_, offsetSeconds := at.In(loadLoc(zone)).Zone()
		fixes = append(fixes, fix{id, offsetSeconds / 60})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if len(fixes) == 0 {
		return nil
	}
	tx, err := DB.Begin()
	if err != nil {
		return err
	}
	stmt, err := tx.Prepare(`UPDATE workouts SET tz_offset_minutes = ? WHERE id = ?`)
	if err != nil {
		tx.Rollback()
		return err
	}
	for _, f := range fixes {
		if _, err := stmt.Exec(f.minutes, f.id); err != nil {
			stmt.Close()
			tx.Rollback()
			return err
		}
	}
	stmt.Close()
	if err := tx.Commit(); err != nil {
		return err
	}
	log.Printf("migration: backfilled workouts.tz_offset_minutes for %d rows", len(fixes))
	return nil
}

// normalizeWorkoutStartedAt rewrites any workouts.started_at stored with a non-UTC
// zone offset to its UTC equivalent. The due-day tracker compares started_at as
// stored TEXT (ProgramStore.currentDayIndex orders by it and compares rows against
// the anchor lexicographically), and the driver's default write format embeds the
// zone — so a row written before the controllers' write-side UTC normalization
// (e.g. a third-party API client sending '+08:00') compares by wall-clock text, not
// instant, and could permanently win or lose the most-recent-anchor lookup against
// newer UTC rows.
func normalizeWorkoutStartedAt() {
	normalizeUTCTimestamps("normalize_workout_started_at", "workouts", "started_at")
}

func normalizeFoodLoggedAt() {
	normalizeUTCTimestamps("normalize_food_logged_at", "food_logs", "logged_at")
}

// weight_logs was the one day-scoped table left without this pass, which is exactly
// where an unrepaired non-UTC value could sit and stall the day backfill.
func normalizeWeightLoggedAt() {
	normalizeUTCTimestamps("normalize_weight_logged_at", "weight_logs", "logged_at")
}

// normalizeUTCTimestamps rewrites any table.column value stored with a non-UTC zone
// offset to its UTC equivalent. Normalizing also repairs reads: a fixed-offset zone
// with no name is stored as its offset twice ('… +0800 +0800'), which the driver
// can't parse back into a time.Time at all. The WHERE matches only offset-bearing
// non-UTC rows, so this is idempotent and a no-op on every boot after the first;
// a row whose text can't be parsed is logged and left as-is (retried next boot).
//
// The WHERE's leading-wildcard LIKEs can't use an index, so once a boot finds zero
// matching rows (every offending row fixed — new rows are already written UTC by
// the controllers' write-side normalization), a migration_flags row records that so
// every later boot skips the scan entirely instead of re-running it forever. The
// flag is deliberately keyed off the MATCH count, not len(fixes): a boot can match
// rows yet fix none of them (all unparseable), and flagging done there would break
// the retry-next-boot this function promises above.
func normalizeUTCTimestamps(flag, table, column string) {
	done, err := hasMigrationFlag(flag)
	if err != nil {
		log.Printf("normalizeUTCTimestamps(%s.%s): check flag: %v (skipping this boot)", table, column, err)
		return
	}
	if done {
		return
	}
	rows, err := DB.Query(fmt.Sprintf(`
		SELECT id, %[2]s FROM %[1]s
		WHERE (%[2]s LIKE '%% +%%' OR %[2]s LIKE '%% -%%')
		  AND %[2]s NOT LIKE '%%+0000%%'`, table, column))
	if err != nil {
		log.Printf("normalizeUTCTimestamps(%s.%s): query: %v (skipping this boot)", table, column, err)
		return
	}
	type fix struct {
		id int64
		t  time.Time
	}
	var fixes []fix
	matched := 0
	for rows.Next() {
		matched++
		var id int64
		var v any
		if err := rows.Scan(&id, &v); err != nil {
			rows.Close()
			log.Printf("normalizeUTCTimestamps(%s.%s): scan: %v (skipping this boot)", table, column, err)
			return
		}
		switch tv := v.(type) {
		case time.Time:
			fixes = append(fixes, fix{id, tv.UTC()})
		case string:
			if t, ok := parseStoredTime(tv); ok {
				fixes = append(fixes, fix{id, t.UTC()})
			} else {
				log.Printf("normalizeUTCTimestamps(%s.%s): row %d: unparseable value %q left as-is", table, column, id, tv)
			}
		default:
			log.Printf("normalizeUTCTimestamps(%s.%s): row %d: unexpected type %T left as-is", table, column, id, v)
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		log.Printf("normalizeUTCTimestamps(%s.%s): rows: %v (skipping this boot)", table, column, err)
		return
	}
	rows.Close() // release the process's only connection BEFORE the updates (SetMaxOpenConns(1))

	for _, f := range fixes {
		if _, err := DB.Exec(fmt.Sprintf(`UPDATE %s SET %s = ? WHERE id = ?`, table, column), f.t, f.id); err != nil {
			log.Fatalf("normalizeUTCTimestamps(%s.%s): update row %d: %v", table, column, f.id, err)
		}
	}
	if len(fixes) > 0 {
		log.Printf("migration: normalized %d non-UTC %s.%s row(s) to UTC", len(fixes), table, column)
	}
	if matched == 0 {
		setMigrationFlag(flag)
	}
}

// parseStoredTime parses a stored started_at the driver itself couldn't convert to
// a time.Time. The driver's default write format is time.Time.String(); a fixed-
// offset zone with no name (what encoding/json produces for a '+08:00' timestamp)
// renders the offset twice ('2026-07-19 02:00:00 +0800 +0800'), which the MST
// layout element can't match — drop the trailing zone-name token and parse
// offset-only. Tried before that: the offset-only layout against the untouched
// string, for rows that are already plain "date time -0700" with no name to
// strip — chopping the last token there would eat the offset itself and always
// fail.
func parseStoredTime(s string) (time.Time, bool) {
	s = strings.TrimSpace(s)
	if t, err := time.Parse("2006-01-02 15:04:05.999999999 -0700 MST", s); err == nil {
		return t, true
	}
	if t, err := time.Parse("2006-01-02 15:04:05.999999999 -0700", s); err == nil {
		return t, true
	}
	if i := strings.LastIndexByte(s, ' '); i > 0 {
		if t, err := time.Parse("2006-01-02 15:04:05.999999999 -0700", s[:i]); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

// workoutProgramDayMigration adds workouts.program_day_id: WHICH specific program Day
// a workout was logged under, so the due-day tracker follows what was actually logged
// instead of a blind workout count (which desyncs when a day is repeated or logged out
// of order). ON DELETE SET NULL, not CASCADE — a workout's history must survive its
// day later being deleted/edited; only the day linkage drops.
//
// The backfill runs ONLY when the column is first added: pre-existing program workouts
// are attributed to their program's first workout day (lowest order_index, non-rest).
// That's a best-effort default for the transitional window between the multi-day
// migration above and this one — not expected to be exact for every historical row.
// It must never re-run on a later boot: a NULL program_day_id can then also mean "its
// day was deleted" (the SET NULL path), which a re-run would wrongly overwrite.
func workoutProgramDayMigration() {
	has, err := hasColumn("workouts", "program_day_id")
	if err != nil {
		// Unknown schema state: skip entirely (retried next boot) rather than risk a
		// duplicate-column ALTER or, far worse, re-running the never-re-run backfill.
		log.Printf("workoutProgramDayMigration: check column: %v (skipping this boot)", err)
		return
	}
	if !has {
		// ALTER + backfill must land atomically (SQLite DDL is transactional): if the
		// backfill died after a committed ALTER, every later boot would see the column
		// and skip the backfill forever — the transitional rows would stay NULL with
		// no recovery path, since re-running is forbidden per above.
		tx, err := DB.Begin()
		if err != nil {
			log.Fatalf("workoutProgramDayMigration: begin: %v", err)
		}
		if _, err := tx.Exec(`ALTER TABLE workouts ADD COLUMN program_day_id INTEGER REFERENCES program_days(id) ON DELETE SET NULL`); err != nil {
			tx.Rollback()
			log.Fatalf("alter workouts add program_day_id: %v", err)
		}
		if _, err := tx.Exec(`
			UPDATE workouts SET program_day_id = (
			  SELECT pd.id FROM program_days pd
			  WHERE pd.program_id = workouts.program_id AND pd.is_rest_day = 0
			  ORDER BY pd.order_index LIMIT 1
			)
			WHERE program_id IS NOT NULL AND program_day_id IS NULL`); err != nil {
			tx.Rollback()
			log.Fatalf("backfill workouts.program_day_id: %v", err)
		}
		if err := tx.Commit(); err != nil {
			log.Fatalf("workoutProgramDayMigration: commit: %v", err)
		}
		log.Println("migration: added workouts.program_day_id (+ first-workout-day backfill)")
	}
	ensureIndex("idx_workouts_program_day", `CREATE INDEX IF NOT EXISTS idx_workouts_program_day ON workouts(program_day_id)`)

	// program_day_dropped = 1 marks a workout whose day linkage was deliberately
	// removed by a routine edit deleting that day (ProgramStore.Update sets it
	// alongside the NULL). It splits the two meanings of a NULL program_day_id the
	// due-day tracker must treat differently: an old-client day-less log advances
	// the tracker count-based, but deletion residue must not — deleting a day with
	// a long logged history would otherwise swing the due day by the parity of an
	// arbitrary lifetime count (see ProgramStore.currentDayIndex). NULL rows that
	// predate this column can't be told apart retroactively and stay count-based;
	// acceptable for the transitional window between the column-add above and this.
	ensureColumn("workouts", "program_day_dropped", `ALTER TABLE workouts ADD COLUMN program_day_dropped INTEGER NOT NULL DEFAULT 0`)
}

// multiDayProgramsMigration adds the program_days table + program_exercises'
// program_day_id FK (multi-day routines w/ rest days). Non-destructive: every
// program that predates this migration gets wrapped in exactly one auto-created
// workout Day (order_index 0) that takes over its existing program_exercises rows —
// no data loss, and the routine keeps behaving exactly as a single-session template
// until the user edits it into multiple days.
func multiDayProgramsMigration() {
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS program_days (
		  id          INTEGER PRIMARY KEY AUTOINCREMENT,
		  program_id  INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
		  order_index INTEGER NOT NULL DEFAULT 0,
		  is_rest_day INTEGER NOT NULL DEFAULT 0,
		  name        TEXT    NOT NULL DEFAULT ''
		)`); err != nil {
		log.Fatalf("create program_days: %v", err)
	}
	ensureIndex("idx_program_days_program", `CREATE INDEX IF NOT EXISTS idx_program_days_program ON program_days(program_id, order_index)`)

	ensureColumn("program_exercises", "program_day_id",
		`ALTER TABLE program_exercises ADD COLUMN program_day_id INTEGER REFERENCES program_days(id) ON DELETE CASCADE`)
	ensureIndex("idx_program_exercises_day", `CREATE INDEX IF NOT EXISTS idx_program_exercises_day ON program_exercises(program_day_id)`)

	// Backfill: every pre-existing program (whether or not it has any exercises yet —
	// an empty routine was a valid state under the old flat model) gets a single
	// wrapper Day. Idempotent — a program only ever lacks a Day once. Gated behind a
	// migration_flags row (same pattern as normalizeWorkoutStartedAt) once a boot
	// finds zero orphaned programs, so this anti-join isn't rescanning the whole
	// programs table on every single startup forever — every program gets a Day
	// right here or at Create time from now on, so "zero orphans" is permanent.
	done, err := hasMigrationFlag("multi_day_programs_backfilled")
	if err != nil {
		log.Printf("multiDayProgramsMigration: check flag: %v (skipping this boot)", err)
		return
	}
	if done {
		return
	}
	rows, err := DB.Query(`
		SELECT p.id
		FROM programs p
		WHERE NOT EXISTS (SELECT 1 FROM program_days pd WHERE pd.program_id = p.id)`)
	if err != nil {
		log.Fatalf("multiDayProgramsMigration: query orphaned programs: %v", err)
	}
	var programIDs []int64
	for rows.Next() {
		var pid int64
		if err := rows.Scan(&pid); err != nil {
			rows.Close()
			log.Fatalf("multiDayProgramsMigration: scan: %v", err)
		}
		programIDs = append(programIDs, pid)
	}
	rows.Close()

	for _, pid := range programIDs {
		res, err := DB.Exec(`INSERT INTO program_days (program_id, order_index, is_rest_day, name) VALUES (?, 0, 0, '')`, pid)
		if err != nil {
			log.Fatalf("multiDayProgramsMigration: insert wrapper day for program %d: %v", pid, err)
		}
		dayID, err := res.LastInsertId()
		if err != nil {
			log.Fatalf("multiDayProgramsMigration: wrapper day id for program %d: %v", pid, err)
		}
		if _, err := DB.Exec(`UPDATE program_exercises SET program_day_id = ? WHERE program_id = ? AND program_day_id IS NULL`, dayID, pid); err != nil {
			log.Fatalf("multiDayProgramsMigration: backfill program_day_id for program %d: %v", pid, err)
		}
		log.Printf("migration: wrapped program %d in a single Day", pid)
	}
	if len(programIDs) == 0 {
		setMigrationFlag("multi_day_programs_backfilled")
	}
}

// hasColumn reports whether a table already has a column (PRAGMA table_info).
// A query/scan failure is returned as an error, never as "column absent" — a
// false negative would send callers into an ALTER that dies on "duplicate
// column name" (or worse, re-runs a never-re-run backfill).
func hasColumn(table, column string) (bool, error) {
	rows, err := DB.Query("PRAGMA table_info(" + table + ")")
	if err != nil {
		return false, err
	}
	defer rows.Close()
	found := false
	for rows.Next() {
		var cid int
		var name, typ string
		var notnull int
		var dflt interface{}
		var pk int
		if err := rows.Scan(&cid, &name, &typ, &notnull, &dflt, &pk); err != nil {
			return false, err
		}
		if name == column {
			found = true
		}
	}
	return found, rows.Err()
}

// ensureColumn adds a column to a table if it's missing — idempotent on every boot.
// If the existence check itself fails, the alter is skipped (retried next boot),
// matching the pre-refactor silent-skip behavior rather than risking a fatal
// duplicate-column ALTER off an unknown schema state.
func ensureColumn(table, column, alterSQL string) {
	has, err := hasColumn(table, column)
	if err != nil {
		log.Printf("migrations: check %s.%s: %v (skipping alter this boot)", table, column, err)
		return
	}
	if !has {
		if _, err := DB.Exec(alterSQL); err != nil {
			log.Fatalf("alter %s add %s: %v", table, column, err)
		}
		log.Printf("migration: added %s.%s", table, column)
	}
}

// ensureIndex creates an index if it's missing — IF NOT EXISTS already makes this
// idempotent at the SQL level, so unlike ensureColumn there's no existence check to
// get wrong; this just gives the 3-line "Exec + Fatalf" shape a name instead of
// repeating it at every call site.
func ensureIndex(name, createSQL string) {
	if _, err := DB.Exec(createSQL); err != nil {
		log.Fatalf("create %s: %v", name, err)
	}
}

// migration_flags records one-off migrations that must run at most once total,
// never again per boot — distinct from ensureColumn/ensureIndex, whose underlying
// SQL is already idempotent and safe to re-issue every boot. hasMigrationFlag creates
// the table lazily (rather than via the schema/alterMigrations startup path) so a
// caller can check it standalone.
func hasMigrationFlag(name string) (bool, error) {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS migration_flags (name TEXT PRIMARY KEY)`); err != nil {
		return false, err
	}
	var n string
	err := DB.QueryRow(`SELECT name FROM migration_flags WHERE name = ?`, name).Scan(&n)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func setMigrationFlag(name string) {
	if _, err := DB.Exec(`INSERT OR IGNORE INTO migration_flags (name) VALUES (?)`, name); err != nil {
		log.Printf("setMigrationFlag(%s): %v", name, err)
	}
}

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  weight_unit    TEXT    NOT NULL DEFAULT 'lbs',
  calorie_target INTEGER NOT NULL DEFAULT 2000,
  protein_target INTEGER NOT NULL DEFAULT 150,
  carb_target    INTEGER NOT NULL DEFAULT 250,
  fat_target     INTEGER NOT NULL DEFAULT 65,
  timezone       TEXT    NOT NULL DEFAULT 'UTC',
  display_name   TEXT    NOT NULL DEFAULT '',
  onboarded_at   TEXT,
  goal           TEXT    NOT NULL DEFAULT '',
  days_per_week  INTEGER NOT NULL DEFAULT 0,
  experience     TEXT    NOT NULL DEFAULT '',
  equipment      TEXT    NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS exercises (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  name              TEXT NOT NULL,
  muscle_group      TEXT NOT NULL DEFAULT '',
  secondary_muscles TEXT NOT NULL DEFAULT '[]', -- JSON array
  category          TEXT NOT NULL DEFAULT 'strength',
  equipment         TEXT NOT NULL DEFAULT '',
  description       TEXT NOT NULL DEFAULT '',
  image_url         TEXT NOT NULL DEFAULT '',
  video_url         TEXT NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_exercises_name ON exercises(name);

CREATE TABLE IF NOT EXISTS workouts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT    NOT NULL,
  notes      TEXT    NOT NULL DEFAULT '',
  duration   INTEGER NOT NULL DEFAULT 0,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_workouts_user ON workouts(user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS workout_exercises (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  workout_id  INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  exercise_id INTEGER NOT NULL REFERENCES exercises(id),
  order_index INTEGER NOT NULL DEFAULT 0,
  notes       TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sets (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  workout_exercise_id INTEGER NOT NULL REFERENCES workout_exercises(id) ON DELETE CASCADE,
  set_number          INTEGER NOT NULL DEFAULT 1,
  reps                INTEGER NOT NULL DEFAULT 0,
  weight              REAL    NOT NULL DEFAULT 0,
  duration            INTEGER NOT NULL DEFAULT 0,
  distance            REAL    NOT NULL DEFAULT 0,
  rpe                 REAL    NOT NULL DEFAULT 0,
  is_warmup           INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS weight_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weight     REAL    NOT NULL,
  notes      TEXT    NOT NULL DEFAULT '',
  logged_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_weight_logs_user ON weight_logs(user_id, logged_at DESC);

CREATE TABLE IF NOT EXISTS food_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT    NOT NULL,
  meal         TEXT    NOT NULL DEFAULT 'snacks',
  calories     REAL    NOT NULL DEFAULT 0,
  protein      REAL    NOT NULL DEFAULT 0,
  carbs        REAL    NOT NULL DEFAULT 0,
  fat          REAL    NOT NULL DEFAULT 0,
  servings     REAL    NOT NULL DEFAULT 1,
  serving_size TEXT    NOT NULL DEFAULT '',
  barcode      TEXT    NOT NULL DEFAULT '',
  logged_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_food_logs_user ON food_logs(user_id, logged_at DESC);

CREATE TABLE IF NOT EXISTS saved_foods (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT    NOT NULL,
  brand        TEXT    NOT NULL DEFAULT '',
  calories     REAL    NOT NULL DEFAULT 0,
  protein      REAL    NOT NULL DEFAULT 0,
  carbs        REAL    NOT NULL DEFAULT 0,
  fat          REAL    NOT NULL DEFAULT 0,
  fiber        REAL    NOT NULL DEFAULT 0,
  serving_size TEXT    NOT NULL DEFAULT '',
  barcode      TEXT    NOT NULL DEFAULT '',
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_saved_foods_user ON saved_foods(user_id);

CREATE TABLE IF NOT EXISTS active_sessions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  data       TEXT    NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS programs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT    NOT NULL,
  notes      TEXT    NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_programs_user ON programs(user_id);

CREATE TABLE IF NOT EXISTS program_exercises (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id  INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  exercise_id INTEGER NOT NULL REFERENCES exercises(id),
  order_index INTEGER NOT NULL DEFAULT 0,
  notes       TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS program_sets (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  program_exercise_id INTEGER NOT NULL REFERENCES program_exercises(id) ON DELETE CASCADE,
  set_number          INTEGER NOT NULL DEFAULT 1,
  target_reps         INTEGER NOT NULL DEFAULT 0,
  target_weight       REAL    NOT NULL DEFAULT 0
);
`

// workoutImportKeyMigration marks a workout that came from an imported CSV with a hash of
// what the file said (format, date as written, title), so importing the same file again
// skips what is already there. NULL for every workout logged in the app, which the partial
// unique index leaves alone.
func workoutImportKeyMigration() {
	ensureColumn("workouts", "import_key", `ALTER TABLE workouts ADD COLUMN import_key TEXT`)
	ensureIndex("idx_workouts_import_key", `CREATE UNIQUE INDEX IF NOT EXISTS idx_workouts_import_key ON workouts(user_id, import_key) WHERE import_key IS NOT NULL`)
}

// workoutClientIDMigration lets a client name the workout it is saving, so a retry after a lost
// response finds the first save instead of making a second one. NULL for every workout saved
// without one (older clients, imports), which the partial unique index leaves alone.
func workoutClientIDMigration() {
	ensureColumn("workouts", "client_id", `ALTER TABLE workouts ADD COLUMN client_id TEXT`)
	ensureIndex("idx_workouts_client_id", `CREATE UNIQUE INDEX IF NOT EXISTS idx_workouts_client_id ON workouts(user_id, client_id) WHERE client_id IS NOT NULL`)
}

// programClientIDMigration lets the starter-plan request name the program it builds, so a retry
// after a lost response finds the first program instead of making a second. NULL for every
// program made any other way, which the partial unique index leaves alone.
func programClientIDMigration() {
	ensureColumn("programs", "client_id", `ALTER TABLE programs ADD COLUMN client_id TEXT`)
	ensureIndex("idx_programs_client_id", `CREATE UNIQUE INDEX IF NOT EXISTS idx_programs_client_id ON programs(user_id, client_id) WHERE client_id IS NOT NULL`)
}

// deletedWorkoutClientIDsMigration remembers the client_id of every workout a user deletes, so
// a phone that never heard the first save answered (and still holds the workout) cannot
// re-create it by retrying after the delete. Only the id is kept, nothing about the workout.
func deletedWorkoutClientIDsMigration() {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS deleted_workout_client_ids (
		user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		client_id  TEXT NOT NULL,
		deleted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY (user_id, client_id)
	)`); err != nil {
		log.Fatalf("deleted_workout_client_ids: %v", err)
	}
}

// logClientIDMigration lets a food or weight entry be saved twice without being stored twice: the
// phone makes a client_id when the user taps save, and a retry after a lost response finds the
// row it already made. deleted_log_client_ids is the workouts' tombstone table for both kinds,
// written whenever a client_id stops naming a live row.
func logClientIDMigration() {
	ensureColumn("food_logs", "client_id", `ALTER TABLE food_logs ADD COLUMN client_id TEXT`)
	ensureColumn("weight_logs", "client_id", `ALTER TABLE weight_logs ADD COLUMN client_id TEXT`)
	ensureIndex("idx_food_logs_client_id", `CREATE UNIQUE INDEX IF NOT EXISTS idx_food_logs_client_id ON food_logs(user_id, client_id) WHERE client_id IS NOT NULL`)
	ensureIndex("idx_weight_logs_client_id", `CREATE UNIQUE INDEX IF NOT EXISTS idx_weight_logs_client_id ON weight_logs(user_id, client_id) WHERE client_id IS NOT NULL`)
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS deleted_log_client_ids (
		user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		client_id  TEXT NOT NULL,
		deleted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY (user_id, client_id)
	)`); err != nil {
		log.Fatalf("deleted_log_client_ids: %v", err)
	}
}

// userConsentMigration records when an account agreed to the terms, set at registration on a
// server that advertises them. NULL for every account made without that step.
func userConsentMigration() {
	ensureColumn("users", "consent_at", `ALTER TABLE users ADD COLUMN consent_at DATETIME`)
}

// onboardingMigration adds what the first-run flow asks and when it was finished. onboarded_at
// is NULL for an account that has not been through it, which is what gates the app on it, so
// every account that exists when the column is added is stamped, and gets a settings row if it
// had none. That happens only on the boot that adds the column: a user made after it is NULL
// on purpose and must stay so, and a later boot must never stamp them. The column additions and
// the backfill share one transaction (SQLite DDL is transactional), so a crash in between
// leaves the old shape and the next boot redoes all of it, never just the backfill's absence.
func onboardingMigration() {
	tx, err := DB.Begin()
	if err != nil {
		log.Fatalf("onboarding migration: %v", err)
	}
	defer tx.Rollback()
	has := func(column string) bool {
		rows, err := tx.Query("PRAGMA table_info(user_settings)")
		if err != nil {
			log.Fatalf("onboarding migration: check user_settings.%s: %v", column, err)
		}
		defer rows.Close()
		for rows.Next() {
			var cid, notnull, pk int
			var name, typ string
			var dflt interface{}
			if err := rows.Scan(&cid, &name, &typ, &notnull, &dflt, &pk); err != nil {
				log.Fatalf("onboarding migration: scan user_settings.%s: %v", column, err)
			}
			if name == column {
				return true
			}
		}
		return false
	}
	added := false
	for _, c := range []struct{ name, sql string }{
		{"onboarded_at", `ALTER TABLE user_settings ADD COLUMN onboarded_at TEXT`},
		{"goal", `ALTER TABLE user_settings ADD COLUMN goal TEXT NOT NULL DEFAULT ''`},
		{"days_per_week", `ALTER TABLE user_settings ADD COLUMN days_per_week INTEGER NOT NULL DEFAULT 0`},
		{"experience", `ALTER TABLE user_settings ADD COLUMN experience TEXT NOT NULL DEFAULT ''`},
		{"equipment", `ALTER TABLE user_settings ADD COLUMN equipment TEXT NOT NULL DEFAULT '[]'`},
	} {
		if has(c.name) {
			continue
		}
		if _, err := tx.Exec(c.sql); err != nil {
			log.Fatalf("alter user_settings add %s: %v", c.name, err)
		}
		log.Printf("migration: added user_settings.%s", c.name)
		added = true
	}
	if added {
		const now = `strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`
		if _, err := tx.Exec(`INSERT INTO user_settings (user_id)
			SELECT id FROM users WHERE id NOT IN (SELECT user_id FROM user_settings)`); err != nil {
			log.Fatalf("onboarding backfill insert: %v", err)
		}
		if _, err := tx.Exec(`UPDATE user_settings SET onboarded_at = ` + now + ` WHERE onboarded_at IS NULL`); err != nil {
			log.Fatalf("onboarding backfill update: %v", err)
		}
	}
	if err := tx.Commit(); err != nil {
		log.Fatalf("onboarding migration commit: %v", err)
	}
}

// setsByExerciseIndexMigration indexes the two columns that lead from a workout to its sets.
// Without both, "last time" (and every history read) walks every account's sets to find one's.
func setsByExerciseIndexMigration() {
	ensureIndex("idx_workout_exercises_workout", `CREATE INDEX IF NOT EXISTS idx_workout_exercises_workout ON workout_exercises(workout_id)`)
	ensureIndex("idx_sets_workout_exercise", `CREATE INDEX IF NOT EXISTS idx_sets_workout_exercise ON sets(workout_exercise_id)`)
}

// programRowClientIDMigration lets the app name a program day or a program exercise it adds, so a
// retry after a lost response finds the row instead of adding another. NULL for every row made any
// other way. A removed row's id goes to deleted_log_client_ids, so a late retry cannot bring it back.
func programRowClientIDMigration() {
	ensureColumn("program_days", "client_id", `ALTER TABLE program_days ADD COLUMN client_id TEXT`)
	ensureColumn("program_exercises", "client_id", `ALTER TABLE program_exercises ADD COLUMN client_id TEXT`)
	ensureIndex("idx_program_days_client_id", `CREATE UNIQUE INDEX IF NOT EXISTS idx_program_days_client_id ON program_days(program_id, client_id) WHERE client_id IS NOT NULL`)
	ensureIndex("idx_program_exercises_client_id", `CREATE UNIQUE INDEX IF NOT EXISTS idx_program_exercises_client_id ON program_exercises(program_id, client_id) WHERE client_id IS NOT NULL`)
	ensureIndex("idx_program_sets_exercise", `CREATE INDEX IF NOT EXISTS idx_program_sets_exercise ON program_sets(program_exercise_id)`)
}

// usualFoodMigration gives a diary entry its own UTC offset, so "what is eaten at this hour" reads
// the time on the wall where it was eaten, and keeps foods written by hand. Rows logged before get
// the account zone's offset once, when the column is added; after that they never move.
func usualFoodMigration() {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS own_foods (
		id               INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		name             TEXT    NOT NULL,
		brand            TEXT    NOT NULL DEFAULT '',
		calories         REAL    NOT NULL DEFAULT 0,
		protein          REAL    NOT NULL DEFAULT 0,
		carbs            REAL    NOT NULL DEFAULT 0,
		fat              REAL    NOT NULL DEFAULT 0,
		fiber            REAL    NOT NULL DEFAULT 0,
		servings         REAL    NOT NULL DEFAULT 1,
		serving_size     TEXT    NOT NULL DEFAULT '',
		serving_quantity REAL    NOT NULL DEFAULT 0,
		serving_unit     TEXT    NOT NULL DEFAULT '',
		used_at          DATETIME NOT NULL,
		UNIQUE (user_id, name, brand)
	)`); err != nil {
		log.Fatalf("create own_foods: %v", err)
	}
	has, err := hasColumn("food_logs", "tz_offset_minutes")
	if err != nil {
		log.Fatalf("check food_logs.tz_offset_minutes: %v", err)
	}
	if has {
		return
	}
	// The column and its backfill commit together, so a crash in between redoes both.
	tx, err := DB.Begin()
	if err != nil {
		log.Fatalf("food offset migration: %v", err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`ALTER TABLE food_logs ADD COLUMN tz_offset_minutes INTEGER`); err != nil {
		log.Fatalf("alter food_logs add tz_offset_minutes: %v", err)
	}
	rows, err := tx.Query(`SELECT f.id, f.logged_at, s.timezone FROM food_logs f
		JOIN user_settings s ON s.user_id = f.user_id WHERE s.timezone <> 'UTC'`)
	if err != nil {
		log.Fatalf("food offset migration read: %v", err)
	}
	offsets := map[int64]int{}
	zones := map[string]*time.Location{}
	for rows.Next() {
		var id int64
		var at any
		var zone string
		if err := rows.Scan(&id, &at, &zone); err != nil {
			log.Fatalf("food offset migration scan: %v", err)
		}
		loc, ok := zones[zone]
		if !ok {
			if loc, err = time.LoadLocation(zone); err != nil {
				loc = time.UTC
			}
			zones[zone] = loc
		}
		if t, ok := scanStoredTime(at); ok {
			_, seconds := t.In(loc).Zone()
			offsets[id] = seconds / 60
		}
	}
	if err := rows.Err(); err != nil {
		log.Fatalf("food offset migration rows: %v", err)
	}
	rows.Close()
	for id, off := range offsets {
		if _, err := tx.Exec(`UPDATE food_logs SET tz_offset_minutes = ? WHERE id = ?`, off, id); err != nil {
			log.Fatalf("food offset backfill: %v", err)
		}
	}
	if err := tx.Commit(); err != nil {
		log.Fatalf("food offset migration commit: %v", err)
	}
}

// setClientIDMigration lets the app name a set it adds to a finished workout, as
// programRowClientIDMigration does for program rows.
func setClientIDMigration() {
	ensureColumn("sets", "client_id", `ALTER TABLE sets ADD COLUMN client_id TEXT`)
	ensureIndex("idx_sets_client_id", `CREATE UNIQUE INDEX IF NOT EXISTS idx_sets_client_id ON sets(workout_exercise_id, client_id) WHERE client_id IS NOT NULL`)
}

// devicePreferencesMigration adds the settings that follow the account between devices. Every
// existing row reads as before: plates never set (stored empty, read as the default set), food shown, full motion.
func devicePreferencesMigration() {
	ensureColumn("user_settings", "plates_lbs", `ALTER TABLE user_settings ADD COLUMN plates_lbs TEXT NOT NULL DEFAULT ''`)
	ensureColumn("user_settings", "plates_kg", `ALTER TABLE user_settings ADD COLUMN plates_kg TEXT NOT NULL DEFAULT ''`)
	ensureColumn("user_settings", "food_hidden", `ALTER TABLE user_settings ADD COLUMN food_hidden INTEGER NOT NULL DEFAULT 0`)
	ensureColumn("user_settings", "less_motion", `ALTER TABLE user_settings ADD COLUMN less_motion INTEGER NOT NULL DEFAULT 0`)
}

// programRemovalMigration lets a removed program day or exercise be given back: it is only marked,
// and cleared for good later (stores.purgeRemovedProgramRows). removed_with holds the rows that
// shared its superset, so a restore can join them again.
func programRemovalMigration() {
	ensureColumn("program_days", "removed_at", `ALTER TABLE program_days ADD COLUMN removed_at TEXT`)
	ensureColumn("program_exercises", "removed_at", `ALTER TABLE program_exercises ADD COLUMN removed_at TEXT`)
	ensureColumn("program_exercises", "removed_with", `ALTER TABLE program_exercises ADD COLUMN removed_with TEXT NOT NULL DEFAULT ''`)
}

// phoneSyncMigration holds what an account's phones send each other (package phonesync): one row for
// the state of the account's log, and its parcels. bytes, text and docs are the parcels' sums:
// squeezed, as text, and in documents.
func phoneSyncMigration() {
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS sync_logs (
		  user_id   INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		  epoch     TEXT    NOT NULL,
		  seq       INTEGER NOT NULL DEFAULT 0,
		  tidied    INTEGER NOT NULL DEFAULT 0,
		  bytes     INTEGER NOT NULL DEFAULT 0,
		  text      INTEGER NOT NULL DEFAULT 0,
		  docs      INTEGER NOT NULL DEFAULT 0,
		  last_push TEXT    NOT NULL DEFAULT ''
		);
		CREATE TABLE IF NOT EXISTS sync_parcels (
		  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		  seq     INTEGER NOT NULL,
		  docs    INTEGER NOT NULL,
		  size    INTEGER NOT NULL,
		  body    BLOB    NOT NULL,
		  PRIMARY KEY (user_id, seq)
		) WITHOUT ROWID`); err != nil {
		log.Fatalf("create sync tables: %v", err)
	}
}

// passwordResetMigration holds the codes that let somebody who lost their password set a new one. Only
// hashes of them; an account may have a few at a time.
func passwordResetMigration() {
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS reset_codes (
		  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		  code_hash  TEXT    NOT NULL,
		  expires_at INTEGER NOT NULL,
		  PRIMARY KEY (user_id, code_hash)
		) WITHOUT ROWID`); err != nil {
		log.Fatalf("create reset_codes: %v", err)
	}
}

// limitsMigration holds how much of a limit somebody has used (accounts.Limit): whole_at is the moment,
// in unix milliseconds, when they have all of it again. The row means nothing after that.
func limitsMigration() {
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS limits (
		  name     TEXT    PRIMARY KEY,
		  whole_at INTEGER NOT NULL
		) WITHOUT ROWID;
		CREATE INDEX IF NOT EXISTS idx_limits_whole_at ON limits(whole_at)`); err != nil {
		log.Fatalf("create limits: %v", err)
	}
}

// sessionMigration lets the refresh tokens of one sign-in be ended together: session is the jti of the
// first. A token from before is a session of its own (NULL).
func sessionMigration() {
	ensureColumn("refresh_tokens", "session", `ALTER TABLE refresh_tokens ADD COLUMN session TEXT`)
	ensureIndex("idx_refresh_tokens_session", `CREATE INDEX IF NOT EXISTS idx_refresh_tokens_session ON refresh_tokens(session)`)
}

// identityMigration holds which person at Apple or Google an account belongs to (accounts.Identity): one
// for each provider, and no person has two accounts.
func identityMigration() {
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS social_identities (
		  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		  provider TEXT    NOT NULL,
		  subject  TEXT    NOT NULL,
		  email    TEXT    NOT NULL,
		  added_at INTEGER NOT NULL,
		  PRIMARY KEY (user_id, provider),
		  UNIQUE (provider, subject)
		) WITHOUT ROWID`); err != nil {
		log.Fatalf("create social_identities: %v", err)
	}
}

// workoutExercisesIndexMigration indexes workout_exercises by exercise_id. Without it a read that
// starts from an exercise, and the foreign key check on deleting one, scan every account's rows.
func workoutExercisesIndexMigration() {
	ensureIndex("idx_workout_exercises_exercise", `CREATE INDEX IF NOT EXISTS idx_workout_exercises_exercise ON workout_exercises(exercise_id)`)
}

// firstWeightMigration holds who says what a set's weight is where the plan gave none
// (stores/first_weight.go): what the workouts wrote, the workouts that lifted the set, and whether a
// person took the weight away.
func firstWeightMigration() {
	ensureColumn("program_sets", "first_weight", `ALTER TABLE program_sets ADD COLUMN first_weight REAL`)
	ensureColumn("program_sets", "first_reps", `ALTER TABLE program_sets ADD COLUMN first_reps INTEGER`)
	ensureColumn("program_sets", "weight_cleared", `ALTER TABLE program_sets ADD COLUMN weight_cleared INTEGER NOT NULL DEFAULT 0`)
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS first_weight_links (
		  program_set_id INTEGER NOT NULL REFERENCES program_sets(id) ON DELETE CASCADE,
		  workout_id     INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
		  exercise_id    INTEGER NOT NULL,
		  nth            INTEGER NOT NULL,
		  pos            INTEGER NOT NULL,
		  PRIMARY KEY (program_set_id, workout_id)
		) WITHOUT ROWID;
		CREATE INDEX IF NOT EXISTS idx_first_weight_links_workout ON first_weight_links(workout_id)`); err != nil {
		log.Fatalf("create first_weight_links: %v", err)
	}
}

// goneIdentityMigration holds the identities of deleted accounts that are still to be removed where they
// are kept (accounts.Outside). No key to users: the account is gone.
func goneIdentityMigration() {
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS gone_identities (
		  user_id  INTEGER NOT NULL,
		  provider TEXT    NOT NULL,
		  subject  TEXT    NOT NULL,
		  PRIMARY KEY (provider, subject)
		) WITHOUT ROWID`); err != nil {
		log.Fatalf("create gone_identities: %v", err)
	}
}

// targetsChosenMigration records whether an account's food targets were chosen. A new account is handed
// numbers it did not choose, which the app does not show. Every account there is when the column comes
// has been shown its numbers and keeps them, one that never saved a setting (no row) included.
func targetsChosenMigration() {
	has, err := hasColumn("user_settings", "targets_chosen")
	if err != nil {
		log.Printf("migrations: check user_settings.targets_chosen: %v (skipping this boot)", err)
		return
	}
	if has {
		return
	}
	// One transaction: a column without the rows marked would not be gone over again.
	tx, err := DB.Begin()
	if err != nil {
		log.Fatalf("targets_chosen: %v", err)
	}
	defer tx.Rollback()
	for _, q := range []string{
		`ALTER TABLE user_settings ADD COLUMN targets_chosen INTEGER NOT NULL DEFAULT 0`,
		`UPDATE user_settings SET targets_chosen = 1`,
		`INSERT INTO user_settings (user_id, targets_chosen) SELECT id, 1 FROM users WHERE id NOT IN (SELECT user_id FROM user_settings)`,
	} {
		if _, err := tx.Exec(q); err != nil {
			log.Fatalf("targets_chosen: %v", err)
		}
	}
	if err := tx.Commit(); err != nil {
		log.Fatalf("targets_chosen commit: %v", err)
	}
	log.Printf("migration: added user_settings.targets_chosen")
}

// weightHiddenMigration adds the setting that takes weight off every screen. Every account there is
// when the column comes keeps showing weight; hiding it deletes nothing.
func weightHiddenMigration() {
	ensureColumn("user_settings", "weight_hidden", `ALTER TABLE user_settings ADD COLUMN weight_hidden INTEGER NOT NULL DEFAULT 0`)
}

// shopMigration holds an account's name at the payment company (accounts.Store.ShopID), and those of
// deleted accounts whose customer is still to be deleted there. The trigger notes it in the step that
// removes the account, whichever way that is. No key to users: the account is gone.
func shopMigration() {
	ensureColumn("users", "shop_id", `ALTER TABLE users ADD COLUMN shop_id TEXT`)
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS gone_customers (
		  shop_id TEXT PRIMARY KEY
		) WITHOUT ROWID;
		CREATE TRIGGER IF NOT EXISTS users_gone_customer AFTER DELETE ON users WHEN OLD.shop_id IS NOT NULL
		BEGIN
		  INSERT OR IGNORE INTO gone_customers (shop_id) VALUES (OLD.shop_id);
		END`); err != nil {
		log.Fatalf("create gone_customers: %v", err)
	}
}

// goneCustomerDatesMigration dates the note of a deleted account's customer: when the account went and
// when the payment company was last asked (accounts.ForgetAll), in Unix seconds.
func goneCustomerDatesMigration() {
	ensureColumn("gone_customers", "noted_at", `ALTER TABLE gone_customers ADD COLUMN noted_at INTEGER`)
	ensureColumn("gone_customers", "asked_at", `ALTER TABLE gone_customers ADD COLUMN asked_at INTEGER`)
}

// goneCustomerTriedMigration adds the last try, so the next round starts with the longest not tried.
// noted_at is the first ask that worked.
func goneCustomerTriedMigration() {
	ensureColumn("gone_customers", "tried_at", `ALTER TABLE gone_customers ADD COLUMN tried_at INTEGER`)
}

// programStarterMigration marks the programs that are a starter plan. Those made before are known: only
// POST /programs/starter and a restore have ever given a program a client_id, and a restore notes old_uid
// on what it adds. A starter plan that came by a restore is not known and stays unmarked. The column and
// the marks are written together, so that a server stopped in between does it again. It runs after
// uidMigration, which makes old_uid.
func programStarterMigration() {
	has, err := hasColumn("programs", "starter")
	if err != nil {
		log.Printf("migrations: check programs.starter: %v (skipping alter this boot)", err)
		return
	}
	if has {
		return
	}
	tx, err := DB.Begin()
	if err != nil {
		log.Fatalf("add programs.starter: %v", err)
	}
	defer tx.Rollback()
	for _, q := range []string{
		`ALTER TABLE programs ADD COLUMN starter INTEGER NOT NULL DEFAULT 0`,
		`UPDATE programs SET starter = 1 WHERE client_id IS NOT NULL AND old_uid IS NULL`,
	} {
		if _, err := tx.Exec(q); err != nil {
			log.Fatalf("add programs.starter: %v", err)
		}
	}
	if err := tx.Commit(); err != nil {
		log.Fatalf("add programs.starter: %v", err)
	}
	log.Println("migration: added programs.starter")
}

// coveredDaysMigration adds the days a workout stood for when it was made of several, as a JSON list of
// program_days ids. Empty for every workout until now: each stood for its own day.
func coveredDaysMigration() {
	ensureColumn("workouts", "covered_day_ids", `ALTER TABLE workouts ADD COLUMN covered_day_ids TEXT NOT NULL DEFAULT ''`)
}

// keptDocumentsMigration adds what Pro keeps with an account: documents stored unread.
func keptDocumentsMigration() {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS kept_documents (
		user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		uid       TEXT    NOT NULL,
		kind      TEXT    NOT NULL,
		day       TEXT,
		body      TEXT    NOT NULL,
		edited_at TEXT    NOT NULL,
		PRIMARY KEY (user_id, uid)
	)`); err != nil {
		log.Fatalf("add kept_documents: %v", err)
	}
}

// phonePhotosMigration adds the photos the phones of an account keep on it. body is last, so that
// reading a thumbnail does not walk the pages of the full photo.
func phonePhotosMigration() {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS phone_photos (
		user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		photo_id TEXT    NOT NULL,
		created  TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
		thumb    BLOB    NOT NULL,
		body     BLOB    NOT NULL,
		PRIMARY KEY (user_id, photo_id)
	)`); err != nil {
		log.Fatalf("add phone_photos: %v", err)
	}
}
