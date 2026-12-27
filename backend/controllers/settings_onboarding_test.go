package controllers

import (
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/models"
	"net/http"
	"testing"
	"time"
)

func putSettings(t *testing.T, uid int64, body map[string]any) (int, map[string]any) {
	t.Helper()
	c, w := newContext(uid, http.MethodPut, "/api/v1/settings", body)
	th.UpdateSettings(c)
	return w.Code, decodeResponse(t, w)
}

func TestSettings_newUserIsNotOnboarded(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	// createTestUser inserts no settings row: the defaults carry the new fields.
	c, w := newContext(uid, http.MethodGet, "/api/v1/settings", nil)
	th.GetSettings(c)
	d := settingsData(t, w)
	if v, ok := d["onboarded_at"]; !ok || v != nil {
		t.Errorf("onboarded_at = %v (present %v), want null", v, ok)
	}
	assertStr(t, d, "goal", "")
	assertStr(t, d, "experience", "")
	assertNum(t, d, "days_per_week", 0)
	if eq, ok := d["equipment"].([]any); !ok || len(eq) != 0 {
		t.Errorf("equipment = %v, want []", d["equipment"])
	}

	// A row made the way registration makes one is NULL too.
	if _, err := th.s.User.UpsertSettings(uid, models.UpdateSettingsRequest{}); err != nil {
		t.Fatal(err)
	}
	c, w = newContext(uid, http.MethodGet, "/api/v1/settings", nil)
	th.GetSettings(c)
	if v := settingsData(t, w)["onboarded_at"]; v != nil {
		t.Errorf("onboarded_at after an unrelated write = %v, want null", v)
	}
}

func TestSettings_onboardingRoundTrip(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	code, body := putSettings(t, uid, map[string]any{
		"goal": "build_muscle", "experience": "some", "days_per_week": 4,
		"equipment": []string{"barbell", "dumbbell"},
	})
	if code != 200 {
		t.Fatalf("code %d: %v", code, body)
	}
	d := body["data"].(map[string]any)
	assertStr(t, d, "goal", "build_muscle")
	assertStr(t, d, "experience", "some")
	assertNum(t, d, "days_per_week", 4)
	if d["onboarded_at"] != nil {
		t.Errorf("answers alone must not finish onboarding: %v", d["onboarded_at"])
	}

	// A partial write leaves the answers, and the weight unit default is untouched.
	_, body = putSettings(t, uid, map[string]any{"weight_unit": "kg"})
	d = body["data"].(map[string]any)
	assertStr(t, d, "goal", "build_muscle")
	assertNum(t, d, "days_per_week", 4)
	if eq := d["equipment"].([]any); len(eq) != 2 || eq[0] != "barbell" {
		t.Errorf("equipment = %v", eq)
	}

	// done: false changes nothing; true stamps the server's clock.
	_, body = putSettings(t, uid, map[string]any{"onboarding_done": false})
	if body["data"].(map[string]any)["onboarded_at"] != nil {
		t.Error("onboarding_done:false must leave onboarded_at unset")
	}
	before := time.Now().UTC().Add(-2 * time.Second)
	_, body = putSettings(t, uid, map[string]any{"onboarding_done": true})
	at, _ := body["data"].(map[string]any)["onboarded_at"].(string)
	got, err := time.Parse(time.RFC3339, at)
	if err != nil || got.Before(before) || got.After(time.Now().UTC().Add(2*time.Second)) {
		t.Fatalf("onboarded_at = %q (%v), want now", at, err)
	}
	// Idempotent, and false afterwards does not un-finish.
	_, body = putSettings(t, uid, map[string]any{"onboarding_done": true})
	if body["data"].(map[string]any)["onboarded_at"] != at {
		t.Error("a second done must keep the first time")
	}
	_, body = putSettings(t, uid, map[string]any{"onboarding_done": false})
	if body["data"].(map[string]any)["onboarded_at"] != at {
		t.Error("done:false must not clear onboarded_at")
	}

	// Explicit clears.
	code, body = putSettings(t, uid, map[string]any{"goal": "", "days_per_week": 0, "equipment": []string{}})
	if code != 200 {
		t.Fatalf("clear refused: %d %v", code, body)
	}
	d = body["data"].(map[string]any)
	assertStr(t, d, "goal", "")
	assertNum(t, d, "days_per_week", 0)
	if eq, ok := d["equipment"].([]any); !ok || len(eq) != 0 {
		t.Errorf("equipment = %v, want []", d["equipment"])
	}
}

func TestSettings_clientCannotSendOnboardedAt(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	_, body := putSettings(t, uid, map[string]any{"onboarded_at": "2001-01-01T00:00:00Z"})
	if body["data"].(map[string]any)["onboarded_at"] != nil {
		t.Error("a client time was accepted")
	}
}

func TestSettings_onboardingRefusals(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	cases := map[string]map[string]any{
		"bad goal":            {"goal": "get_swole"},
		"bad experience":      {"experience": "expert"},
		"days 8":              {"days_per_week": 8},
		"days -1":             {"days_per_week": -1},
		"equipment off list":  {"equipment": []string{"barbell", "jetpack"}},
		"equipment empty str": {"equipment": []string{""}},
		"equipment duplicate": {"equipment": []string{"barbell", "barbell"}},
		"equipment too many":  {"equipment": []string{"a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m"}},
	}
	for name, body := range cases {
		code, resp := putSettings(t, uid, body)
		if code < 400 || code >= 500 {
			t.Errorf("%s: code %d, want 4xx: %v", name, code, resp)
		}
	}
	c, w := newContext(uid, http.MethodGet, "/api/v1/settings", nil)
	th.GetSettings(c)
	d := settingsData(t, w)
	assertStr(t, d, "goal", "")
	assertNum(t, d, "days_per_week", 0)
}

func TestSettings_equipmentAcceptsEveryTaxonomySlug(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	all := []string{"body-only", "barbell", "dumbbell", "machine", "cable", "kettlebells", "bands",
		"medicine-ball", "e-z-curl-bar", "exercise-ball", "foam-roll", "other"}
	code, resp := putSettings(t, uid, map[string]any{"equipment": all})
	if code != 200 {
		t.Fatalf("code %d: %v", code, resp)
	}
}

func TestSettings_registeredUserIsNotOnboarded(t *testing.T) {
	setupTestDB(t)
	uid, err := th.s.User.Create("fresh@example.com", "hash", nil)
	if err != nil {
		t.Fatal(err)
	}
	var at *string
	if err := db.DB.QueryRow(`SELECT onboarded_at FROM user_settings WHERE user_id = ?`, uid).Scan(&at); err != nil || at != nil {
		t.Errorf("onboarded_at = %v (%v), want NULL for a new account", at, err)
	}
}
