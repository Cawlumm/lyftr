package stores

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/db"
)

// An install that already synced this very snapshot: without the migration's reset the next pass
// answers "unchanged" (and a restart inside the interval does not pass at all), so the new column
// would stay empty until the catalog was published again.
func TestImageURLEnd_UpgradedInstallFillsItFromTheSnapshotItAlreadySynced(t *testing.T) {
	s, h := catalogStore(t, 1, "es")
	if _, err := s.syncCatalog(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`ALTER TABLE exercises DROP COLUMN image_url_end`); err != nil {
		t.Fatal(err)
	}
	if err := db.BuildSchema(); err != nil {
		t.Fatal(err)
	}

	r := restarted(s, h)
	if err := r.loadSyncState(); err != nil {
		t.Fatal(err)
	}
	if _, waits := bootSkip(r.status, r.catalogHeld(), time.Now(), CatalogSyncInterval); waits {
		t.Fatal("the upgraded install waits out the sync interval")
	}
	if r.status.CatalogGeneratedAt == nil {
		t.Error("the applied snapshot's stamp was lost: an older copy would be accepted")
	}
	if _, err := r.syncCatalog(context.Background()); err != nil {
		t.Fatal(err)
	}
	e, err := r.Get(localID(t, r, "uuid-000"), "en", 0)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(e.ImageURL, "/api/v1/images/img-1") || !strings.HasSuffix(e.ImageURLEnd, "/api/v1/images/img-2") {
		t.Errorf("image_url = %q, image_url_end = %q", e.ImageURL, e.ImageURLEnd)
	}

	// A later boot leaves the clean pass alone.
	if err := db.BuildSchema(); err != nil {
		t.Fatal(err)
	}
	again := restarted(r, h)
	if err := again.loadSyncState(); err != nil {
		t.Fatal(err)
	}
	if again.status.LastSyncedAt == nil {
		t.Error("a second boot forgot the clean pass")
	}
}

// A workout can start from a workout or program read on its own, and from a listed program's
// due day; a list of past workouts shows thumbnails only.
func TestImageURLEnd_SentOnlyWhereALargePictureCanFollow(t *testing.T) {
	conn := testDB(t)
	ex := NewExerciseStore(conn)
	one := catalogExercise("uuid-one", "One Picture")
	one.Images = one.Images[:1]
	rows := materialize(t, ex, "en", catalogExercise("uuid-two", "Two Pictures"), one)
	if rows[0].ImageURLEnd == "" || rows[1].ImageURLEnd != "" {
		t.Fatalf("image_url_end = %q and %q", rows[0].ImageURLEnd, rows[1].ImageURLEnd)
	}
	for _, q := range []string{
		`INSERT INTO users (id, email, password_hash) VALUES (1, 'a@x.com', 'h')`,
		`INSERT INTO workouts (id, user_id, name) VALUES (1, 1, 'W')`,
		`INSERT INTO programs (id, user_id, name) VALUES (1, 1, 'P')`,
		`INSERT INTO program_days (id, program_id, name, order_index) VALUES (1, 1, 'A', 0)`,
		`INSERT INTO program_days (id, program_id, name, order_index) VALUES (2, 1, 'B', 1)`,
	} {
		if _, err := conn.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	for _, q := range []string{
		`INSERT INTO workout_exercises (workout_id, exercise_id) VALUES (1, ?)`,
		`INSERT INTO program_exercises (program_id, program_day_id, exercise_id) VALUES (1, 1, ?)`,
		`INSERT INTO program_exercises (program_id, program_day_id, exercise_id) VALUES (1, 2, ?)`,
	} {
		if _, err := conn.Exec(q, rows[0].ID); err != nil {
			t.Fatal(err)
		}
	}

	ws := NewWorkoutStore(conn)
	w, err := ws.Get(1, 1, "en")
	if err != nil {
		t.Fatal(err)
	}
	if w.Exercises[0].Exercise.ImageURLEnd == "" {
		t.Error("one workout read lacks image_url_end")
	}
	listed, err := ws.loadExercises(1, "en", false)
	if err != nil {
		t.Fatal(err)
	}
	if listed[0].Exercise.ImageURLEnd != "" {
		t.Error("a listed workout carries image_url_end")
	}

	ps := NewProgramStore(conn)
	p, err := ps.Get(1, 1, "en")
	if err != nil {
		t.Fatal(err)
	}
	if p.Days[1].Exercises[0].Exercise.ImageURLEnd == "" {
		t.Error("one program read lacks image_url_end")
	}
	all, err := ps.List(1, ProgramFilter{Limit: 10}, "en")
	if err != nil {
		t.Fatal(err)
	}
	due := all[0].CurrentDayIndex
	if all[0].Days[due].Exercises[0].Exercise.ImageURLEnd == "" || all[0].Days[1-due].Exercises[0].Exercise.ImageURLEnd != "" {
		t.Error("a listed program should carry image_url_end on its due day only")
	}
}
