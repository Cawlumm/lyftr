package controllers

import (
	"net/http"
	"reflect"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
)

func putPreferences(t *testing.T, uid int64, body map[string]any) (int, map[string]any) {
	t.Helper()
	code, resp := putSettings(t, uid, body)
	data, _ := resp["data"].(map[string]any)
	return code, data
}

func TestSettingsPreferences(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	bar := func(set any) any { return set.(map[string]any)["bar"] }
	sizes := func(set any) any { return set.(map[string]any)["sizes"] }

	_, got := putPreferences(t, uid, map[string]any{"display_name": "x"})
	if bar(got["plates_lbs"]) != 45.0 || bar(got["plates_kg"]) != 20.0 || got["food_hidden"] != false || got["weight_hidden"] != false || got["less_motion"] != false {
		t.Fatalf("defaults: %v", got)
	}
	putPreferences(t, uid, map[string]any{"plates_kg": map[string]any{"bar": 15, "sizes": []float64{5, 20, 5}}, "food_hidden": true, "weight_hidden": true})
	_, got = putPreferences(t, uid, map[string]any{"less_motion": true})
	if bar(got["plates_kg"]) != 15.0 || !reflect.DeepEqual(sizes(got["plates_kg"]), []any{20.0, 5.0}) || bar(got["plates_lbs"]) != 45.0 || got["food_hidden"] != true || got["weight_hidden"] != true || got["less_motion"] != true {
		t.Fatalf("one field at a time: %v", got)
	}
	_, got = putPreferences(t, uid, map[string]any{"food_hidden": false})
	if got["food_hidden"] != false || got["weight_hidden"] != true || got["less_motion"] != true {
		t.Fatalf("off again: %v", got)
	}
	_, got = putPreferences(t, uid, map[string]any{"weight_hidden": false})
	if got["weight_hidden"] != false || got["less_motion"] != true {
		t.Fatalf("weight shown again: %v", got)
	}
	if code, _ := putPreferences(t, uid, map[string]any{"plates_lbs": map[string]any{"bar": 45, "sizes": []float64{-5}}}); code != http.StatusBadRequest {
		t.Fatalf("negative plate = %d", code)
	}
	var stored string
	if err := db.DB.QueryRow(`SELECT plates_lbs FROM user_settings WHERE user_id = ?`, uid).Scan(&stored); err != nil || stored != "" {
		t.Fatalf("lbs set was written without being sent: %q %v", stored, err)
	}
}
