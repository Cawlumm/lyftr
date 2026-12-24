package controllers

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/gin-gonic/gin"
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
	// The app sends the offset of wherever it is edited from.
	c, w := newContext(uid, http.MethodPatch, "/", map[string]any{"name": "Rice", "meal": "lunch", "logged_at": "2026-05-01T05:00:00Z", "tz_offset_minutes": 60})
	setParam(c, "id", fmt.Sprint(f["id"]))
	th.UpdateFoodLog(c)
	if w.Code != http.StatusOK {
		t.Fatalf("edit %d %s", w.Code, w.Body)
	}
	if offset() != -240 {
		t.Errorf("an edit that did not move the entry changed its offset to %d", offset())
	}
	edit("2026-05-02T05:00:00Z")
	if offset() != 540 {
		t.Errorf("moved entry offset %d, want the account's 540", offset())
	}
}

// The app knows only the day of an entry it files for another one, and stamps it at local noon,
// as it stamped every entry before it sent the time.
func TestUsualFoodAtNoonGoesByItsMeal(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	noon := func(name, day, meal string) {
		t.Helper()
		c, w := newContext(uid, http.MethodPost, "/api/v1/food", map[string]any{
			"name": name, "meal": meal, "calories": 100, "logged_at": day + "T09:00:00.000Z", "logged_on": day, "tz_offset_minutes": 180,
		})
		th.LogFood(c)
		if w.Code != http.StatusCreated {
			t.Fatalf("log %d %s", w.Code, w.Body)
		}
	}
	noon("Porridge", "2026-05-08", "breakfast")
	noon("Sandwich", "2026-05-08", "lunch")
	noon("Curry", "2026-05-08", "dinner")
	noon("Nuts", "2026-05-08", "snacks")
	// A real time of day counts for what it says, whatever the meal.
	logFood(t, uid, "Toast", "2026-05-09T05:00:07Z", 180, 1, false)
	for hour, want := range map[int]string{8: "Toast:1 Porridge:1 ", 12: "Sandwich:1 ", 19: "Curry:1 ", 23: "Nuts:1 "} {
		if got := names(usualFor(t, uid, fmt.Sprintf("date=2026-05-10&hour=%d", hour))["usual"]); got != want {
			t.Errorf("at %d: %q, want %q", hour, got, want)
		}
	}
}

func TestOwnFoodIsChangedOnlyByItself(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	logged := logFood(t, uid, "Bread", "2026-05-09T05:00:07Z", 0, 1, true)
	send := func(method string, h gin.HandlerFunc, id any, extra map[string]any) {
		t.Helper()
		body := map[string]any{"name": "Bread", "meal": "lunch", "calories": 900, "servings": 9, "logged_at": "2026-05-09T06:00:07Z", "logged_on": "2026-05-09"}
		for k, v := range extra {
			body[k] = v
		}
		c, w := newContext(uid, method, "/api/v1/food", body)
		setParam(c, "id", fmt.Sprint(id))
		h(c)
		if w.Code >= 300 {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
	}
	own := func() string { return names(usualFor(t, uid, "date=2026-05-10&hour=8")["own"]) }

	send(http.MethodPost, th.LogFood, 0, map[string]any{"barcode": "4006381333931"})
	send(http.MethodPost, th.LogFood, 0, map[string]any{"barcode": "4006381333931", "own": true})
	send(http.MethodPatch, th.UpdateFoodLog, logged["id"], nil)
	if got := own(); got != "Bread:1 " {
		t.Errorf("own food overwritten: %q", got)
	}
	send(http.MethodPatch, th.UpdateFoodLog, logged["id"], map[string]any{"own": true})
	if got := own(); got != "Bread:9 " {
		t.Errorf("own food not updated by its own edit: %q", got)
	}
}
