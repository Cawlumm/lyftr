package controllers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
)

// A starter plan is marked and nothing else is, also for a request that asks to be. The export carries
// the mark.
func TestOnlyAStarterPlanIsMarked(t *testing.T) {
	setupTestDB(t)
	seedStarterCatalog(t)
	uid := createTestUser(t)

	_, made := postStarter(t, uid, starterBody(starterClientID))
	if p := made["data"].(map[string]any); p["starter"] != true {
		t.Fatalf("starter plan = %v", p["starter"])
	}
	c, w := newContext(uid, http.MethodPost, "/api/v1/programs", map[string]any{"name": "Own", "days": []any{}, "starter": true})
	th.CreateProgram(c)
	if p, ok := decodeResponse(t, w)["data"].(map[string]any); !ok || p["starter"] != nil {
		t.Fatalf("own routine = %d %s", w.Code, w.Body)
	}

	var file bytes.Buffer
	c, w = newContext(uid, http.MethodGet, "/api/v1/export", nil)
	th.ExportData(c)
	file.Write(w.Body.Bytes())
	var exported struct {
		Programs []map[string]any `json:"programs"`
	}
	if err := json.Unmarshal(file.Bytes(), &exported); err != nil || len(exported.Programs) != 2 {
		t.Fatalf("export: %v %s", err, file.String())
	}
	for _, p := range exported.Programs {
		if (p["starter"] == true) != (p["name"] != "Own") {
			t.Errorf("exported %v: starter %v", p["name"], p["starter"])
		}
	}
	var marked int
	if err := db.DB.QueryRow(`SELECT COUNT(*) FROM programs WHERE starter = 1`).Scan(&marked); err != nil || marked != 1 {
		t.Fatalf("marked %d %v", marked, err)
	}
}
