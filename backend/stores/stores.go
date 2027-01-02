// Package stores holds the repository layer: each entity has a store that owns
// ALL of its SQL. Controllers depend on these via *Stores (constructor-injected)
// and never touch the database directly. Stores are transport-agnostic — they
// return models + raw errors and import neither gin nor the utils HTTP helpers.
package stores

import (
	"context"
	"database/sql"
)

// Stores aggregates every per-entity store, constructed once from the DB handle
// and injected into the HTTP handlers.
type Stores struct {
	ActiveSession *ActiveSessionStore
	Weight        *WeightStore
	Food          *FoodStore
	User          *UserStore
	Refresh       *RefreshStore
	Exercise      *ExerciseStore
	Workout       *WorkoutStore
	Program       *ProgramStore
	Export        *ExportStore
	Restore       *RestoreStore
	Sync          *SyncStore
	PhonePhotos   *PhonePhotoStore
	Kept          *KeptStore
	Reset         *ResetStore
	Accounts      *AccountStore
	// Thumbs is wired by main (it needs the data directory and the catalog's address); nil in tests that do not use it.
	Thumbs *ThumbStore
	// Photos holds custom-exercise photo files; main sets its directory (SetDir), tests use a temp one.
	Photos *PhotoFiles
	db     *sql.DB // for operations that must span two stores in one transaction
}

func New(db *sql.DB) *Stores {
	photos := &PhotoFiles{}
	ex := NewExerciseStore(db)
	ex.photos = photos
	us := NewUserStore(db)
	us.photos = photos
	refresh, reset := NewRefreshStore(db), NewResetStore(db)
	return &Stores{
		Photos:        photos,
		ActiveSession: NewActiveSessionStore(db),
		Weight:        NewWeightStore(db),
		Food:          NewFoodStore(db),
		User:          us,
		Refresh:       refresh,
		Exercise:      ex,
		Workout:       NewWorkoutStore(db),
		Program:       NewProgramStore(db),
		Export:        NewExportStore(db),
		Restore:       &RestoreStore{db: db, catalogueLoading: ex.FirstSyncRunning},
		Sync:          NewSyncStore(db),
		PhonePhotos:   NewPhonePhotoStore(db),
		Kept:          NewKeptStore(db),
		Reset:         reset,
		Accounts:      &AccountStore{db: db, users: us, fresh: refresh, reset: reset},
		db:            db,
	}
}

// Ping is a real round trip to the database, for the health check: SELECT 1 fails on a
// closed or unreachable handle where a bare process-is-up answer would not.
func (s *Stores) Ping(ctx context.Context) error {
	var one int
	return s.db.QueryRowContext(ctx, `SELECT 1`).Scan(&one)
}

// inTx runs fn inside a transaction, committing on success and rolling back on
// error. Use it for any store operation that issues two or more statements that
// must commit as a unit (read-modify-write, or multiple writes). Single-statement
// operations are already atomic and must NOT use it.
func inTx[T any](db *sql.DB, fn func(*sql.Tx) (T, error)) (T, error) {
	var zero T
	tx, err := db.Begin()
	if err != nil {
		return zero, err
	}
	defer tx.Rollback() // no-op once Commit succeeds
	v, err := fn(tx)
	if err != nil {
		return zero, err
	}
	if err := tx.Commit(); err != nil {
		return zero, err
	}
	return v, nil
}

// inTxDo is inTx for operations that don't return a value.
func inTxDo(db *sql.DB, fn func(*sql.Tx) error) error {
	_, err := inTx(db, func(tx *sql.Tx) (struct{}, error) {
		return struct{}{}, fn(tx)
	})
	return err
}
