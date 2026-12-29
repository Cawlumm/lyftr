package routes

import (
	"net/http"
	"testing"
)

func TestSettingsSayWhetherTargetsWereChosen(t *testing.T) {
	a := newAPI(t)
	token, _ := a.register("targets@example.com")
	chosen := func(method string, body any) any {
		t.Helper()
		code, out := a.do(method, "/api/v1/settings", token, body)
		if code != http.StatusOK {
			t.Fatalf("%s settings = %d %v", method, code, out)
		}
		return data(out)["targets_chosen"]
	}
	if got := chosen("GET", nil); got != false {
		t.Errorf("new account: %v", got)
	}
	// Saving something else chooses nothing, and the app cannot set it.
	if got := chosen("PUT", map[string]any{"display_name": "Sam", "targets_chosen": true}); got != false {
		t.Errorf("after another setting: %v", got)
	}
	// The numbers the account was handed, typed: a choice.
	if got := chosen("PUT", map[string]any{"calorie_target": 2000, "protein_target": 150, "carb_target": 250, "fat_target": 65}); got != true {
		t.Errorf("after saving the defaults: %v", got)
	}
	if got := chosen("PUT", map[string]any{"weight_unit": "kg"}); got != true {
		t.Errorf("stays chosen: %v", got)
	}

	token, _ = a.register("partial@example.com")
	if got := chosen("PUT", map[string]any{"protein_target": 180}); got != true {
		t.Errorf("one target saved: %v", got)
	}
}
