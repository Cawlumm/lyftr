package stores

import (
	"encoding/json"
	"testing"
)

func TestExportAndRestoreKeepWhetherTargetsWereChosen(t *testing.T) {
	conn := testDB(t)
	field := func(uid int64) any {
		t.Helper()
		var out map[string]any
		if err := json.Unmarshal(exportBytes(t, conn, uid), &out); err != nil {
			t.Fatal(err)
		}
		return out["settings"].(map[string]any)["targets_chosen"]
	}
	handed := `"calorie_target":2000,"protein_target":150,"carb_target":250,"fat_target":65`
	for name, tc := range map[string]struct {
		settings string
		want     bool
	}{
		"none":  {handed + `,"targets_chosen":false`, false},
		"some":  {handed + `,"targets_chosen":true`, true},
		"older": {handed, true},
	} {
		uid := restoreUser(t, conn, name+"@x.com")
		if got := field(uid); got != false {
			t.Errorf("%s before: %v", name, got)
		}
		restore(t, conn, uid, []byte(`{"schema_version":1,"settings":{`+tc.settings+`}}`))
		if got := field(uid); got != tc.want {
			t.Errorf("%s: %v, want %v", name, got, tc.want)
		}
		// Round trip.
		again := restoreUser(t, conn, name+"2@x.com")
		restore(t, conn, again, exportBytes(t, conn, uid))
		if got := field(again); got != tc.want {
			t.Errorf("%s again: %v, want %v", name, got, tc.want)
		}
	}
}
