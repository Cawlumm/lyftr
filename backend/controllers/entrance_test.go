package controllers

import (
	"net/http"
	"testing"

	"github.com/gin-gonic/gin"
)

func get(t *testing.T, uid int64, h gin.HandlerFunc, query, id string) (int, map[string]any) {
	t.Helper()
	c, w := newContext(uid, http.MethodGet, "/x?"+query, nil)
	setParam(c, "id", id)
	h(c)
	return w.Code, decodeResponse(t, w)
}

func TestEntranceQueries(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	for query, code := range map[string]string{"from=x": "INVALID_FROM_DATE", "to=2026-13-01": "INVALID_TO_DATE"} {
		if status, resp := get(t, uid, th.ListWorkoutSummaries, query, ""); status != 400 || resp["code"] != code {
			t.Errorf("%s: %d %v", query, status, resp)
		}
	}
	if status, resp := get(t, uid, th.GetBests, "date=x", ""); status != 400 || resp["code"] != "INVALID_DATE" {
		t.Errorf("bests: %d %v", status, resp)
	}
	if status, resp := get(t, uid, th.GetWorkoutSummary, "", "999"); status != 404 || resp["code"] != "WORKOUT_NOT_FOUND" {
		t.Errorf("summary: %d %v", status, resp)
	}
	if status, resp := get(t, uid, th.GetProgramRounds, "", "999"); status != 404 || resp["code"] != "PROGRAM_NOT_FOUND" {
		t.Errorf("rounds: %d %v", status, resp)
	}
	_, resp := get(t, uid, th.ServerInfo, "", "")
	info := resp["data"].(map[string]any)
	for _, flag := range []string{"best_sets", "workout_summaries", "program_rounds"} {
		if info[flag] != true {
			t.Errorf("/info lacks %s", flag)
		}
	}
}
