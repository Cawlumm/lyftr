package stores

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"time"
)

// A restore reads the JSON export (ExportStore.WriteJSON, or a phone's file of the same shape)
// into one account. It only ever adds: a row the account holds is left as it is, one the
// account deleted stays deleted unless asked for, and everything happens in one transaction.
// Rows are written directly, so nothing is progressed, suggested or ranked.
//
// The file is read and checked whole (readRestoreFile) before the transaction begins, which
// holds the one database connection only for the matching and writing (merge).

var (
	// ErrRestoreNotExport is a JSON object that is not an export this server can read: no or a
	// newer schema_version, or other units than the server stores.
	ErrRestoreNotExport = errors.New("not an account export")
	// ErrRestoreTooComplex is a file with more rows than a restore takes; nothing is written.
	ErrRestoreTooComplex = errors.New("too many rows to restore")
	// ErrRestoreCatalogNotReady is a file naming catalogue exercises on a server that has not
	// loaded its catalogue: every one of them would become the account's own for good.
	ErrRestoreCatalogNotReady = errors.New("exercise catalog not loaded")
)

const (
	// maxRestoreDoc bounds one row as the server's own largest request body does, and
	// maxRestoreValues the values in it, so decoding one never needs much memory.
	maxRestoreDoc    = 4 << 20
	maxRestoreValues = 60_000
	// The sets and the exercise rows of all workouts and programs together.
	maxRestoreSets      = 300_000
	maxRestoreExercises = 100_000
	maxRestoreRefusals  = 1000
)

// restoreKinds are the lists of an export a restore reads, with the most rows each may have.
var restoreKinds = map[string]int{
	"custom_exercises": 2000, "tracking_overrides": 5000, "programs": 1000, "workouts": 20_000,
	"weight_logs": 50_000, "food_logs": 100_000, "saved_foods": 10_000, "own_foods": 10_000,
}

// Why a row was refused.
const (
	ReasonInvalid         = "invalid"
	ReasonTooLarge        = "too_large"
	ReasonUnknownExercise = "unknown_exercise"
	ReasonDayTaken        = "day_taken"
	ReasonNameTaken       = "name_taken"
	ReasonCustomLimit     = "custom_exercise_limit"
)

// ReasonDuplicateID is a row carrying the id of another row of the file that says something
// else. A client has its words under the error code RESTORE_DUPLICATE_ID.
const ReasonDuplicateID = "duplicate_id"

// What became of the file's settings.
const (
	SettingsApplied = "applied"
	SettingsKept    = "kept"
	SettingsAbsent  = "absent"
)

// RestoreCount says what became of the rows of one kind. The first four add up to the rows sent.
type RestoreCount struct {
	Added     int `json:"added"`
	Unchanged int `json:"unchanged"`
	// Deleted rows were deleted on this server and stay deleted.
	Deleted int `json:"deleted"`
	Refused int `json:"refused"`
	// Zeroed counts the added rows that held a negative number, written as 0.
	Zeroed int `json:"zeroed"`
}

type RestoreRefusal struct {
	Kind   string `json:"kind"`
	UID    string `json:"uid,omitempty"`
	Name   string `json:"name,omitempty"`
	Reason string `json:"reason"`
}

type RestoreResult struct {
	Counts map[string]*RestoreCount `json:"counts"`
	// Refusals names the refused rows, the first maxRestoreRefusals of them.
	Refusals []RestoreRefusal `json:"refusals"`
	// CreatedExercises were not in this server's catalogue or the file's custom list, and are
	// now the account's own.
	CreatedExercises int    `json:"created_exercises"`
	Settings         string `json:"settings"`
}

func newRestoreResult() RestoreResult {
	res := RestoreResult{Counts: map[string]*RestoreCount{}, Refusals: []RestoreRefusal{}, Settings: SettingsAbsent}
	for kind := range restoreKinds {
		res.Counts[kind] = &RestoreCount{}
	}
	return res
}

func (res *RestoreResult) refuse(kind, uid, name, reason string) {
	res.Counts[kind].Refused++
	if len(res.Refusals) < maxRestoreRefusals {
		res.Refusals = append(res.Refusals, RestoreRefusal{Kind: kind, UID: clip(uid, 64), Name: clip(name, 100), Reason: reason})
	}
}

func clip(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return strings.ToValidUTF8(s[:n], "")
}

// RestoreOptions is what the caller may ask of a restore beyond adding what is missing.
type RestoreOptions struct {
	// BringBackDeleted adds rows the account deleted here, and forgets that it did.
	BringBackDeleted bool
}

type RestoreStore struct {
	db *sql.DB
	// catalogueLoading reports a first catalogue sync under way; nil when there is none to ask.
	catalogueLoading func() bool
}

func NewRestoreStore(db *sql.DB) *RestoreStore { return &RestoreStore{db: db} }

func (s *RestoreStore) catalogueReady() (bool, error) {
	if s.catalogueLoading != nil && s.catalogueLoading() {
		return false, nil
	}
	var ready bool
	err := s.db.QueryRow(`SELECT EXISTS (SELECT 1 FROM exercises WHERE owner_user_id IS NULL)`).Scan(&ready)
	return ready, err
}

// Restore adds to uid's account what the file holds and the account does not. Either all of
// it is committed or, on an error, none.
func (s *RestoreStore) Restore(uid int64, data []byte, now time.Time, opts RestoreOptions) (RestoreResult, error) {
	file, err := readRestoreFile(data, now)
	if err != nil {
		return RestoreResult{}, err
	}
	if file.namesCatalogue {
		ready, err := s.catalogueReady()
		if err != nil {
			return RestoreResult{}, err
		}
		if !ready {
			return RestoreResult{}, ErrRestoreCatalogNotReady
		}
	}
	return inTx(s.db, func(tx *sql.Tx) (RestoreResult, error) {
		r := &restorer{tx: tx, uid: uid, now: now.UTC(), opts: opts, res: file.res}
		// Order matters: exercises before what names them, programs before the workouts logged
		// under them, and settings judged on the account as it was.
		for _, step := range []func() error{
			func() error { return r.settings(file.settings) },
			r.load,
			func() error { return r.customExercises(file.customs) },
			func() error { return r.trackingOverrides(file.overrides) },
			func() error { r.firstWeights(file.workouts); return r.programs(file.programs) },
			func() error { return r.workouts(file.workouts) },
			func() error { return r.weights(file.weights) },
			func() error { return r.foods(file.foods) },
			func() error { return r.savedFoods(file.saved) },
			func() error { return r.ownFoods(file.own) },
			func() error { return r.keptDocuments(file.kept) },
		} {
			if err := step(); err != nil {
				return RestoreResult{}, err
			}
		}
		return r.res, nil
	})
}

// fileRow is how one row of the file is told apart, settled before the transaction.
type fileRow struct {
	// uid is the file's, or for a file from before uids one made from the row (derivedRowUID).
	uid string
	// own means the file carried a uid.
	own bool
	// ids name this row and no other: the file's uid and client_id, or for a row without a uid
	// one made from its derived id and what it says it is. A match on any of them is taken.
	ids []string
	// derived is made from the row's number and creation time, so two accounts' rows can share
	// one: a match on it counts only if the rows agree (merging.agree).
	derived string
	// label and at are what the row says it is: its name and time, or its day. natural is both.
	label, at string
	natural   string
	name      string
	// reason is why it cannot be written, which counts only if it would be.
	reason string
	// zeroed means a negative number of the row was made 0.
	zeroed bool
}

// derivedRowUID makes the same UUID from the same row every time: from its kind, its number
// and the time it was made. An own food has no such time, so its name and brand stand in.
func derivedRowUID(kind string, id int64, made time.Time, name, brand string) string {
	stamp := ""
	if !made.IsZero() {
		stamp = made.UTC().Format(time.RFC3339)
	}
	if kind != "own_food" {
		name, brand = "", ""
	}
	return derivedUID(kind, strconv.FormatInt(id, 10), stamp, name, brand)
}

// derivedUID makes the same UUID from the same parts, every time.
func derivedUID(parts ...string) string {
	b := sha256.Sum256([]byte(natKey(parts...)))
	b[6] = b[6]&0x0f | 0x80
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func validUID(s string) bool {
	if s == "" || len(s) > 64 {
		return false
	}
	for _, c := range s {
		if !(c == '-' || c == '_' || c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z') {
			return false
		}
	}
	return true
}

// identify settles a row's ids. raw stands in for a row with neither uid nor number.
func identify(kind, uid, clientID string, id int64, made time.Time, name, brand string, raw []byte) fileRow {
	row := fileRow{own: validUID(uid), name: clip(name, 100)}
	if id != 0 {
		row.derived = derivedRowUID(kind, id, made, name, brand)
	} else {
		row.derived = derivedUID(kind, string(raw))
	}
	row.uid = uid
	if row.own {
		row.ids = []string{uid}
	} else {
		row.uid = row.derived
	}
	if validUID(clientID) && clientID != uid {
		row.ids = append(row.ids, clientID)
	}
	return row
}

// says settles what the row says it is, and from that the second id of a row without a uid:
// the one it is written under where another row already has its derived id.
func (row *fileRow) says(label, at string) {
	row.label, row.at, row.natural = label, at, natKey(label, at)
	if !row.own {
		row.ids = append(row.ids, derivedUID("same id", row.derived, row.natural))
	}
}

func natKey(parts ...string) string { return strings.Join(parts, "\x00") }

const sqlTime = "2006-01-02 15:04:05"

// sqlSecond is a stored time to the second, however it was written.
func sqlSecond(column string) string { return `replace(substr(` + column + `, 1, 19), 'T', ' ')` }

type ignored struct{}

func (*ignored) UnmarshalJSON([]byte) error { return nil }

var (
	jsonObjectType = reflect.TypeOf(struct{}{})
	jsonListType   = reflect.TypeOf([]any{})
)

// readRestoreFile reads the export a row at a time, so that beside the file itself only the
// decoded rows are held, and judges everything that needs no database.
func readRestoreFile(data []byte, now time.Time) (*restoreFile, error) {
	// Validated whole first: the errors are then the file's, and no decoding starts on one that
	// is cut off or nested past what encoding/json allows.
	if !json.Valid(data) {
		var v json.RawMessage
		if err := json.Unmarshal(data, &v); err != nil {
			return nil, err
		}
	}
	f := &restoreFile{now: now.UTC(), res: newRestoreResult(), rows: map[string]int{}}
	dec := json.NewDecoder(bytes.NewReader(data))
	if tok, err := dec.Token(); err != nil {
		return nil, err
	} else if tok != json.Delim('{') {
		return nil, &json.UnmarshalTypeError{Value: "document", Type: jsonObjectType}
	}
	var version, units json.RawMessage
	var raw json.RawMessage
	for dec.More() {
		tok, err := dec.Token()
		if err != nil {
			return nil, err
		}
		key, _ := tok.(string)
		if _, list := restoreKinds[key]; !list {
			var into any = &ignored{}
			switch key {
			case "schema_version":
				into = &version
			case "units":
				into = &units
			case "settings":
				into = &f.settings
			case "other_documents":
				into = &f.kept
			}
			if err := dec.Decode(into); err != nil {
				return nil, err
			}
			continue
		}
		open, err := dec.Token()
		if err != nil {
			return nil, err
		}
		if open == nil {
			continue
		}
		if open != json.Delim('[') {
			return nil, &json.UnmarshalTypeError{Value: "value", Type: jsonListType, Field: key}
		}
		for dec.More() {
			if f.rows[key] == restoreKinds[key] {
				return nil, ErrRestoreTooComplex
			}
			f.rows[key]++
			if err := dec.Decode(&raw); err != nil {
				return nil, err
			}
			f.add(key, raw)
			if f.sets > maxRestoreSets || f.exercises > maxRestoreExercises {
				return nil, ErrRestoreTooComplex
			}
		}
		if _, err := dec.Token(); err != nil {
			return nil, err
		}
	}
	f.judgeNames()
	var v int
	if json.Unmarshal(version, &v) != nil || v < 1 || v > ExportSchemaVersion {
		return nil, ErrRestoreNotExport
	}
	if units != nil {
		var u map[string]string
		if json.Unmarshal(units, &u) != nil {
			return nil, ErrRestoreNotExport
		}
		for k, want := range exportUnits() {
			if u[k] != want {
				return nil, ErrRestoreNotExport
			}
		}
	}
	return f, nil
}

type restorer struct {
	tx   *sql.Tx
	uid  int64
	now  time.Time
	opts RestoreOptions
	res  RestoreResult
	// first is the first weight a phone's file holds for a program set, by its uid.
	first map[string]ExportOffer

	held map[string]*heldRows
	// gone maps an id the account deleted to the uid it was remembered under; goneDerived holds
	// the rows a derived id may mean, which also have to agree.
	gone        map[string]string
	goneDerived map[string][]goneRow
	ex          exerciseResolver
	program     programLinks
}

// goneRow is what is remembered of a deleted row.
type goneRow struct{ uid, label, at string }

// heldRows is what the account already has of one kind.
type heldRows struct {
	// ids are uid, client_id and the ids of file rows once matched to this one by what they say.
	// derived is what an export from before uids would call the row: old_uid where a restore added
	// it, otherwise worked out from its number here, and the derived ids of matched file rows.
	ids     map[string]int64
	derived map[string][]int64
	// said is each row's label and at.
	said    map[int64][2]string
	natural map[string][]int64
	// grouped is natural split by what the rows say, made the first time a key is asked for, so
	// that each held row is read once however many of the file's share its key.
	grouped map[string]map[string][]int64
	// used rows are spoken for by a row of the file: they cannot also stand in for another.
	used map[int64]bool
}

// load reads once what the account holds and what it has deleted.
func (r *restorer) load() error {
	r.held = map[string]*heldRows{}
	// id, uid, client_id, the two halves of the natural key, created_at, old_uid.
	for _, k := range []struct{ kind, idKind, query string }{
		{"workouts", "workout", `SELECT id, uid, client_id, name, ` + sqlSecond("started_at") + `, ` + sqlSecond("created_at") + `, old_uid FROM workouts`},
		{"programs", "program", `SELECT id, uid, client_id, name, ` + sqlSecond("created_at") + `, ` + sqlSecond("created_at") + `, old_uid FROM programs`},
		{"weight_logs", "weight", `SELECT id, uid, client_id, logged_on, '', ` + sqlSecond("created_at") + `, old_uid FROM weight_logs`},
		{"food_logs", "food", `SELECT id, uid, client_id, name || char(0) || meal, ` + sqlSecond("logged_at") + `, ` + sqlSecond("created_at") + `, old_uid FROM food_logs`},
		{"saved_foods", "saved_food", `SELECT id, uid, NULL, name, brand, ` + sqlSecond("created_at") + `, old_uid FROM saved_foods`},
		{"own_foods", "own_food", `SELECT id, uid, NULL, name, brand, '', old_uid FROM own_foods`},
	} {
		h := &heldRows{ids: map[string]int64{}, derived: map[string][]int64{}, said: map[int64][2]string{}, natural: map[string][]int64{}, used: map[int64]bool{}, grouped: map[string]map[string][]int64{}}
		r.held[k.kind] = h
		err := r.each(k.query+` WHERE user_id = ?`, func(rows *sql.Rows) error {
			var id int64
			var uid, client, a, b, made, old sql.NullString
			if err := rows.Scan(&id, &uid, &client, &a, &b, &made, &old); err != nil {
				return err
			}
			for _, key := range []string{uid.String, client.String} {
				if key != "" {
					h.ids[key] = id
				}
			}
			derived := old.String
			if derived == "" {
				at, _ := time.Parse(sqlTime, made.String)
				derived = derivedRowUID(k.idKind, id, at, a.String, b.String)
			}
			h.derived[derived] = append(h.derived[derived], id)
			h.said[id] = [2]string{a.String, b.String}
			key := natKey(a.String, b.String)
			h.natural[key] = append(h.natural[key], id)
			return nil
		}, r.uid)
		if err != nil {
			return fmt.Errorf("read held %s: %w", k.kind, err)
		}
		err = r.each(`SELECT a.alias, a.derived, t.id FROM restore_aliases a
			JOIN `+k.kind+` t ON t.user_id = a.user_id AND t.uid = a.uid WHERE a.user_id = ?`, func(rows *sql.Rows) error {
			var alias string
			var weak bool
			var id int64
			if err := rows.Scan(&alias, &weak, &id); err != nil {
				return err
			}
			if weak {
				h.derived[alias] = append(h.derived[alias], id)
			} else {
				h.ids[alias] = id
			}
			return nil
		}, r.uid)
		if err != nil {
			return fmt.Errorf("read held %s: %w", k.kind, err)
		}
	}
	r.gone, r.goneDerived = map[string]string{}, map[string][]goneRow{}
	if err := r.each(`SELECT client_id FROM deleted_workout_client_ids WHERE user_id = ?
		UNION SELECT client_id FROM deleted_log_client_ids WHERE user_id = ?`, func(rows *sql.Rows) error {
		var id string
		if err := rows.Scan(&id); err != nil {
			return err
		}
		r.gone[id] = id
		return nil
	}, r.uid, r.uid); err != nil {
		return err
	}
	deleted := map[string]goneRow{}
	if err := r.each(`SELECT uid, kind, row_id, `+sqlSecond("made")+`, name, brand, old_uid FROM deleted_uids WHERE user_id = ?`, func(rows *sql.Rows) error {
		var uid, kind, made, name, brand, derived string
		var id int64
		if err := rows.Scan(&uid, &kind, &id, &made, &name, &brand, &derived); err != nil {
			return err
		}
		if derived == "" {
			at, _ := time.Parse(sqlTime, made)
			derived = derivedRowUID(kind, id, at, name, brand)
		}
		g := goneRow{uid: uid, label: name, at: brand}
		deleted[uid] = g
		r.gone[uid] = uid
		r.goneDerived[uid] = append(r.goneDerived[uid], g)
		if derived != uid {
			r.goneDerived[derived] = append(r.goneDerived[derived], g)
		}
		return nil
	}, r.uid); err != nil {
		return err
	}
	return r.each(`SELECT alias, derived, uid FROM restore_aliases WHERE user_id = ?`, func(rows *sql.Rows) error {
		var alias, uid string
		var weak bool
		if err := rows.Scan(&alias, &weak, &uid); err != nil {
			return err
		}
		g, ok := deleted[uid]
		switch {
		case !ok:
		case weak:
			r.goneDerived[alias] = append(r.goneDerived[alias], g)
		default:
			r.gone[alias] = uid
		}
		return nil
	}, r.uid)
}

// each runs fn over a query's rows and closes it before returning.
func (r *restorer) each(q string, fn func(*sql.Rows) error, args ...any) error {
	rows, err := r.tx.Query(q, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := fn(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

// merging is how the rows of one kind are matched and written.
type merging struct {
	kind string
	// taken is set where the account holds one row per natural key: the reason a row is refused
	// when that one says something else.
	taken string
	// byNatural reports that a row may be taken for a held one saying the same.
	byNatural func(i int) bool
	// want and got write down what the file's row and a held one say; alike is one and the same.
	want func(i int) (string, error)
	got  func(id int64) (string, error)
	// agree judges a match on a derived id, from whether the two rows have the same label, the
	// same at and say the same. nil: the same label and at. Of a deleted row only label and at
	// are known, so same is passed as true.
	agree func(sameLabel, sameAt, same bool) bool
	// add writes the row; a reason refuses it.
	add func(i int, uid string) (int64, string, error)
	// found hears of each row the account already has.
	found func(i int, id int64) error
}

// merge settles each row of one kind: held, deleted, refused or added. Every row is matched by
// the ids that name it alone before anything is matched by what it says, and by what it says
// before a derived id, so no row takes the place another has a better claim to. A row is only
// ever "unchanged" by one of those ids, because a held row says the same, or because the held
// row under its derived id agrees with it.
func (r *restorer) merge(m merging, rows []*fileRow) error {
	h, count := r.held[m.kind], r.res.Counts[m.kind]
	if m.agree == nil {
		m.agree = func(sameLabel, sameAt, _ bool) bool { return sameLabel && sameAt }
	}
	keepOld, err := r.tx.Prepare(`UPDATE ` + m.kind + ` SET old_uid = ? WHERE id = ?`)
	if err != nil {
		return err
	}
	defer keepOld.Close()
	// What a file row was matched by is remembered, so that deleting the held row here and
	// sending the file again does not bring it back.
	// An id first met as a derived one and now carried by a file names the row by itself.
	alias, err := r.tx.Prepare(`INSERT INTO restore_aliases (user_id, alias, derived, uid)
		SELECT user_id, ?, ?, uid FROM ` + m.kind + ` WHERE id = ?
		ON CONFLICT DO UPDATE SET derived = min(derived, excluded.derived)`)
	if err != nil {
		return err
	}
	defer alias.Close()

	// The first row of the file under each uid. A later one that says something else is refused;
	// one that says the same goes where the first went.
	first, firstSays := map[string]int{}, map[string]string{}
	says := func(i int) (string, error) {
		s, err := m.want(i)
		return natKey(rows[i].natural, s), err
	}
	again, differs := make([]int, len(rows)), make([]bool, len(rows))
	for i, row := range rows {
		again[i] = i
		j, ok := first[row.uid]
		if !ok {
			first[row.uid] = i
			continue
		}
		a, ok := firstSays[row.uid]
		if !ok {
			if a, err = says(j); err != nil {
				return err
			}
			firstSays[row.uid] = a
		}
		b, err := says(i)
		if err != nil {
			return err
		}
		again[i], differs[i] = j, a != b
	}

	bound := make([]int64, len(rows))
	bind := func(i int, id int64) { bound[i], h.used[id] = id, true }
	for i, row := range rows {
		for _, key := range row.ids {
			if id, ok := h.ids[key]; ok && !differs[i] {
				bind(i, id)
				break
			}
		}
	}
	// Then by what the row says. Kinds with one row a key are left to the taken rule below.
	for i, row := range rows {
		if bound[i] == 0 && again[i] == i && m.byNatural != nil && m.byNatural(i) && len(h.natural[row.natural]) > 0 {
			id, err := r.claim(m, h, i, row.natural)
			if err != nil {
				return err
			}
			if id != 0 {
				bind(i, id)
			}
		}
	}
	// Then by the derived id, for a row edited since: the one that says the same, else one
	// that agrees.
	for i, row := range rows {
		if bound[i] != 0 || again[i] != i {
			continue
		}
		var candidates []int64
		if id, ok := h.ids[row.derived]; ok {
			candidates = append(candidates, id)
		}
		if !row.own {
			candidates = append(candidates, h.derived[row.derived]...)
		}
		var best int64
		for _, id := range candidates {
			if h.used[id] {
				continue
			}
			want, err := m.want(i)
			if err != nil {
				return err
			}
			got, err := m.got(id)
			if err != nil {
				return err
			}
			said := h.said[id]
			if !m.agree(said[0] == row.label, said[1] == row.at, got == want) {
				continue
			}
			if best == 0 || got == want {
				best = id
			}
			if got == want {
				break
			}
		}
		if best != 0 {
			bind(i, best)
		}
	}

	held := func(i int, id int64) error {
		count.Unchanged++
		row := rows[i]
		for _, key := range row.ids {
			if h.ids[key] != id {
				if _, err := alias.Exec(key, false, id); err != nil {
					return err
				}
				h.ids[key] = id
			}
		}
		if h.ids[row.derived] != id && !slices.Contains(h.derived[row.derived], id) {
			if _, err := alias.Exec(row.derived, true, id); err != nil {
				return err
			}
			h.derived[row.derived] = append(h.derived[row.derived], id)
		}
		if m.found != nil {
			return m.found(i, id)
		}
		return nil
	}
	for i, row := range rows {
		if differs[i] {
			r.res.refuse(m.kind, row.uid, row.name, ReasonDuplicateID)
			continue
		}
		id := bound[i]
		if id == 0 {
			id = bound[again[i]] // the same row twice in the file
		}
		for _, key := range row.ids {
			if id == 0 {
				id = h.ids[key] // written earlier in this run
			}
		}
		if id != 0 {
			bound[i] = id
			if err := held(i, id); err != nil {
				return err
			}
			continue
		}
		if m.taken != "" && len(h.natural[row.natural]) > 0 {
			other, err := r.saysTheSame(m, i, h.natural[row.natural])
			if err != nil {
				return err
			}
			if other == 0 {
				r.res.refuse(m.kind, row.uid, row.name, m.taken)
			} else {
				h.used[other] = true
				if err := held(i, other); err != nil {
					return err
				}
			}
			continue
		}
		tombstone := r.deleted(m, row)
		if tombstone != "" && !r.opts.BringBackDeleted {
			count.Deleted++
			continue
		}
		if row.reason != "" {
			r.res.refuse(m.kind, row.uid, row.name, row.reason)
			continue
		}
		uid := row.uid
		if !row.own {
			if tombstone != "" {
				uid = tombstone
			}
			// Another row has, or had, this id: two accounts' rows under one number.
			if _, taken := h.ids[uid]; taken || tombstone == "" && r.gone[uid] != "" {
				uid = row.ids[len(row.ids)-1]
			}
		}
		id, reason, err := m.add(i, uid)
		if err != nil {
			return fmt.Errorf("restore %s: %w", m.kind, err)
		}
		if reason != "" {
			r.res.refuse(m.kind, row.uid, row.name, reason)
			continue
		}
		if _, err := keepOld.Exec(row.derived, id); err != nil {
			return err
		}
		// The ids beside the one it is written under, to know it by once edited here.
		for _, key := range row.ids {
			if key != uid {
				if _, err := alias.Exec(key, false, id); err != nil {
					return err
				}
			}
		}
		for _, key := range append(row.ids, uid) {
			h.ids[key] = id
		}
		h.used[id], bound[i] = true, id
		if m.taken != "" {
			h.natural[row.natural] = append(h.natural[row.natural], id)
		}
		count.Added++
		if row.zeroed {
			count.Zeroed++
		}
		if tombstone != "" {
			if err := r.forget(append([]string{tombstone}, row.ids...)); err != nil {
				return err
			}
		}
	}
	return nil
}

// saysTheSame is the first of ids whose row says what the file's row i does, or 0. For keys
// the account holds one row of.
func (r *restorer) saysTheSame(m merging, i int, ids []int64) (int64, error) {
	want, err := m.want(i)
	if err != nil {
		return 0, err
	}
	for _, id := range ids {
		got, err := m.got(id)
		if err != nil || got == want {
			return id, err
		}
	}
	return 0, nil
}

// claim takes one held row of the key that says what the file's row i does and that no other
// row of the file has, or 0.
func (r *restorer) claim(m merging, h *heldRows, i int, key string) (int64, error) {
	groups, ok := h.grouped[key]
	if !ok {
		groups = map[string][]int64{}
		for _, id := range h.natural[key] {
			got, err := m.got(id)
			if err != nil {
				return 0, err
			}
			groups[got] = append(groups[got], id)
		}
		h.grouped[key] = groups
	}
	if len(groups) == 0 {
		return 0, nil
	}
	want, err := m.want(i)
	if err != nil {
		return 0, err
	}
	for ids := groups[want]; len(ids) > 0; ids = groups[want] {
		groups[want] = ids[1:]
		if id := ids[0]; !h.used[id] {
			h.used[id] = true
			return id, nil
		}
	}
	return 0, nil
}

// deleted returns the uid a row's deletion is remembered under, or "".
func (r *restorer) deleted(m merging, row *fileRow) string {
	for _, key := range row.ids {
		if uid := r.gone[key]; uid != "" {
			return uid
		}
	}
	for _, g := range r.goneDerived[row.derived] {
		// A row with a uid of its own is only known by a derived id it was restored under.
		if (!row.own || g.uid == row.derived) && m.agree(g.label == row.label, g.at == row.at, true) {
			return g.uid
		}
	}
	return ""
}

// forget removes the deletion marks of a row brought back.
func (r *restorer) forget(ids []string) error {
	for _, id := range ids {
		for _, q := range []string{
			`DELETE FROM deleted_uids WHERE user_id = ? AND uid = ?`,
			`DELETE FROM deleted_workout_client_ids WHERE user_id = ? AND client_id = ?`,
			`DELETE FROM deleted_log_client_ids WHERE user_id = ? AND client_id = ?`,
		} {
			if _, err := r.tx.Exec(q, r.uid, id); err != nil {
				return err
			}
		}
	}
	return nil
}
