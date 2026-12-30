package stores

import (
	"bytes"
	"os"
	"testing"
)

// The phone's backup file is the account export with extra fields. This is the file the app's
// backupFile.test.ts holds its writer to; a server takes all of it, once.
func TestRestoreTakesAPhonesBackupFile(t *testing.T) {
	file, err := os.ReadFile("../../packages/shared/src/phone/fixtures/backup-v1.json")
	if err != nil {
		t.Fatal(err)
	}
	// As a file written before weight_hidden: the field taken out, so it restores with weight
	// still showing.
	older := bytes.Replace(file, []byte("\"weight_hidden\": false,"), nil, 1)
	if len(older) == len(file) {
		t.Fatal("weight_hidden not found in the fixture")
	}
	conn := testDB(t)
	// The catalogue the file was made with (phone/testing/catalogue.ts), as far as it names it.
	for _, n := range []string{"1", "2", "3", "4", "5"} {
		mustExec(t, conn, `INSERT INTO exercises (name, oedb_id) VALUES (?, ?)`, "Listed "+n, "00000000-0000-4000-8000-00000000000"+n)
	}
	uid := restoreUser(t, conn, "phone@x.com")

	res := restore(t, conn, uid, older)
	if len(res.Refusals) != 0 || res.CreatedExercises != 0 || res.Settings != SettingsApplied {
		t.Fatalf("refusals %+v, created %d, settings %s", res.Refusals, res.CreatedExercises, res.Settings)
	}
	for kind, want := range map[string]int{
		"custom_exercises": 1, "tracking_overrides": 1, "programs": 1, "workouts": 1,
		"weight_logs": 1, "food_logs": 1, "saved_foods": 1, "own_foods": 2,
	} {
		if got := res.Counts[kind].Added; got != want {
			t.Errorf("%s: added %d, want %d", kind, got, want)
		}
	}
	for kind, n := range restore(t, conn, uid, older).Counts {
		if n.Added != 0 {
			t.Errorf("%s: added %d the second time", kind, n.Added)
		}
	}
	// The file had no weight_hidden: it restores with weight still showing.
	var hidden int
	if err := conn.QueryRow(`SELECT weight_hidden FROM user_settings WHERE user_id = ?`, uid).Scan(&hidden); err != nil || hidden != 0 {
		t.Errorf("weight_hidden = %d (%v), want 0", hidden, err)
	}
}
