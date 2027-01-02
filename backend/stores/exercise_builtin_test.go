package stores

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/oedb"
)

func builtInStore(t *testing.T) *ExerciseStore {
	t.Helper()
	s := NewExerciseStore(testDB(t))
	s.UseBuiltIn()
	return s
}

func count(t *testing.T, s *ExerciseStore, where string, args ...any) int {
	t.Helper()
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM `+where, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestBuiltIn_FillsAnEmptyServer(t *testing.T) {
	s := builtInStore(t)
	done := make(chan struct{})
	after := 0
	go func() { defer close(done); s.RunCatalogSync(context.Background(), time.Hour, func() { after++ }) }()
	select {
	case <-done:
	case <-time.After(time.Minute):
		t.Fatal("the built-in list is read once, and the loop went on")
	}
	if after != 1 {
		t.Errorf("after ran %d times, want once", after)
	}
	if n := count(t, s, `exercises WHERE upstream_missing_at IS NULL AND image_url = '' AND instructions = '[]'`); n < 873 {
		t.Errorf("%d exercises, want the whole list without pictures and steps", n)
	}
	got, err := s.Search(context.Background(), ExerciseFilter{Query: "Abdominales 3/4", Locale: "es", Limit: 5})
	if err != nil || len(got) == 0 || got[0].Name != "Abdominales 3/4" {
		t.Errorf("Spanish search: %+v, %v", got, err)
	}
	st, err := s.CacheStatus()
	if err != nil || st.CatalogSource == nil || *st.CatalogSource != oedb.BuiltInSource || st.LastSyncedAt == nil || st.NextAttemptAt != nil || st.LastFailed {
		t.Errorf("status %+v, %v", st, err)
	}
}

// What an earlier catalog left on a server stays: steps, pictures, translations, exercises the list
// does not have, and every row's own id.
func TestBuiltIn_KeepsWhatAnExistingServerHolds(t *testing.T) {
	s := builtInStore(t)
	list, err := oedb.BuiltIn{}.Load(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	const held = 60
	for _, locale := range []string{"en", "es", "de"} {
		from := locale
		if from == "de" {
			from = "es"
		}
		items := append([]oedb.Exercise(nil), list.Exercises[from][:held]...)
		for i := range items {
			items[i].NamesOnly = false
			items[i].Images = []oedb.Image{{URL: "https://gone.example/v1/images/a.jpg"}, {URL: "https://gone.example/v1/images/b.jpg"}}
			items[i].Translation.Instructions = []string{"Step in " + locale}
			items[i].Translation.NameLocale, items[i].Translation.InstructionsLocale = locale, locale
		}
		materialize(t, s, locale, items...)
	}
	materialize(t, s, "en", catalogExercise("uuid-extra", "Only on a mirror"))
	// From before exercises had ids, under the name the catalog had then.
	if _, err := s.db.Exec(`INSERT INTO exercises (name, muscle_group, category) VALUES ('Stairmaster', 'quadriceps', 'cardio')`); err != nil {
		t.Fatal(err)
	}
	var legacy int64
	if err := s.db.QueryRow(`SELECT id FROM exercises WHERE name = 'Stairmaster'`).Scan(&legacy); err != nil {
		t.Fatal(err)
	}
	first := localID(t, s, list.Exercises["en"][0].ID)

	if _, err := s.RefreshCached(context.Background()); err != nil {
		t.Fatal(err)
	}

	if n := count(t, s, `exercises`); n != len(list.Exercises["en"])+1 {
		t.Errorf("%d rows, want the list and the one exercise beside it", n)
	}
	if n := count(t, s, `exercises WHERE upstream_missing_at IS NOT NULL`); n != 0 {
		t.Errorf("%d rows hidden, want none", n)
	}
	if n := count(t, s, `exercises WHERE instructions = '["Step in en"]' AND description <> '' AND image_url LIKE '%/a.jpg' AND image_url_end LIKE '%/b.jpg'`); n != held {
		t.Errorf("%d of %d rows kept their steps and pictures", n, held)
	}
	for _, locale := range []string{"es", "de"} {
		if n := count(t, s, `exercise_translations WHERE locale = ? AND instructions = ? AND name <> ''`, locale, `["Step in `+locale+`"]`); n != held {
			t.Errorf("%s: %d of %d translations kept", locale, n, held)
		}
	}
	if got := localID(t, s, list.Exercises["en"][0].ID); got != first {
		t.Errorf("row id went from %d to %d", first, got)
	}
	if n := count(t, s, `exercises WHERE id = ? AND slug = 'stairmaster' AND oedb_id IS NOT NULL`, legacy); n != 1 {
		t.Error("the row from before exercises had ids was not taken up")
	}

	before := dumpCatalog(t, s)
	again := NewExerciseStore(s.db)
	again.UseBuiltIn()
	if err := again.loadSyncState(); err != nil {
		t.Fatal(err)
	}
	logged := captureLog(t)
	if _, err := again.RefreshCached(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(logged.String(), "nothing to import") || dumpCatalog(t, s) != before {
		t.Errorf("a second start changed the catalog: %s", logged)
	}
}

// An operator may go from a copy of their own to the built-in list and back.
func TestBuiltIn_AndAMirrorTakeTurns(t *testing.T) {
	s, h := catalogStore(t, 3, "es")
	for _, step := range []struct {
		name string
		use  func()
		want string
	}{
		{"mirror", func() {}, "snapshot:" + h.url()},
		{"built-in", s.UseBuiltIn, oedb.BuiltInSource},
	} {
		step.use()
		if _, err := s.RefreshCached(context.Background()); err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		if st, _ := s.CacheStatus(); *st.CatalogSource != step.want {
			t.Errorf("%s: source %q", step.name, *st.CatalogSource)
		}
	}
	// The mirror now lists a handful of what is held: refused as a broken copy, until confirmed.
	s.UseSnapshot(snapshotOf(h))
	if _, err := s.RefreshCached(context.Background()); err == nil {
		t.Error("a mirror with 3 exercises hid the rest without being asked")
	}
	if n := count(t, s, `exercises WHERE upstream_missing_at IS NOT NULL`); n != 0 {
		t.Errorf("%d rows hidden", n)
	}
}

// An exercise taken out of the list is marked there; only that hides it.
func TestBuiltIn_HidesWhatTheListHides(t *testing.T) {
	s := builtInStore(t)
	materialize(t, s, "en", catalogExercise("uuid-a", "A"), catalogExercise("uuid-b", "B"), catalogExercise("uuid-c", "C"))
	kept := catalogExercise("uuid-a", "A")
	kept.NamesOnly = true
	snap := &snapshotPass{LoadedSnapshot: &oedb.LoadedSnapshot{BuiltIn: true, Hidden: []string{"uuid-b"}, Exercises: map[string][]oedb.Exercise{"en": {kept}}}}
	if _, err := s.importBuiltIn(snap); err != nil {
		t.Fatal(err)
	}
	if n := count(t, s, `exercises WHERE upstream_missing_at IS NOT NULL`); n != 1 || count(t, s, `exercises WHERE oedb_id = 'uuid-b' AND upstream_missing_at IS NOT NULL`) != 1 {
		t.Errorf("%d rows hidden, want uuid-b alone", n)
	}
}
