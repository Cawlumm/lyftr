package stores

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/oedb"
	"github.com/Cawlumm/lyftr-backend/utils"
)

// ExerciseStore owns all SQL for the (global, read-only) exercises catalog: the
// local copy of oedb's static snapshot, the scheduled sync that fills it, and the admin
// sync endpoint.
type ExerciseStore struct {
	db     *sql.DB
	photos *PhotoFiles
	// snapshot is where a catalog pass reads from. Nil means no catalog is configured.
	snapshot *oedb.Snapshot
	// syncing is held for the length of a catalog pass, so the daily timer and the
	// admin endpoint can never run two imports against the one SQLite connection.
	syncing atomic.Bool
	// status is how recent passes went. syncing above stays the one running flag.
	statusMu sync.Mutex
	status   models.ExerciseCacheStatus
}

func NewExerciseStore(db *sql.DB) *ExerciseStore {
	return &ExerciseStore{db: db}
}

// ExerciseFilter holds the optional list filters (empty string = no filter).
type ExerciseFilter struct {
	Query, MuscleGroup, Category, Equipment string
	// Locale is the reader's language. Empty and malformed values mean English.
	Locale string
	Limit  int
	// Page is 1-based; zero and one both mean the first page. Paging is what lets
	// the pickers stop downloading the catalog to filter it in the browser.
	Page int
	// UserID is the caller. Mine narrows the list to their own non-archived custom
	// exercises; without it a list is the catalog alone.
	UserID int64
	Mine   bool
	// Yours narrows to what the caller has logged or made, the last logged first. Mine wins over it.
	Yours bool
}

// offset converts the 1-based page into a SQL offset.
func (f ExerciseFilter) offset() int {
	if f.Page < 2 {
		return 0
	}
	return (f.Page - 1) * f.Limit
}

const defaultLocale = "en"

// NormalizeLocale is the one spelling of a locale: language lowercase, everything
// after the first '-' uppercase, as oedb's normalizeLocale writes it, because the
// rows stored here carry oedb's spelling. Empty or malformed input is English, the
// documented meaning of "no usable locale" rather than an error.
func NormalizeLocale(raw string) string {
	raw = strings.TrimSpace(raw)
	if len(raw) > 35 {
		return defaultLocale
	}
	subtags := strings.Split(raw, "-")
	for i, tag := range subtags {
		if tag == "" {
			return defaultLocale
		}
		for j := 0; j < len(tag); j++ {
			c := tag[j]
			isLetter := c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z'
			if !isLetter && (i == 0 || c < '0' || c > '9') {
				return defaultLocale
			}
		}
	}
	if n := len(subtags[0]); n < 2 || n > 8 {
		return defaultLocale
	}
	subtags[0] = strings.ToLower(subtags[0])
	for i := 1; i < len(subtags); i++ {
		subtags[i] = strings.ToUpper(subtags[i])
	}
	return strings.Join(subtags, "-")
}

// BaseLanguage is the language subtag of a normalized locale: es for es-MX.
func BaseLanguage(locale string) string {
	if i := strings.IndexByte(locale, '-'); i > 0 {
		return locale[:i]
	}
	return locale
}

// Which text an exercise shows is decided here and nowhere else: the reader's
// locale, then its base language, then the English base row, field by field. Every
// read that returns exercise text joins through translationJoin and selects
// localizedName / localizedDescription / localizedInstructions.
const (
	localizedName = `COALESCE(NULLIF(tr.name, ''), e.name)`
	// The English name, sent only where the reader is shown another: what a lift is drawn as is read
	// from it. Empty when the name sent is the English one.
	catalogName          = `CASE WHEN tr.name <> '' AND tr.name <> e.name THEN e.name ELSE '' END`
	localizedDescription = `COALESCE(NULLIF(tr.description, ''), e.description)`
	// The translated list wins only when the translation has steps; '[]' is its "not served".
	localizedInstructions = `COALESCE(NULLIF(tr.instructions, '[]'), e.instructions)`
)

// translationJoin returns a LEFT JOIN, aliased tr, onto the single best translation
// row for each exercise e. English reads join nothing: the base row is English.
func translationJoin(locale string) (string, []any) {
	l := NormalizeLocale(locale)
	if l == defaultLocale {
		// An id no row has, looked up by key. A condition that is only false (1 = 0) makes SQLite
		// read every translation again for each exercise.
		return ` LEFT JOIN exercise_translations tr ON tr.id = 0`, nil
	}
	return ` LEFT JOIN exercise_translations tr ON tr.id = (
		SELECT t.id FROM exercise_translations t
		WHERE t.exercise_id = e.id AND t.locale IN (?, ?)
		ORDER BY t.locale = ? DESC LIMIT 1)`, []any{l, BaseLanguage(l), l}
}

// exerciseUID is models.Exercise.UID, over an exercises row aliased e.
const exerciseUID = `COALESCE(e.oedb_id, e.custom_uuid, '')`

// exerciseSelect reads an exercise as userID sees it: userID's tracking-type override, if any,
// decides the type (0 sees none).
func exerciseSelect(locale string, userID int64) (string, []any) {
	join, args := translationJoin(locale)
	trackCols, trackJoin := ResolvedTrackingTypeSQL("?")
	return `SELECT e.id, ` + localizedName + `, ` + catalogName + `, e.muscle_group, e.secondary_muscles, e.category, e.equipment, ` +
		localizedDescription + `, ` + localizedInstructions + `, e.image_url, e.image_url_end, e.owner_user_id IS NOT NULL, e.archived_at IS NOT NULL, e.merged_into_id, COALESCE(e.photo_id, ''), ` + exerciseUID + `, ` +
		trackCols + ` FROM exercises e` + join + trackJoin, append(args, userID)
}

type scanner interface{ Scan(dest ...any) error }

func scanExercise(row scanner, e *models.Exercise) error {
	var secondaryRaw, instructionsRaw string
	var merged sql.NullInt64
	if err := row.Scan(&e.ID, &e.Name, &e.CatalogName, &e.MuscleGroup, &secondaryRaw, &e.Category, &e.Equipment, &e.Description, &instructionsRaw, &e.ImageURL, &e.ImageURLEnd,
		&e.IsCustom, &e.Archived, &merged, &e.PhotoID, &e.UID, &e.TrackingType, &e.TrackingTypeOverridden); err != nil {
		return err
	}
	if merged.Valid {
		e.MergedIntoID = &merged.Int64
	}
	json.Unmarshal([]byte(secondaryRaw), &e.SecondaryMuscles)
	if e.SecondaryMuscles == nil {
		e.SecondaryMuscles = []string{}
	}
	json.Unmarshal([]byte(instructionsRaw), &e.Instructions)
	if e.Instructions == nil {
		e.Instructions = []string{}
	}
	return nil
}

// searchRank is the one place a search is ordered by relevance (three ? = the query): exact
// name, then name starts with it, then a word in the name starts with it, then the rest;
// callers sort by name within a tier. Only a space counts as a word boundary, so "Push-up" is
// not found by "up" in tier 2. The clients render the server's order as it comes.
const searchRank = `CASE WHEN fold(` + localizedName + `) = ? THEN 0
		WHEN instr(fold(` + localizedName + `), ?) = 1 THEN 1
		WHEN instr(fold(` + localizedName + `), ' ' || ?) > 0 THEN 2
		ELSE 3 END`

func (s *ExerciseStore) List(f ExerciseFilter) ([]models.Exercise, error) {
	locale := NormalizeLocale(f.Locale)
	f.Query = strings.TrimSpace(f.Query)
	sel, args := exerciseSelect(locale, f.UserID)
	q := sel + ` WHERE e.upstream_missing_at IS NULL`
	if f.Mine {
		q += " AND e.owner_user_id = ? AND e.archived_at IS NULL"
		args = append(args, f.UserID)
	} else if f.Yours {
		// A row the catalog stopped listing stays for whoever has history on it.
		// What was logged, and when last, is read once for the whole list, not once per exercise.
		q = sel + ` LEFT JOIN (SELECT we.exercise_id, MAX(substr(w.started_at, 1, 19)) AS last_at
			FROM workouts w JOIN workout_exercises we ON we.workout_id = w.id
			WHERE w.user_id = ? GROUP BY we.exercise_id) done ON done.exercise_id = e.id
			WHERE (done.exercise_id IS NOT NULL
			OR (e.owner_user_id = ? AND e.archived_at IS NULL))
			AND (e.owner_user_id IS NULL OR (e.owner_user_id = ? AND e.archived_at IS NULL))`
		args = append(args, f.UserID, f.UserID, f.UserID)
	} else {
		q += " AND e.owner_user_id IS NULL"
	}
	if f.Query != "" {
		query := strings.ToLower(f.Query)
		q += ` AND (instr(fold(e.name), ?) > 0 OR EXISTS (SELECT 1 FROM exercise_translations t WHERE t.exercise_id = e.id AND t.locale IN (?, ?) AND instr(fold(t.name), ?) > 0))`
		args = append(args, query, locale, BaseLanguage(locale), query)
	}
	if f.MuscleGroup != "" {
		// A comma-separated list is a body part: any of its muscles.
		muscles := strings.Split(f.MuscleGroup, ",")
		q += " AND e.muscle_group IN (?" + strings.Repeat(",?", len(muscles)-1) + ")"
		for _, m := range muscles {
			args = append(args, strings.TrimSpace(m))
		}
	}
	if f.Category != "" {
		q += " AND e.category = ?"
		args = append(args, f.Category)
	}
	if f.Equipment != "" {
		q += " AND e.equipment = ?"
		args = append(args, f.Equipment)
	}
	order := localizedName + ", e.id"
	if f.Query != "" {
		order = searchRank + ", " + localizedName + ", e.id"
		folded := strings.ToLower(f.Query)
		args = append(args, folded, folded, folded)
	} else if f.Yours && !f.Mine {
		order = `done.last_at DESC, ` + order
	}
	q += " ORDER BY " + order + " LIMIT ? OFFSET ?"
	args = append(args, f.Limit, f.offset())

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	exercises := []models.Exercise{}
	for rows.Next() {
		var e models.Exercise
		if err := scanExercise(rows, &e); err != nil {
			return nil, err
		}
		exercises = append(exercises, e)
	}
	return exercises, rows.Err()
}

// Get returns one exercise, or sql.ErrNoRows if not found or if it is another user's
// custom exercise.
func (s *ExerciseStore) Get(id int64, locale string, userID int64) (models.Exercise, error) {
	var e models.Exercise
	sel, args := exerciseSelect(locale, userID)
	if err := scanExercise(s.db.QueryRow(sel+` WHERE e.id = ? AND (e.owner_user_id IS NULL OR e.owner_user_id = ?)`, append(args, id, userID)...), &e); err != nil {
		return models.Exercise{}, err
	}
	return e, nil
}

func (s *ExerciseStore) Count() (int, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM exercises WHERE owner_user_id IS NULL`).Scan(&n)
	return n, err
}

// Materialize records upstream catalog rows in the local exercises table and
// returns them as Lyftr exercises, each carrying its local integer id.
//
// workout_exercises and program_exercises FK into exercises(id) with no cascade,
// so an exercise a user can see in the picker must already exist locally by the
// time they add it to a workout — otherwise the insert fails, or worse, succeeds
// against an id that means something else. The catalog pass records every row here
// before any reader can see it.
//
// Rows are matched by oedb_id first and name second. The order matters: name is
// the only key legacy rows have (they predate oedb entirely and were seeded from
// free-exercise-db), while oedb_id is the only key that survives an upstream
// rename. Trying oedb_id first means a renamed exercise updates the row it
// already owns instead of inserting a duplicate under the new name.
//
// The base row is English and stays English. Each field oedb served in English
// goes into it; each field served in another language goes into that locale's
// exercise_translations row instead, so one user's Spanish search never rewrites
// what an English reader sees. locale is the language that was asked for, and the
// language the returned rows are shown in.
//
// Name matching only adopts a row that no upstream id owns yet, or whose upstream
// exercise has since been removed (an upstream replaced_by link: the history follows the
// exercise that replaced it). An upstream
// exercise whose name is already owned by another id, or that arrives translated
// with no English row to attach to, is skipped and left out of the result, because oedb names are not unique and re-pointing the row would re-point
// every workout that references it.
func (s *ExerciseStore) Materialize(items []oedb.Exercise, imageBase, locale string) ([]models.Exercise, error) {
	if len(items) == 0 {
		return []models.Exercise{}, nil
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	locale = NormalizeLocale(locale)
	sel, selArgs := exerciseSelect(locale, 0)

	byOedbID, err := tx.Prepare(`
		UPDATE exercises SET
		  name = COALESCE(?, name), muscle_group = ?, secondary_muscles = ?, category = ?,
		  equipment = ?, description = COALESCE(?, description), instructions = COALESCE(?, instructions),
		  image_url = ?, image_url_end = ?, slug = ?, tracking_type = ?,
		  upstream_missing_at = NULL
		WHERE oedb_id = ?`)
	if err != nil {
		return nil, err
	}
	defer byOedbID.Close()

	byName, err := tx.Prepare(`
		INSERT INTO exercises (name, muscle_group, secondary_muscles, category, equipment, description, instructions, image_url, image_url_end, oedb_id, slug, tracking_type)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(name) WHERE owner_user_id IS NULL DO UPDATE SET
		  muscle_group      = excluded.muscle_group,
		  secondary_muscles = excluded.secondary_muscles,
		  category          = excluded.category,
		  equipment         = excluded.equipment,
		  description       = COALESCE(?, description),
		  instructions      = COALESCE(?, instructions),
		  image_url         = excluded.image_url,
		  image_url_end     = excluded.image_url_end,
		  oedb_id           = excluded.oedb_id,
		  slug              = excluded.slug,
		  tracking_type     = excluded.tracking_type,
		  upstream_missing_at = NULL
		WHERE exercises.oedb_id IS NULL OR exercises.upstream_missing_at IS NOT NULL`)
	if err != nil {
		return nil, err
	}
	defer byName.Close()

	out := make([]models.Exercise, 0, len(items))
	for _, it := range items {
		secondary := it.SecondaryMuscles
		if secondary == nil {
			secondary = []string{}
		}
		secondaryJSON, err := json.Marshal(secondary)
		if err != nil {
			return nil, err
		}

		name, desc := it.Name(), it.Description()
		nameEN := servedInEnglish(it.Translation.NameLocale)
		descEN := servedInEnglish(it.Translation.InstructionsLocale)
		// nil leaves the base column alone: a field served in another language is
		// not the English text this column holds.
		stepsJSON, err := json.Marshal(it.Steps())
		if err != nil {
			return nil, err
		}
		var nameEnglish, descEnglish, stepsEnglish any
		if nameEN {
			nameEnglish = name
		}
		if descEN {
			descEnglish = desc
			stepsEnglish = string(stepsJSON)
		}

		tracking := DefaultTrackingType(it.Category, it.Slug)
		args := []any{
			nameEnglish, it.MuscleGroup, string(secondaryJSON), it.Category,
			it.Equipment, descEnglish, stepsEnglish, it.ImageURL(imageBase), it.ImageEndURL(imageBase), it.Slug, tracking, it.ID,
		}
		res, err := byOedbID.Exec(args...)
		if utils.IsUniqueViolation(err) {
			// Moving the name would mean merging two rows that workouts point at.
			holderID, holderOedb, herr := nameHolder(tx, name)
			if herr != nil {
				return nil, herr
			}
			log.Printf("exercises: upstream %s renamed to %q, already held by local exercise %d (oedb_id %q); keeping its current name", it.ID, name, holderID, holderOedb)
			args[0] = nil
			res, err = byOedbID.Exec(args...)
		}
		if err != nil {
			return nil, err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return nil, err
		}
		if n == 0 {
			if !nameEN {
				// No English row to hang the translation on, and none to invent: either
				// the English read skipped this exercise (its name is held by another
				// id) or oedb did not return it. Leave it out; the rest of the batch stands.
				log.Printf("exercises: skipping upstream %s: no English base row for its %q translation", it.ID, locale)
				continue
			}
			baseDesc, baseSteps := "", "[]"
			if descEN {
				baseDesc, baseSteps = desc, string(stepsJSON)
			}
			nameRes, err := byName.Exec(
				name, it.MuscleGroup, string(secondaryJSON), it.Category,
				it.Equipment, baseDesc, baseSteps, it.ImageURL(imageBase), it.ImageEndURL(imageBase), it.ID, it.Slug, tracking,
				descEnglish, stepsEnglish,
			)
			if err != nil {
				return nil, err
			}
			adopted, err := nameRes.RowsAffected()
			if err != nil {
				return nil, err
			}
			if adopted == 0 {
				holderID, holderOedb, herr := nameHolder(tx, name)
				if herr != nil {
					return nil, herr
				}
				log.Printf("exercises: skipping upstream %s %q: name already held by local exercise %d (oedb_id %q)", it.ID, name, holderID, holderOedb)
				continue
			}
		}

		if locale != defaultLocale {
			if err := replaceTranslation(tx, it, locale, nameEN, descEN); err != nil {
				return nil, err
			}
		}

		var e models.Exercise
		row := tx.QueryRow(sel+` WHERE e.oedb_id = ?`, append(append([]any{}, selArgs...), it.ID)...)
		if err := scanExercise(row, &e); err != nil {
			return nil, err
		}
		out = append(out, e)
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return out, nil
}

// nameHolder reports which local row holds name, for the log line when an upstream exercise cannot take it.
func nameHolder(tx *sql.Tx, name string) (id int64, oedbID string, err error) {
	err = tx.QueryRow(`SELECT id, COALESCE(oedb_id, '') FROM exercises WHERE name = ? AND owner_user_id IS NULL`, name).Scan(&id, &oedbID)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, "", nil
	}
	return
}

// servedInEnglish reports whether a field oedb served is the English text. An empty
// locale is an oedb that predates name_locale, which only ever served English.
func servedInEnglish(served string) bool { return NormalizeLocale(served) == defaultLocale }

// replaceTranslation records what oedb served for the requested locale. It drops
// the rows for the requested locale and its base language first, so a translation
// upstream has since dropped (a new revision does that) stops being shown, then
// writes one row if any field really was served in another language. A field that
// fell back to English is stored empty so the read falls through to the base row.
func replaceTranslation(tx *sql.Tx, it oedb.Exercise, locale string, nameEN, descEN bool) error {
	var exerciseID int64
	if err := tx.QueryRow(`SELECT id FROM exercises WHERE oedb_id = ?`, it.ID).Scan(&exerciseID); err != nil {
		return err
	}
	if _, err := tx.Exec(
		`DELETE FROM exercise_translations WHERE exercise_id = ? AND locale IN (?, ?)`,
		exerciseID, locale, BaseLanguage(locale),
	); err != nil {
		return err
	}
	if nameEN && descEN {
		return nil
	}

	served, name, desc, steps, origin := NormalizeLocale(it.Translation.NameLocale), "", "", "[]", "human"
	if nameEN {
		served = NormalizeLocale(it.Translation.InstructionsLocale)
	} else {
		name = it.Name()
		if it.Translation.NameMachineOrigin {
			origin = "machine"
		}
	}
	if !descEN {
		desc = it.Description()
		raw, err := json.Marshal(it.Steps())
		if err != nil {
			return err
		}
		steps = string(raw)
		if it.Translation.InstructionsMachineOrigin {
			origin = "machine"
		}
	}
	_, err := tx.Exec(
		`INSERT INTO exercise_translations (exercise_id, locale, name, description, instructions, origin)
		 VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT(exercise_id, locale) DO UPDATE SET
		   name = excluded.name, description = excluded.description,
		   instructions = excluded.instructions, origin = excluded.origin`,
		exerciseID, served, name, desc, steps, origin,
	)
	return err
}

// UseSnapshot points the catalog pass at oedb's static snapshot. With none the store
// answers from the local table alone, which is also what every request does once a pass
// has filled it: nothing in Lyftr needs the network to work.
func (s *ExerciseStore) UseSnapshot(sn *oedb.Snapshot) { s.snapshot = sn }

// Search answers an exercise query from the local table, which the catalog pass fills.
func (s *ExerciseStore) Search(_ context.Context, f ExerciseFilter) ([]models.Exercise, error) {
	return s.List(f)
}

// ErrNoCatalog is returned by the cache-management operations on an instance with
// no upstream configured.
var ErrNoCatalog = errors.New("This server has no exercise catalog configured.")

// ErrCatalogUnreachable marks a refresh that failed reading the upstream catalog, so a
// caller can tell an oedb outage from a local database failure.
var ErrCatalogUnreachable = errors.New("exercise catalog unreachable")

// ErrSyncRunning is returned when a catalog pass is already in progress.
var ErrSyncRunning = errors.New("exercise sync already running")

// ErrCatalogShrank marks an English export that lists under half of the visible held
// exercises. It is indistinguishable from a truncated read, so the scheduled pass refuses it;
// an operator who knows the removal is real accepts it with a confirmed sync.
var ErrCatalogShrank = errors.New("exercise catalog shrank")

// CacheStatus reports how many catalog rows this instance currently holds and how the
// sync passes are going.
//
// After the first scheduled pass the table holds the whole catalog plus any legacy
// rows; before it, only what reads have had reason to record. A fresh install reports
// zero and is fully functional.
func (s *ExerciseStore) CacheStatus() (models.ExerciseCacheStatus, error) {
	n, err := s.Count()
	if err != nil {
		return models.ExerciseCacheStatus{}, err
	}
	// Flag first: recordPass runs before it is released, so a reader that sees it down
	// is guaranteed to read the finished pass's outcome below.
	syncing := s.syncing.Load()
	s.statusMu.Lock()
	st := s.status
	s.statusMu.Unlock()
	st.Count = n
	st.Syncing = syncing
	st.LastFailed = st.LastFailure != nil
	return st, nil
}

// RefreshCached is the scheduled catalog pass run on demand: it imports every upstream
// exercise in English and re-reads every held one in each other language. The int is
// the number of exercises the English pass recorded. The pass outlives ctx: a caller that
// gives up (a proxy timing out at 60s) must not abort a half-written import and record a
// false "unreachable".
func (s *ExerciseStore) RefreshCached(ctx context.Context) (int, error) {
	return s.syncCatalog(context.WithoutCancel(ctx))
}

// RefreshCachedConfirmed is RefreshCached for an operator who has checked that the upstream
// catalog really did lose most of its exercises: this one pass accepts a shrunken export
// instead of failing with ErrCatalogShrank. An empty export is still refused.
func (s *ExerciseStore) RefreshCachedConfirmed(ctx context.Context) (int, error) {
	return s.syncCatalogWith(context.WithoutCancel(ctx), true)
}

// refreshFrom brings one language up to date from a validated snapshot. English imports
// every exercise the English file lists; any other language only adds translations to rows
// already held and visible: it never inserts a row or un-hides one the English file
// stopped listing.
func (s *ExerciseStore) refreshFrom(locale string, acceptShrink bool, snap *snapshotPass) (int, error) {
	if servedInEnglish(locale) {
		return s.importEnglish(snap.items(locale), snap.URL, acceptShrink)
	}
	held, err := s.cachedOedbIDs()
	if err != nil {
		return 0, err
	}
	var items []oedb.Exercise
	for _, it := range snap.items(locale) {
		if held[it.ID] {
			items = append(items, it)
		}
	}
	return s.materializeChunks(items, snap.URL, locale)
}

// importEnglish writes the complete English catalog, then hides held rows it no longer lists.
func (s *ExerciseStore) importEnglish(items []oedb.Exercise, imageBase string, acceptShrink bool) (int, error) {
	done, err := s.materializeChunks(items, imageBase, defaultLocale)
	if err != nil {
		return done, err
	}
	// Only after the whole export imported: a half-read export must not hide anything.
	if err := s.markUpstreamMissing(items, acceptShrink); err != nil {
		return done, err
	}
	return done, nil
}

// materializeChunkSize is how many rows one transaction records, so a pass never holds the
// single connection for long.
const materializeChunkSize = 100

// materializeChunks records items materializeChunkSize at a time. Relative image URLs
// resolve against imageBase, the snapshot base the items were read from.
func (s *ExerciseStore) materializeChunks(items []oedb.Exercise, imageBase, locale string) (int, error) {
	done := 0
	for start := 0; start < len(items); start += materializeChunkSize {
		out, err := s.Materialize(items[start:min(start+materializeChunkSize, len(items))], imageBase, locale)
		if err != nil {
			return done, err
		}
		done += len(out)
	}
	return done, nil
}

func (s *ExerciseStore) cachedOedbIDs() (map[string]bool, error) {
	rows, err := s.db.Query(`SELECT oedb_id FROM exercises WHERE oedb_id IS NOT NULL AND oedb_id != '' AND upstream_missing_at IS NULL`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	held := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		held[id] = true
	}
	return held, rows.Err()
}

// markUpstreamMissing hides every held upstream row the complete English export no longer
// lists. oedb has no deletion log, so absence from a whole export is the only signal, and
// a truncated export looks exactly like a mass removal: when the export holds under half
// as many exercises as the visible held rows, nothing is marked and the pass fails with
// ErrCatalogShrank so it is retried rather than trusted, unless acceptShrink says an
// operator confirmed the removal. An empty export is never accepted.
// Rows are never deleted, because workout_exercises and
// program_exercises reference them with no cascade. One statement in one transaction, so
// the write lock is held for a single scan of the table.
func (s *ExerciseStore) markUpstreamMissing(items []oedb.Exercise, acceptShrink bool) error {
	ids := make([]string, len(items))
	for i, it := range items {
		ids[i] = it.ID
	}
	idsJSON, err := json.Marshal(ids)
	if err != nil {
		return err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var held int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM exercises WHERE oedb_id IS NOT NULL AND oedb_id != '' AND upstream_missing_at IS NULL`).Scan(&held); err != nil {
		return err
	}
	if held > 0 && (len(ids) == 0 || (2*len(ids) < held && !acceptShrink)) {
		log.Printf("exercises: upstream export lists %d exercises against %d held; not marking any as removed", len(ids), held)
		if len(ids) == 0 {
			return fmt.Errorf("%w: export is empty against %d held; marking none as removed", ErrCatalogUnreachable, held)
		}
		return fmt.Errorf("%w: export lists %d exercises against %d held; marking none as removed", ErrCatalogShrank, len(ids), held)
	}
	res, err := tx.Exec(`UPDATE exercises SET upstream_missing_at = CURRENT_TIMESTAMP
		WHERE oedb_id IS NOT NULL AND oedb_id != '' AND upstream_missing_at IS NULL
		  AND oedb_id NOT IN (SELECT value FROM json_each(?))`, string(idsJSON))
	if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n > 0 {
		log.Printf("exercises: %d exercises no longer in the upstream catalog; hidden from search, kept for history", n)
	}
	return nil
}

// EnsureCatalog runs one catalog pass when this instance holds no visible upstream rows, so
// a caller that needs particular exercises to exist locally (demo data building a routine)
// does not wait for the scheduled pass. Otherwise it does nothing.
func (s *ExerciseStore) EnsureCatalog(ctx context.Context) error {
	if s.snapshot == nil {
		return ErrNoCatalog
	}
	var held bool
	if err := s.db.QueryRow(`SELECT EXISTS (SELECT 1 FROM exercises WHERE oedb_id IS NOT NULL AND upstream_missing_at IS NULL)`).Scan(&held); err != nil {
		return err
	}
	if held {
		return nil
	}
	_, err := s.syncCatalog(ctx)
	return err
}
