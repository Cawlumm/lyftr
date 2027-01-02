package stores

// What Pro keeps with an account on a server of one's own (goal state, changed weeks): documents
// the app writes and the server stores unread, by the rule sync has.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"
)

// MaxKept is the most documents a person may have: a session is one, so years of training fit.
const MaxKept = 5000

// MaxKeptBytes is the most their bodies may add up to.
const MaxKeptBytes = 8 << 20

const (
	maxKeptBody = 128 << 10
	keptTime    = "2006-01-02T15:04:05.000Z"
)

var (
	ErrKeptInvalid = errors.New("not a document that can be kept")
	ErrKeptFull    = errors.New("no room for more documents")

	keptUID  = regexp.MustCompile(`^[-_0-9a-zA-Z]{1,64}$`)
	keptKind = regexp.MustCompile(`^[a-z_]{1,32}$`)
)

// KeptDocument is one document as the app sends and reads it.
type KeptDocument struct {
	UID      string          `json:"uid"`
	Kind     string          `json:"kind"`
	Day      *string         `json:"day"`
	Body     json.RawMessage `json:"body"`
	EditedAt string          `json:"edited_at"`
}

type KeptStore struct{ db *sql.DB }

func NewKeptStore(db *sql.DB) *KeptStore { return &KeptStore{db: db} }

// List returns the account's documents of one kind, or of every kind when kind is "".
func (s *KeptStore) List(uid int64, kind string) ([]KeptDocument, error) {
	rows, err := s.db.Query(`SELECT uid, kind, day, body, edited_at FROM kept_documents
		WHERE user_id = ? AND (? = '' OR kind = ?) ORDER BY uid`, uid, kind, kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []KeptDocument{}
	for rows.Next() {
		var d KeptDocument
		var body string
		if err := rows.Scan(&d.UID, &d.Kind, &d.Day, &body, &d.EditedAt); err != nil {
			return nil, err
		}
		d.Body = json.RawMessage(body)
		out = append(out, d)
	}
	return out, rows.Err()
}

// clean checks a document and writes its time and body the one way they are compared.
func (d *KeptDocument) clean(now time.Time) error {
	if !keptUID.MatchString(d.UID) || !keptKind.MatchString(d.Kind) {
		return ErrKeptInvalid
	}
	if d.Day != nil {
		if _, err := time.Parse(time.DateOnly, *d.Day); err != nil {
			return ErrKeptInvalid
		}
	}
	at := now
	if d.EditedAt != "" {
		var err error
		if at, err = time.Parse(time.RFC3339, d.EditedAt); err != nil {
			return ErrKeptInvalid
		}
	}
	// A phone whose clock is ahead must not stand over every write made after it.
	if at.After(now) {
		at = now
	}
	d.EditedAt = at.UTC().Format(keptTime)
	var object map[string]json.RawMessage
	if len(d.Body) > maxKeptBody || json.Unmarshal(d.Body, &object) != nil || object == nil {
		return ErrKeptInvalid
	}
	return nil
}

// Put keeps the documents: of two writes of one, the later stands, else the larger text. Either all
// are taken or, on an error, none. It answers those that something else stands over.
func (s *KeptStore) Put(uid int64, docs []KeptDocument, now time.Time) ([]string, error) {
	for i := range docs {
		if err := docs[i].clean(now); err != nil {
			return nil, err
		}
	}
	return inTx(s.db, func(tx *sql.Tx) ([]string, error) { return putKeptTx(tx, uid, docs) })
}

func putKeptTx(tx *sql.Tx, uid int64, docs []KeptDocument) ([]string, error) {
	ignored := []string{}
	for _, d := range docs {
		body := strings.TrimSpace(string(d.Body))
		res, err := tx.Exec(`INSERT INTO kept_documents (user_id, uid, kind, day, body, edited_at) VALUES (?, ?, ?, ?, ?, ?)
			ON CONFLICT (user_id, uid) DO UPDATE SET day = excluded.day, body = excluded.body, edited_at = excluded.edited_at
			WHERE kind = excluded.kind AND (excluded.edited_at > edited_at OR (excluded.edited_at = edited_at AND excluded.body > body))`,
			uid, d.UID, d.Kind, d.Day, body, d.EditedAt)
		if err != nil {
			return nil, err
		}
		if n, err := res.RowsAffected(); err != nil {
			return nil, err
		} else if n == 0 {
			var held string
			if err := tx.QueryRow(`SELECT body FROM kept_documents WHERE user_id = ? AND uid = ?`, uid, d.UID).Scan(&held); err != nil {
				return nil, err
			}
			if held != body {
				ignored = append(ignored, d.UID)
			}
		}
	}
	var held, size int
	if err := tx.QueryRow(`SELECT COUNT(*), COALESCE(SUM(LENGTH(CAST(body AS BLOB))), 0) FROM kept_documents WHERE user_id = ?`, uid).Scan(&held, &size); err != nil {
		return nil, err
	}
	if held > MaxKept || size > MaxKeptBytes {
		return nil, ErrKeptFull
	}
	return ignored, nil
}

// keptDocuments adds what the file holds of them, by the rule any write has. A phone's file names
// other kinds here too, which this server does not keep, and a document it cannot take is skipped.
func (r *restorer) keptDocuments(rows []json.RawMessage) error {
	var docs []KeptDocument
	for _, raw := range rows {
		var d KeptDocument
		if json.Unmarshal(raw, &d) != nil || (d.Kind != "goal" && d.Kind != "week_change") || d.clean(r.now) != nil {
			continue
		}
		docs = append(docs, d)
	}
	if len(docs) > MaxKept {
		docs = docs[:MaxKept]
	}
	_, err := putKeptTx(r.tx, r.uid, docs)
	if errors.Is(err, ErrKeptFull) {
		return ErrRestoreTooComplex
	}
	return err
}
