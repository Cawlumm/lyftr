package stores

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/oedb"
)

func TestDefaultTrackingType(t *testing.T) {
	for _, c := range []struct{ category, slug, want string }{
		{"cardio", "running", TrackingDistanceTime},
		{"stretching", "hamstring-stretch", TrackingTime},
		{"strength", "plank", TrackingTime},
		{"strength", "push-up-to-side-plank", TrackingWeightReps},
		{"strength", "bench-press", TrackingWeightReps},
		{"", "", TrackingWeightReps},
	} {
		if got := DefaultTrackingType(c.category, c.slug); got != c.want {
			t.Errorf("DefaultTrackingType(%q, %q) = %q, want %q", c.category, c.slug, got, c.want)
		}
	}
}

func TestTrackingTypesMatchSharedJSON(t *testing.T) {
	raw, err := os.ReadFile("../../packages/shared/src/utils/trackingTypes.json")
	if err != nil {
		t.Fatal(err)
	}
	var app struct {
		Types []string `json:"types"`
	}
	if err := json.Unmarshal(raw, &app); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(app.Types, TrackingTypes) {
		t.Errorf("trackingTypes.json = %v, stores.TrackingTypes = %v", app.Types, TrackingTypes)
	}
}

// The migration's backfill is frozen SQL and DefaultTrackingType is the live rule: this fails the
// day one changes without the other being a conscious decision.
func TestTrackingTypeBackfillMatchesDefault(t *testing.T) {
	conn := testDB(t)
	fixture := []struct{ name, category, slug string }{
		{"Run", "cardio", "running"},
		{"Row", "cardio", "rowing"},
		{"Hamstring Stretch", "stretching", "hamstring-stretch"},
		{"Plank", "strength", "plank"},
		{"Push-up to Side Plank", "strength", "push-up-to-side-plank"},
		{"Bench Press", "strength", "bench-press"},
		{"Box Jump", "plyometrics", "box-jump"},
		{"Slugless", "strength", ""},
	}
	for _, f := range fixture {
		mustExec(t, conn, `INSERT INTO exercises (name, category, slug) VALUES (?, ?, NULLIF(?, ''))`, f.name, f.category, f.slug)
	}
	mustExec(t, conn, `UPDATE exercises SET tracking_type = 'weight_reps'`)
	mustExec(t, conn, `DELETE FROM migration_flags WHERE name = 'tracking_type_backfill'`)

	if err := db.BuildSchema(); err != nil {
		t.Fatal(err)
	}
	for _, f := range fixture {
		var got string
		if err := conn.QueryRow(`SELECT tracking_type FROM exercises WHERE name = ?`, f.name).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if want := DefaultTrackingType(f.category, f.slug); got != want {
			t.Errorf("%s: backfilled %q, DefaultTrackingType says %q", f.name, got, want)
		}
	}
}

func TestTrackingTypeMigrationIdempotent(t *testing.T) {
	conn := testDB(t)
	mustExec(t, conn, `INSERT INTO exercises (name, category) VALUES ('Run', 'cardio')`)
	// A user's later choice on a custom row must survive the next boot: the backfill runs once.
	mustExec(t, conn, `UPDATE exercises SET tracking_type = 'time' WHERE name = 'Run'`)
	for i := 0; i < 2; i++ {
		if err := db.BuildSchema(); err != nil {
			t.Fatal(err)
		}
	}
	var got string
	conn.QueryRow(`SELECT tracking_type FROM exercises WHERE name = 'Run'`).Scan(&got)
	if got != TrackingTime {
		t.Errorf("tracking_type = %q after re-running the migration, want it left alone (time)", got)
	}
}

func TestCatalogSyncWritesTrackingType(t *testing.T) {
	conn := testDB(t)
	s := NewExerciseStore(conn)
	run := catalogExercise("u-run", "Running")
	run.Category = "cardio"
	plank := catalogExercise("u-plank", "Plank")
	plank.Slug = "plank"
	bench := catalogExercise("u-bench", "Bench Press")
	if _, err := s.Materialize([]oedb.Exercise{run, plank, bench}, "https://oedb.test", "en"); err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]string{"Running": TrackingDistanceTime, "Plank": TrackingTime, "Bench Press": TrackingWeightReps} {
		var got string
		conn.QueryRow(`SELECT tracking_type FROM exercises WHERE name = ?`, name).Scan(&got)
		if got != want {
			t.Errorf("%s: tracking_type %q, want %q", name, got, want)
		}
	}

	// An upstream category change corrects the row on the next sync.
	run.Category = "strength"
	if _, err := s.Materialize([]oedb.Exercise{run}, "https://oedb.test", "en"); err != nil {
		t.Fatal(err)
	}
	var got string
	conn.QueryRow(`SELECT tracking_type FROM exercises WHERE name = 'Running'`).Scan(&got)
	if got != TrackingWeightReps {
		t.Errorf("after the category changed: %q, want weight_reps", got)
	}
}

func TestCatalogSyncKeepsUserOverride(t *testing.T) {
	conn := testDB(t)
	s := NewExerciseStore(conn)
	uid := seedAccount(t, conn, "o@x.com", 0)
	ex := catalogExercise("u-carry", "Farmer Carry")
	out, err := s.Materialize([]oedb.Exercise{ex}, "https://oedb.test", "en")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetTrackingOverride(uid, out[0].ID, TrackingDistanceTime, "en"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Materialize([]oedb.Exercise{ex}, "https://oedb.test", "en"); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get(out[0].ID, "en", uid)
	if err != nil {
		t.Fatal(err)
	}
	if got.TrackingType != TrackingDistanceTime || !got.TrackingTypeOverridden {
		t.Errorf("after a sync: %q overridden=%v, want the override kept", got.TrackingType, got.TrackingTypeOverridden)
	}
}

func TestSetTrackingOverride_OwnTypeClearsOverride(t *testing.T) {
	conn := testDB(t)
	s := NewExerciseStore(conn)
	uid := seedAccount(t, conn, "own@x.com", 0)
	out, err := s.Materialize([]oedb.Exercise{catalogExercise("u-carry2", "Suitcase Carry")}, "https://oedb.test", "en")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetTrackingOverride(uid, out[0].ID, TrackingTime, "en"); err != nil {
		t.Fatal(err)
	}
	got, err := s.SetTrackingOverride(uid, out[0].ID, TrackingWeightReps, "en")
	if err != nil {
		t.Fatal(err)
	}
	if got.TrackingType != TrackingWeightReps || got.TrackingTypeOverridden {
		t.Errorf("got %q overridden=%v, want weight_reps not overridden", got.TrackingType, got.TrackingTypeOverridden)
	}
	var n int
	conn.QueryRow(`SELECT COUNT(*) FROM exercise_tracking_overrides WHERE user_id = ?`, uid).Scan(&n)
	if n != 0 {
		t.Errorf("%d override rows left, want 0", n)
	}
}
