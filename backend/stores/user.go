package stores

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/models"
)

// UserStore owns all SQL for users and user_settings.
type UserStore struct {
	db     *sql.DB
	photos *PhotoFiles
	// keepGone holds the identities of a deleted account for accounts.Outside, see HoldGoneIdentities.
	keepGone bool
}

// HoldGoneIdentities makes Delete keep the identities of the account for the server to remove where they
// are kept beside this database. The server does it through accounts.Store; a command of the program that
// deletes calls this.
func (s *UserStore) HoldGoneIdentities() { s.keepGone = true }

func NewUserStore(db *sql.DB) *UserStore { return &UserStore{db: db} }

// isAdminExpr is the one definition of "is an admin": the flag, and never the demo
// account, whose password is published. The flag alone would be enough if nothing could ever
// set it on that row; this makes the answer not depend on that.
const isAdminExpr = `(is_admin = 1 AND email != '` + config.DemoEmail + `' COLLATE NOCASE)`

func (s *UserStore) GetMe(uid int64) (models.User, error) {
	var u models.User
	err := s.db.QueryRow(`SELECT id, email, `+isAdminExpr+`, created_at, updated_at FROM users WHERE id = ?`, uid).
		Scan(&u.ID, &u.Email, &u.IsAdmin, &u.CreatedAt, &u.UpdatedAt)
	return u, err
}

// IsAdmin reports whether the account may use the /admin routes. A missing account is
// not an admin and not an error, so a deleted account's lingering request just gets 403.
func (s *UserStore) IsAdmin(uid int64) (bool, error) {
	var ok bool
	err := s.db.QueryRow(`SELECT `+isAdminExpr+` FROM users WHERE id = ?`, uid).Scan(&ok)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return ok, err
}

// ErrAmbiguousEmail means an address matches several accounts that differ only in letter
// case, and none of them is spelled exactly as given.
var ErrAmbiguousEmail = errors.New("address matches several accounts")

// matchEmail is the one place an address becomes an account. NOCASE decides what "the
// same address" means (no Go code folds case, so Go and SQL cannot disagree): an exact
// spelling wins, otherwise a single match is used, and several matches with no exact one
// are ambiguous. It returns every spelling found alongside ErrAmbiguousEmail. All rows
// are read and closed before returning: the pool has one connection.
func (s *UserStore) matchEmail(email string) (models.User, []string, error) {
	rows, err := s.db.Query(
		`SELECT id, email, password_hash, token_version, `+isAdminExpr+`, created_at, updated_at
		 FROM users WHERE email = ? COLLATE NOCASE ORDER BY id`, email)
	if err != nil {
		return models.User{}, nil, err
	}
	var found []models.User
	for rows.Next() {
		var u models.User
		if err := rows.Scan(&u.ID, &u.Email, &u.Password, &u.TokenVersion, &u.IsAdmin, &u.CreatedAt, &u.UpdatedAt); err != nil {
			rows.Close()
			return models.User{}, nil, err
		}
		found = append(found, u)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return models.User{}, nil, err
	}
	for _, u := range found {
		if u.Email == email {
			return u, nil, nil
		}
	}
	switch len(found) {
	case 0:
		return models.User{}, nil, sql.ErrNoRows
	case 1:
		return found[0], nil, nil
	}
	spellings := make([]string, len(found))
	for i, u := range found {
		spellings[i] = u.Email
	}
	return models.User{}, spellings, ErrAmbiguousEmail
}

// GetByEmail loads a user incl. password_hash for login, matching the address
// case-insensitively. sql.ErrNoRows if absent, and also if it is ambiguous between
// case-variant accounts, so login answers both the same way.
func (s *UserStore) GetByEmail(email string) (models.User, error) {
	u, _, err := s.matchEmail(email)
	if errors.Is(err, ErrAmbiguousEmail) {
		return models.User{}, sql.ErrNoRows
	}
	return u, err
}

// GetByID is GetByEmail for an already-authenticated caller: it carries the hash, so
// the password-change handler can verify the current password without trusting the
// email in the token. sql.ErrNoRows if the account was deleted mid-session.
func (s *UserStore) GetByID(uid int64) (models.User, error) {
	var u models.User
	err := s.db.QueryRow(
		`SELECT id, email, password_hash, token_version, `+isAdminExpr+`, created_at, updated_at FROM users WHERE id = ?`, uid,
	).Scan(&u.ID, &u.Email, &u.Password, &u.TokenVersion, &u.IsAdmin, &u.CreatedAt, &u.UpdatedAt)
	return u, err
}

// TokenVersion returns the account's current token generation, or sql.ErrNoRows if the
// account is gone. Read on refresh and, by the auth middleware, on every authenticated
// request: it is a primary-key read, and it is what makes a deleted account or an ended
// session stop working at once rather than when its access token expires.
func (s *UserStore) TokenVersion(uid int64) (int, error) {
	var v int
	err := s.db.QueryRow(`SELECT token_version FROM users WHERE id = ?`, uid).Scan(&v)
	return v, err
}

// BumpTokenVersion ends every session the account has, access and refresh alike, by moving
// its token generation on. Used when a spent refresh token is replayed: the server cannot
// tell the owner from a thief, so it signs both out and lets the owner sign in again.
func (s *UserStore) BumpTokenVersion(uid int64) error {
	_, err := s.db.Exec(`UPDATE users SET token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, uid)
	return err
}

// ChangePassword swaps the hash and invalidates every token minted against the old one,
// returning the new token version so the caller can re-issue a pair for the device that
// made the change.
//
// The UPDATE is conditional on the hash the handler verified. Two concurrent changes
// would otherwise both pass verification against the same old hash and both write, so
// the loser's password would silently win while its user was told it had been set —
// and both would land on token_version+1 rather than +2, leaving the first change's
// tokens alive. Compare-and-set makes the loser fail loudly instead.
func (s *UserStore) ChangePassword(uid int64, oldHash, newHash string, keep accounts.Identity) (int, error) {
	if newHash == "" {
		return 0, accounts.ErrEmptyHash
	}
	v, err := inTx(s.db, func(tx *sql.Tx) (int64, error) {
		res, err := tx.Exec(
			`UPDATE users SET password_hash = ?, token_version = token_version + 1,
			                  updated_at = CURRENT_TIMESTAMP
			 WHERE id = ? AND password_hash = ?`, newHash, uid, oldHash)
		if err != nil {
			return 0, err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return 0, err
		}
		if n == 0 {
			return 0, accounts.ErrPasswordChanged
		}
		if err := dropUnconfirmedTx(tx, uid, keep); err != nil {
			return 0, err
		}
		var v int
		if err := tx.QueryRow(`SELECT token_version FROM users WHERE id = ?`, uid).Scan(&v); err != nil {
			return 0, err
		}
		return int64(v), nil
	})
	return int(v), err
}

const settingsColumns = `user_id, weight_unit, distance_unit, calorie_target, protein_target, carb_target, fat_target, timezone, display_name, onboarded_at, goal, days_per_week, experience, equipment, plates_lbs, plates_kg, food_hidden, weight_hidden, less_motion, targets_chosen`

const userSettingsSelect = `SELECT ` + settingsColumns + ` FROM user_settings`

type rowScanner interface{ Scan(dest ...any) error }

// scanSettings reads settingsColumns. Equipment is stored as a JSON array and comes back as a
// non-nil slice, so it never serialises as null.
func scanSettings(row rowScanner) (models.UserSettings, error) {
	var st models.UserSettings
	var equipment, lbs, kg string
	if err := row.Scan(&st.UserID, &st.WeightUnit, &st.DistanceUnit, &st.CalorieTarget, &st.ProteinTarget, &st.CarbTarget, &st.FatTarget,
		&st.Timezone, &st.DisplayName, &st.OnboardedAt, &st.Goal, &st.DaysPerWeek, &st.Experience, &equipment, &lbs, &kg, &st.FoodHidden, &st.WeightHidden, &st.LessMotion, &st.TargetsChosen); err != nil {
		return models.UserSettings{}, err
	}
	st.Equipment = []string{}
	if err := json.Unmarshal([]byte(equipment), &st.Equipment); err != nil || st.Equipment == nil {
		st.Equipment = []string{}
	}
	d := models.DefaultUserSettings(st.UserID)
	st.PlatesLbs, st.PlatesKg = readPlates(lbs, d.PlatesLbs), readPlates(kg, d.PlatesKg)
	st.DistanceUnit = models.ResolvedDistanceUnit(st.WeightUnit, st.DistanceUnit)
	return st, nil
}

// readPlates reads a stored plate set; an empty one (never set) is the default.
func readPlates(stored string, def models.PlateSet) models.PlateSet {
	var p models.PlateSet
	if stored == "" || json.Unmarshal([]byte(stored), &p) != nil || p.Sizes == nil {
		return def
	}
	return p
}

// storedPlates is a sent plate set as it is kept, largest first and each size once; nil when not sent.
func storedPlates(p *models.PlateSet) (*string, error) {
	if p == nil {
		return nil, nil
	}
	sizes := append([]float64{}, p.Sizes...)
	slices.Sort(sizes)
	slices.Reverse(sizes)
	b, err := json.Marshal(models.PlateSet{Bar: p.Bar, Sizes: slices.Compact(sizes)})
	str := string(b)
	return &str, err
}

// GetSettings returns the user's settings row, or sql.ErrNoRows if none (the
// controller owns the default fallback).
func (s *UserStore) GetSettings(uid int64) (models.UserSettings, error) {
	return scanSettings(s.db.QueryRow(userSettingsSelect+` WHERE user_id = ?`, uid))
}

// UpsertSettings applies a partial update and returns the merged row in a single
// atomic statement. For each field the nullable request value is COALESCEd over
// the default (on insert) or over the existing row (on conflict), so a partial PUT
// (e.g. weight-unit only) can never zero the fields it omitted (#37). Doing it in
// one INSERT…ON CONFLICT…RETURNING avoids a read-modify-write window where two
// concurrent partial updates could lose one another's change, and returns the
// stored row without a second SELECT. A nil pointer binds as SQL NULL; a non-nil
// pointer (incl. an explicit 0) binds as its value, so intentional zeros survive.
//
// onboarded_at is the exception to "the request carries the value": it is the server's
// clock, stamped only when onboarding_done is true, and never overwritten once set.
func (s *UserStore) UpsertSettings(uid int64, req models.UpdateSettingsRequest) (models.UserSettings, error) {
	return upsertSettings(s.db, uid, req)
}

// upsertSettings is UpsertSettings on a connection or inside a transaction.
func upsertSettings(q interface {
	QueryRow(string, ...any) *sql.Row
}, uid int64, req models.UpdateSettingsRequest) (models.UserSettings, error) {
	d := models.DefaultUserSettings(uid)
	var equipment *string
	if req.Equipment != nil {
		list := *req.Equipment
		if list == nil {
			list = []string{}
		}
		b, err := json.Marshal(list)
		if err != nil {
			return models.UserSettings{}, err
		}
		str := string(b)
		equipment = &str
	}
	var doneAt *string
	if req.OnboardingDone != nil && *req.OnboardingDone {
		now := time.Now().UTC().Format(time.RFC3339)
		doneAt = &now
	}
	// Saving any target is choosing, also the number already there.
	chosen := req.CalorieTarget != nil || req.ProteinTarget != nil || req.CarbTarget != nil || req.FatTarget != nil
	lbs, err := storedPlates(req.PlatesLbs)
	if err != nil {
		return models.UserSettings{}, err
	}
	kg, err := storedPlates(req.PlatesKg)
	if err != nil {
		return models.UserSettings{}, err
	}
	return scanSettings(q.QueryRow(
		`INSERT INTO user_settings (`+settingsColumns+`)
		 VALUES (?, COALESCE(?, ?), COALESCE(?, ?), COALESCE(?, ?), COALESCE(?, ?), COALESCE(?, ?), COALESCE(?, ?), COALESCE(?, ?), COALESCE(?, ?), ?, COALESCE(?, ?), COALESCE(?, ?), COALESCE(?, ?), COALESCE(?, ?), COALESCE(?, ''), COALESCE(?, ''), COALESCE(?, 0), COALESCE(?, 0), COALESCE(?, 0), ?)
		 ON CONFLICT(user_id) DO UPDATE SET
		   weight_unit    = COALESCE(?, user_settings.weight_unit),
		   distance_unit  = COALESCE(?, user_settings.distance_unit),
		   calorie_target = COALESCE(?, user_settings.calorie_target),
		   protein_target = COALESCE(?, user_settings.protein_target),
		   carb_target    = COALESCE(?, user_settings.carb_target),
		   fat_target     = COALESCE(?, user_settings.fat_target),
		   timezone       = COALESCE(?, user_settings.timezone),
		   display_name   = COALESCE(?, user_settings.display_name),
		   onboarded_at   = COALESCE(user_settings.onboarded_at, ?),
		   goal           = COALESCE(?, user_settings.goal),
		   days_per_week  = COALESCE(?, user_settings.days_per_week),
		   experience     = COALESCE(?, user_settings.experience),
		   equipment      = COALESCE(?, user_settings.equipment),
		   plates_lbs     = COALESCE(?, user_settings.plates_lbs),
		   plates_kg      = COALESCE(?, user_settings.plates_kg),
		   food_hidden    = COALESCE(?, user_settings.food_hidden),
		   weight_hidden  = COALESCE(?, user_settings.weight_hidden),
		   less_motion    = COALESCE(?, user_settings.less_motion),
		   targets_chosen = MAX(user_settings.targets_chosen, ?)
		 RETURNING `+settingsColumns,
		uid,
		req.WeightUnit, d.WeightUnit,
		req.DistanceUnit, "",
		req.CalorieTarget, d.CalorieTarget,
		req.ProteinTarget, d.ProteinTarget,
		req.CarbTarget, d.CarbTarget,
		req.FatTarget, d.FatTarget,
		req.Timezone, d.Timezone,
		req.DisplayName, d.DisplayName,
		doneAt,
		req.Goal, d.Goal,
		req.DaysPerWeek, d.DaysPerWeek,
		req.Experience, d.Experience,
		equipment, "[]",
		lbs, kg, req.FoodHidden, req.WeightHidden, req.LessMotion, chosen,
		req.WeightUnit, req.DistanceUnit, req.CalorieTarget, req.ProteinTarget, req.CarbTarget, req.FatTarget, req.Timezone, req.DisplayName,
		doneAt, req.Goal, req.DaysPerWeek, req.Experience, equipment, lbs, kg, req.FoodHidden, req.WeightHidden, req.LessMotion, chosen,
	))
}

// ErrRegistrationClosed means the instance is in first-user mode and the slot was
// taken — by the owner, or by whoever raced them to it.
var ErrRegistrationClosed = errors.New("registration is closed")

// Count returns the number of accounts. Drives first-user mode and the
// registration_open flag on /info.
func (s *UserStore) Count() (int, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&n)
	return n, err
}

// Create inserts a user and their default settings atomically (one transaction —
// fixes the previous non-transactional gap). A duplicate email surfaces as a
// UNIQUE violation for the controller to map to 409.
func (s *UserStore) Create(email, hash string, consentAt *time.Time, with ...accounts.Identity) (int64, error) {
	return inTx(s.db, func(tx *sql.Tx) (int64, error) {
		return createUserTx(tx, email, hash, consentAt, with)
	})
}

// CreateFirst is Create for first-user mode: it re-counts inside the transaction and
// refuses if anyone got there first. The controller's pre-check is only a fast reject —
// on a fresh public instance a scraper and the owner can both observe an empty table
// and both be allowed through, which is the exact race this mode exists to prevent.
func (s *UserStore) CreateFirst(email, hash string, consentAt *time.Time, with ...accounts.Identity) (int64, error) {
	return inTx(s.db, func(tx *sql.Tx) (int64, error) {
		var n int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&n); err != nil {
			return 0, err
		}
		if n > 0 {
			return 0, ErrRegistrationClosed
		}
		return createUserTx(tx, email, hash, consentAt, with)
	})
}

func createUserTx(tx *sql.Tx, email, hash string, consentAt *time.Time, with []accounts.Identity) (int64, error) {
	if err := emailTakenTx(tx, email, 0); err != nil {
		return 0, err
	}
	res, err := tx.Exec(`INSERT INTO users (email, password_hash, consent_at) VALUES (?, ?, ?)`, email, hash, consentAt)
	if err != nil {
		return 0, err
	}
	uid, _ := res.LastInsertId()
	if _, err := tx.Exec(`INSERT INTO user_settings (user_id) VALUES (?)`, uid); err != nil {
		return 0, err
	}
	// The first real account on an instance becomes its admin: the migration promotes one
	// that already exists, and this covers a fresh install (or one whose only account is the
	// demo user). Inside the transaction, so two simultaneous first registrations cannot both
	// see "no admin" and both promote — the pool has one connection and SQLite serialises
	// writers.
	if _, err := tx.Exec(`UPDATE users SET is_admin = 1
		WHERE id = ? AND email != ? COLLATE NOCASE
		  AND NOT EXISTS (SELECT 1 FROM users WHERE `+isAdminExpr+`)`, uid, config.DemoEmail); err != nil {
		return 0, err
	}
	for _, i := range with {
		if err := joinTx(tx, uid, i); err != nil {
			return 0, err
		}
	}
	return uid, nil
}

// emailTakenTx returns ErrEmailTaken when an account other than exceptID holds the
// address, ignoring letter case.
// The unique index cannot exist on an install that already holds case-variant accounts, so check here too.
func emailTakenTx(tx *sql.Tx, email string, exceptID int64) error {
	var taken int
	switch err := tx.QueryRow(`SELECT 1 FROM users WHERE email = ? COLLATE NOCASE AND id != ? LIMIT 1`, email, exceptID).Scan(&taken); {
	case err == nil:
		return accounts.ErrEmailTaken
	case !errors.Is(err, sql.ErrNoRows):
		return err
	}
	return nil
}

// ChangeEmail moves the account to a new address and returns the updated user. The
// check and the write share one transaction because the case-insensitive unique index
// is absent on installs that hold case-variant accounts. The UPDATE is conditional on
// the hash the handler verified, as in ChangePassword. It bumps token_version, as
// ChangePassword does, so every other session ends; the returned user carries the version
// for the handler to mint this device's replacement tokens at.
//
// A change of letter case alone bumps nothing. Sign-in is case-insensitive, so the identity
// did not change and there is nothing to contain; ending a phone's session over a
// capitalisation fix would be pure cost. The comparison is SQLite's NOCASE, the same rule
// that decides "same address" everywhere else, so no Go code folds case.
func (s *UserStore) ChangeEmail(uid int64, verifiedHash, email string) (models.User, error) {
	var u models.User
	_, err := inTx(s.db, func(tx *sql.Tx) (int64, error) {
		if err := emailTakenTx(tx, email, uid); err != nil {
			return 0, err
		}
		res, err := tx.Exec(
			`UPDATE users SET token_version = token_version + CASE WHEN email = ? COLLATE NOCASE THEN 0 ELSE 1 END,
			                  email = ?, updated_at = CURRENT_TIMESTAMP
			 WHERE id = ? AND password_hash = ?`, email, email, uid, verifiedHash)
		if err != nil {
			return 0, err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return 0, err
		}
		if n == 0 {
			return 0, accounts.ErrPasswordChanged
		}
		return 0, tx.QueryRow(`SELECT id, email, token_version, `+isAdminExpr+`, created_at, updated_at FROM users WHERE id = ?`, uid).
			Scan(&u.ID, &u.Email, &u.TokenVersion, &u.IsAdmin, &u.CreatedAt, &u.UpdatedAt)
	})
	return u, err
}

// ErrNoSuchUser means no account carries that address.
var ErrNoSuchUser = errors.New("no account with that email")

// ResetPassword is the operator's way in, for the account whose password is lost. Unlike
// ChangePassword there is no old hash to verify against — the whole point is that nobody
// knows it — so this is keyed on email and guarded only by having a shell on the server.
//
// It bumps token_version for the same reason the in-app change does, and here it matters
// more: an operator resetting a password may be doing it because someone else got in, and
// a new password is worthless while the intruder's refresh token still mints access
// tokens for the rest of its 30 days.
//
// It returns the address as stored, because the one passed in may differ from it in letter
// case and the operator should see which account was actually changed.
func (s *UserStore) ResetPassword(email, newHash string) (string, error) {
	if newHash == "" {
		return "", accounts.ErrEmptyHash
	}
	u, spellings, err := s.matchEmail(email)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNoSuchUser
	}
	if errors.Is(err, ErrAmbiguousEmail) {
		return "", fmt.Errorf("%w: %s", ErrAmbiguousEmail, strings.Join(spellings, ", "))
	}
	if err != nil {
		return "", err
	}
	err = inTxDo(s.db, func(tx *sql.Tx) error {
		if err := stored(tx.Exec(
			`UPDATE users SET password_hash = ?, token_version = token_version + 1,
			                  updated_at = CURRENT_TIMESTAMP
			 WHERE id = ?`, newHash, u.ID)); err != nil {
			return err
		}
		return dropUnconfirmedTx(tx, u.ID, accounts.Identity{})
	})
	if errors.Is(err, accounts.ErrNone) {
		return "", ErrNoSuchUser
	}
	if err != nil {
		return "", err
	}
	return u.Email, nil
}

// Delete removes the user; child rows go via ON DELETE CASCADE (foreign_keys=on). Their
// custom exercises have no foreign key to users, so they are removed in the same
// transaction once the cascade has cleared the rows that used them. One a surviving row
// still references is kept: exercise_id has no ON DELETE.
func (s *UserStore) Delete(uid int64) error {
	var photos []string
	err := inTxDo(s.db, func(tx *sql.Tx) error {
		if s.keepGone {
			if _, err := tx.Exec(`INSERT OR REPLACE INTO gone_identities (user_id, provider, subject)
				SELECT user_id, provider, subject FROM social_identities WHERE user_id = ?`, uid); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(`DELETE FROM users WHERE id = ?`, uid); err != nil {
			return err
		}
		var err error
		// After the cascade, which is what un-references the user's own exercises.
		if photos, err = deletableCustomPhotos(tx, uid); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM exercises WHERE owner_user_id = ?
			AND id NOT IN (SELECT exercise_id FROM workout_exercises)
			AND id NOT IN (SELECT exercise_id FROM program_exercises)`, uid)
		return err
	})
	if err == nil {
		s.photos.RemoveAll(photos)
	}
	return err
}

// ErrInexactEmail means an address matches an account only when letter case is ignored.
var ErrInexactEmail = errors.New("address matches only with different letter case")

// GetByExactEmail is the lookup for destructive operator commands, which must never
// resolve an address by folding case. It layers one check on matchEmail so NOCASE
// semantics stay in one place. When no account is spelled exactly as given but some match
// ignoring case, it returns ErrInexactEmail with every stored spelling.
func (s *UserStore) GetByExactEmail(email string) (models.User, []string, error) {
	u, spellings, err := s.matchEmail(email)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return models.User{}, nil, ErrNoSuchUser
	case errors.Is(err, ErrAmbiguousEmail):
		return models.User{}, spellings, ErrInexactEmail
	case err != nil:
		return models.User{}, nil, err
	case u.Email != email:
		return models.User{}, []string{u.Email}, ErrInexactEmail
	}
	return u, nil, nil
}

// AccountData is how much an account holds, for showing an operator what a delete takes.
type AccountData struct {
	Workouts, Sets, FoodLogs, WeightLogs, Programs, SavedFoods, OwnFoods, ActiveSessions, CustomExercises, SyncParcels int
}

// CountData counts the rows Delete will cascade through for one account. It mirrors the
// user-owned tables in the schema; a test pins that mirror against the foreign keys.
// user_settings is not counted: every account has exactly one.
func (s *UserStore) CountData(uid int64) (AccountData, error) {
	var d AccountData
	err := s.db.QueryRow(`SELECT
		(SELECT COUNT(*) FROM workouts WHERE user_id = ?),
		(SELECT COUNT(*) FROM sets st
			JOIN workout_exercises we ON we.id = st.workout_exercise_id
			JOIN workouts w ON w.id = we.workout_id WHERE w.user_id = ?),
		(SELECT COUNT(*) FROM food_logs WHERE user_id = ?),
		(SELECT COUNT(*) FROM weight_logs WHERE user_id = ?),
		(SELECT COUNT(*) FROM programs WHERE user_id = ?),
		(SELECT COUNT(*) FROM saved_foods WHERE user_id = ?),
		(SELECT COUNT(*) FROM own_foods WHERE user_id = ?),
		(SELECT COUNT(*) FROM active_sessions WHERE user_id = ?),
		(SELECT COUNT(*) FROM exercises WHERE owner_user_id = ?),
		(SELECT COUNT(*) FROM sync_parcels WHERE user_id = ?)`,
		uid, uid, uid, uid, uid, uid, uid, uid, uid, uid).
		Scan(&d.Workouts, &d.Sets, &d.FoodLogs, &d.WeightLogs, &d.Programs, &d.SavedFoods, &d.OwnFoods, &d.ActiveSessions, &d.CustomExercises, &d.SyncParcels)
	return d, err
}
