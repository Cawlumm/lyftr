package controllers

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/utils"
)

const (
	logID1 = "5b1f7d0a-2f6e-4c1b-9a47-0c3e8d6b1a11"
	logID2 = "7c2a9e31-4d58-4f0b-8b62-1d4f9e7c2b22"
)

func foodBody(clientID string) map[string]any {
	b := map[string]any{"name": "Oats", "meal": "breakfast", "calories": 150.0, "logged_on": "2026-12-01"}
	if clientID != "" {
		b["client_id"] = clientID
	}
	return b
}

func weightBody(w float64, day, clientID string) map[string]any {
	b := map[string]any{"weight": w, "logged_on": day}
	if clientID != "" {
		b["client_id"] = clientID
	}
	return b
}

func postFood(t *testing.T, uid int64, body map[string]any) (int, map[string]any) {
	t.Helper()
	c, w := newContext(uid, http.MethodPost, "/api/v1/food", body)
	th.LogFood(c)
	return w.Code, decodeResponse(t, w)
}

func postWeight(t *testing.T, uid int64, body map[string]any) (int, map[string]any) {
	t.Helper()
	c, w := newContext(uid, http.MethodPost, "/api/v1/weight", body)
	th.LogWeight(c)
	return w.Code, decodeResponse(t, w)
}

func logIDOf(resp map[string]any) any { return resp["data"].(map[string]any)["id"] }

func TestLogFood_ClientIDReplayReturnsSameEntry(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	code, first := postFood(t, uid, foodBody(logID1))
	if code != http.StatusCreated {
		t.Fatalf("first save = %d %v", code, first)
	}
	if first["data"].(map[string]any)["client_id"] != logID1 {
		t.Errorf("response client_id = %v, want %s", first["data"].(map[string]any)["client_id"], logID1)
	}
	changed := foodBody(logID1)
	changed["calories"] = 999.0
	code, again := postFood(t, uid, changed)
	if code != http.StatusOK || logIDOf(again) != logIDOf(first) {
		t.Fatalf("replay = %d %v, want 200 with the first entry", code, again)
	}
	if again["data"].(map[string]any)["calories"] != 150.0 {
		t.Errorf("replay rewrote the entry: %v", again["data"])
	}
	if n := count(t, `SELECT COUNT(*) FROM food_logs`); n != 1 {
		t.Errorf("food_logs = %d, want 1", n)
	}
}

func TestLogFood_ClientIDScopedPerUser(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	other := insertUser(t, "other@example.com")

	postFood(t, uid, foodBody(logID1))
	if code, resp := postFood(t, other, foodBody(logID1)); code != http.StatusCreated {
		t.Errorf("another user's save with the same client_id = %d %v, want 201", code, resp)
	}
	if n := count(t, `SELECT COUNT(*) FROM food_logs`); n != 2 {
		t.Errorf("food_logs = %d, want 2", n)
	}
}

func TestLogFood_InvalidClientID(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	for _, bad := range []string{"not-a-uuid", "5B1F7D0A-2F6E-4C1B-9A47-0C3E8D6B1A11"} {
		code, resp := postFood(t, uid, foodBody(bad))
		if code != http.StatusUnprocessableEntity || resp["code"] != "INVALID_CLIENT_ID" {
			t.Errorf("client_id %q = %d %v, want 422 INVALID_CLIENT_ID", bad, code, resp)
		}
	}
	if n := count(t, `SELECT COUNT(*) FROM food_logs`); n != 0 {
		t.Errorf("food_logs = %d, want 0", n)
	}
}

func TestLogFood_NoClientIDStoresNull(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	for i := 0; i < 2; i++ {
		if code, resp := postFood(t, uid, foodBody("")); code != http.StatusCreated {
			t.Fatalf("save %d = %d %v", i, code, resp)
		}
	}
	if n := count(t, `SELECT COUNT(*) FROM food_logs WHERE client_id IS NULL`); n != 2 {
		t.Errorf("rows with a NULL client_id = %d, want 2", n)
	}
}

func TestLogFood_ReplayAfterDeleteIs410(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	_, first := postFood(t, uid, foodBody(logID1))
	c, w := newContext(uid, http.MethodDelete, "/api/v1/food/x", nil)
	setParam(c, "id", fmt.Sprint(logIDOf(first)))
	th.DeleteFoodLog(c)
	if w.Code != http.StatusOK {
		t.Fatalf("delete = %d", w.Code)
	}
	code, again := postFood(t, uid, foodBody(logID1))
	if code != http.StatusGone || again["code"] != "ENTRY_DELETED" {
		t.Fatalf("retry after delete = %d %v, want 410 ENTRY_DELETED", code, again)
	}
	if n := count(t, `SELECT COUNT(*) FROM food_logs`); n != 0 {
		t.Errorf("food_logs = %d, want 0: the retry re-created a deleted entry", n)
	}
}

func TestUpdateFood_IgnoresClientID(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	_, first := postFood(t, uid, foodBody(logID1))
	body := foodBody(logID2)
	body["name"] = "Porridge"
	c, w := newContext(uid, http.MethodPatch, "/api/v1/food/x", body)
	setParam(c, "id", fmt.Sprint(logIDOf(first)))
	th.UpdateFoodLog(c)
	if w.Code != http.StatusOK {
		t.Fatalf("update = %d %s", w.Code, w.Body.String())
	}
	if got := decodeResponse(t, w)["data"].(map[string]any); got["name"] != "Porridge" || got["client_id"] != logID1 {
		t.Errorf("after update = %v, want the new name and the original client_id", got)
	}
	// Not validated either: a PATCH from a client that echoes junk still saves.
	body["client_id"] = "junk"
	c, w = newContext(uid, http.MethodPatch, "/api/v1/food/x", body)
	setParam(c, "id", fmt.Sprint(logIDOf(first)))
	th.UpdateFoodLog(c)
	if w.Code != http.StatusOK {
		t.Errorf("update with a junk client_id = %d, want 200", w.Code)
	}
}

func TestLogWeight_ClientIDReplayDoesNotRewrite(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	code, first := postWeight(t, uid, weightBody(180, "2026-12-01", logID1))
	if code != http.StatusCreated {
		t.Fatalf("first save = %d %v", code, first)
	}
	code, again := postWeight(t, uid, weightBody(150, "2026-12-01", logID1))
	if code != http.StatusOK || logIDOf(again) != logIDOf(first) {
		t.Fatalf("replay = %d %v, want 200 with the first entry", code, again)
	}
	if again["data"].(map[string]any)["weight"] != 180.0 {
		t.Errorf("replay rewrote the weight: %v", again["data"])
	}
	if n := count(t, `SELECT COUNT(*) FROM weight_logs`); n != 1 {
		t.Errorf("weight_logs = %d, want 1", n)
	}
}

func TestLogWeight_SupersededClientIDIs410(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	postWeight(t, uid, weightBody(180, "2026-12-01", logID1))
	code, second := postWeight(t, uid, weightBody(179, "2026-12-01", logID2))
	if code != http.StatusCreated {
		t.Fatalf("same-day overwrite = %d %v, want 201", code, second)
	}
	if got := second["data"].(map[string]any)["client_id"]; got != logID2 {
		t.Errorf("the row's client_id = %v, want the new one", got)
	}
	code, again := postWeight(t, uid, weightBody(180, "2026-12-01", logID1))
	if code != http.StatusGone || again["code"] != "ENTRY_DELETED" {
		t.Fatalf("retry of the overwritten save = %d %v, want 410 ENTRY_DELETED", code, again)
	}
	if n := count(t, `SELECT COUNT(*) FROM weight_logs`); n != 1 {
		t.Errorf("weight_logs = %d, want 1", n)
	}
	// A save with no client_id over a row that holds one frees that id the same way.
	postWeight(t, uid, weightBody(178, "2026-12-01", ""))
	if code, _ := postWeight(t, uid, weightBody(178, "2026-12-01", logID2)); code != http.StatusGone {
		t.Errorf("retry of an id overwritten by a plain save = %d, want 410", code)
	}
}

func TestLogWeight_ReplayAfterDeleteIs410(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	_, first := postWeight(t, uid, weightBody(180, "2026-12-01", logID1))
	c, w := newContext(uid, http.MethodDelete, "/api/v1/weight/x", nil)
	setParam(c, "id", fmt.Sprint(logIDOf(first)))
	th.DeleteWeightLog(c)
	if w.Code != http.StatusOK {
		t.Fatalf("delete = %d", w.Code)
	}
	code, again := postWeight(t, uid, weightBody(180, "2026-12-01", logID1))
	if code != http.StatusGone || again["code"] != "ENTRY_DELETED" {
		t.Fatalf("retry after delete = %d %v, want 410 ENTRY_DELETED", code, again)
	}
	if n := count(t, `SELECT COUNT(*) FROM weight_logs`); n != 0 {
		t.Errorf("weight_logs = %d, want 0", n)
	}
}

func TestLogWeight_InvalidClientID(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	code, resp := postWeight(t, uid, weightBody(180, "2026-12-01", "nope"))
	if code != http.StatusUnprocessableEntity || resp["code"] != "INVALID_CLIENT_ID" {
		t.Errorf("= %d %v, want 422 INVALID_CLIENT_ID", code, resp)
	}
}

func TestUpdateWeight_DedupTombstonesDroppedRow(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)

	_, a := postWeight(t, uid, weightBody(180, "2026-12-01", logID1))
	postWeight(t, uid, weightBody(181, "2026-12-02", logID2))
	// Moving the first entry onto the second's day drops the second.
	c, w := newContext(uid, http.MethodPut, "/api/v1/weight/x", weightBody(180, "2026-12-02", ""))
	setParam(c, "id", fmt.Sprint(logIDOf(a)))
	th.UpdateWeightLog(c)
	if w.Code != http.StatusOK {
		t.Fatalf("update = %d %s", w.Code, w.Body.String())
	}
	if n := count(t, `SELECT COUNT(*) FROM weight_logs`); n != 1 {
		t.Fatalf("weight_logs = %d, want 1", n)
	}
	code, again := postWeight(t, uid, weightBody(181, "2026-12-02", logID2))
	if code != http.StatusGone || again["code"] != "ENTRY_DELETED" {
		t.Errorf("retry of the dropped row's save = %d %v, want 410", code, again)
	}
	if code, _ := postWeight(t, uid, weightBody(180, "2026-12-01", logID1)); code != http.StatusOK {
		t.Errorf("replay of the surviving row's save = %d, want 200", code)
	}
}

func TestDeleteAccount_DropsLogTombstones(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	_, f := postFood(t, uid, foodBody(logID1))
	c, w := newContext(uid, http.MethodDelete, "/api/v1/food/x", nil)
	setParam(c, "id", fmt.Sprint(logIDOf(f)))
	th.DeleteFoodLog(c)
	if n := count(t, `SELECT COUNT(*) FROM deleted_log_client_ids WHERE user_id = ?`, uid); n != 1 || w.Code != http.StatusOK {
		t.Fatalf("tombstones = %d (delete %d), want 1", n, w.Code)
	}

	hash, err := utils.HashPassword("password123")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.DB.Exec(`UPDATE users SET password_hash = ? WHERE id = ?`, hash, uid); err != nil {
		t.Fatal(err)
	}
	c, w = newContext(uid, http.MethodDelete, "/api/v1/me", map[string]string{"current_password": "password123"})
	th.DeleteAccount(c)
	if w.Code != http.StatusOK {
		t.Fatalf("DeleteAccount = %d %s", w.Code, w.Body.String())
	}
	if n := count(t, `SELECT COUNT(*) FROM deleted_log_client_ids`); n != 0 {
		t.Errorf("tombstones after account deletion = %d, want 0", n)
	}
}
