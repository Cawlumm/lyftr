package controllers

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
)

func logFood(t *testing.T, uid int64, name, at string, offset, servings int, own bool) map[string]any {
	t.Helper()
	c, w := newContext(uid, http.MethodPost, "/api/v1/food", map[string]any{
		"name": name, "meal": "breakfast", "calories": 100 * servings, "servings": servings,
		"logged_at": at, "logged_on": at[:10], "tz_offset_minutes": offset, "own": own,
	})
	th.LogFood(c)
	if w.Code != http.StatusCreated {
		t.Fatalf("log %d %s", w.Code, w.Body)
	}
	return decodeResponse(t, w)["data"].(map[string]any)
}

func usualFor(t *testing.T, uid int64, query string) map[string]any {
	t.Helper()
	c, w := newContext(uid, http.MethodGet, "/api/v1/food/usual?"+query, nil)
	th.GetUsualFood(c)
	if w.Code != http.StatusOK {
		t.Fatalf("usual %d %s", w.Code, w.Body)
	}
	return decodeResponse(t, w)["data"].(map[string]any)
}

func names(v any) string {
	out := ""
	for _, f := range v.([]any) {
		m := f.(map[string]any)
		out += fmt.Sprintf("%v:%v ", m["name"], m["servings"])
	}
	return out
}

func TestUsualFood(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	// 05:00 UTC at +180 is 08:00 on the wall.
	logFood(t, uid, "Oats", "2026-05-01T05:00:00Z", 180, 1, false)
	logFood(t, uid, "Oats", "2026-05-02T05:00:00Z", 180, 1, false)
	logFood(t, uid, "Eggs", "2026-05-09T06:00:00Z", 180, 1, true)
	logFood(t, uid, "Soup", "2026-05-09T17:00:00Z", 180, 1, false) // 20:00
	logFood(t, uid, "Oats", "2026-05-09T11:00:00Z", 180, 3, false) // 14:00: only the amount counts
	logFood(t, uid, "Old", "2026-03-01T05:00:00Z", 180, 1, false)  // more than six weeks ago

	got := usualFor(t, uid, "date=2026-05-10&hour=8")
	if n := names(got["usual"]); n != "Oats:3 Eggs:1 " {
		t.Errorf("usual %q", n)
	}
	if n := names(got["yesterday"]); n != "Eggs:1 Oats:3 Soup:1 " {
		t.Errorf("yesterday %q", n)
	}
	if n := names(got["own"]); n != "Eggs:1 " {
		t.Errorf("own %q", n)
	}
	if n := names(usualFor(t, uid, "date=2026-05-10&hour=21")["usual"]); n != "Soup:1 " {
		t.Errorf("evening %q", n)
	}

	// A kept food follows the amount last logged, and goes only when removed.
	logFood(t, uid, "Eggs", "2026-05-10T05:00:00Z", 180, 2, false)
	own := usualFor(t, uid, "date=2026-05-10&hour=8")["own"].([]any)
	if names(own) != "Eggs:2 " {
		t.Errorf("own after %q", names(own))
	}
	id := fmt.Sprint(own[0].(map[string]any)["id"])
	for _, want := range []int{http.StatusOK, http.StatusNotFound} {
		c, w := newContext(uid, http.MethodDelete, "/", nil)
		setParam(c, "id", id)
		th.DeleteOwnFood(c)
		if w.Code != want {
			t.Errorf("delete own = %d, want %d", w.Code, want)
		}
	}
}

func TestFoodEntryOffset(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	setUserTimezone(t, uid, "Asia/Tokyo")
	f := logFood(t, uid, "Rice", "2026-05-01T05:00:00Z", -240, 1, false)
	offset := func() (v int) {
		if err := db.DB.QueryRow(`SELECT tz_offset_minutes FROM food_logs WHERE id = ?`, f["id"]).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	edit := func(at string) {
		c, w := newContext(uid, http.MethodPatch, "/", map[string]any{"name": "Rice", "meal": "lunch", "logged_at": at})
		setParam(c, "id", fmt.Sprint(f["id"]))
		th.UpdateFoodLog(c)
		if w.Code != http.StatusOK {
			t.Fatalf("edit %d %s", w.Code, w.Body)
		}
	}
	edit("2026-05-01T05:00:00Z")
	if offset() != -240 {
		t.Errorf("an edit that did not move the entry changed its offset to %d", offset())
	}
	edit("2026-05-02T05:00:00Z")
	if offset() != 540 {
		t.Errorf("moved entry offset %d, want the account's 540", offset())
	}
}
