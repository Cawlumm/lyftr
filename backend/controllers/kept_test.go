package controllers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/stores"
)

func keptDoc(uid, body, at string) map[string]any {
	return map[string]any{"uid": uid, "kind": "goal", "day": nil, "body": json.RawMessage(body), "edited_at": at}
}

func putKept(t *testing.T, uid int64, docs ...map[string]any) int {
	t.Helper()
	c, w := newContext(uid, http.MethodPut, "/kept", map[string]any{"documents": docs})
	th.PutKept(c)
	return w.Code
}

func listKept(t *testing.T, uid int64, kind string) []map[string]any {
	t.Helper()
	c, w := newContext(uid, http.MethodGet, "/kept?kind="+kind, nil)
	th.ListKept(c)
	var out struct{ Data []map[string]any }
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil {
		t.Fatalf("list = %d %s", w.Code, w.Body)
	}
	return out.Data
}

func TestKeptDocumentsTheLaterWriteStands(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	for _, d := range []map[string]any{
		keptDoc("goal-c-why", `{"v":1}`, "2026-03-02T10:00:00.000Z"),
		keptDoc("goal-c-why", `{"v":2}`, "2026-03-03T10:00:00.000Z"),
		keptDoc("goal-c-why", `{"v":0}`, "1970-01-01T00:00:00.000Z"),
		// The same moment, another zone: the larger text stands.
		keptDoc("goal-c-why", `{"v":3}`, "2026-03-03T11:00:00+01:00"),
		keptDoc("goal-c-why", `{"v":1}`, "2026-03-03T10:00:00.000Z"),
	} {
		if code := putKept(t, uid, d); code != 200 {
			t.Fatalf("put = %d", code)
		}
	}
	got := listKept(t, uid, "goal")
	if len(got) != 1 || fmt.Sprint(got[0]["body"]) != "map[v:3]" || got[0]["edited_at"] != "2026-03-03T10:00:00.000Z" || got[0]["kind"] != "goal" {
		t.Fatalf("got %v", got)
	}
	if other := secondUser(t); len(listKept(t, other, "goal")) != 0 {
		t.Error("another person was answered")
	}
	if len(listKept(t, uid, "week_change")) != 0 {
		t.Error("a kind answered another's")
	}
}

func TestKeptDocumentsRefused(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ok := keptDoc("a", `{}`, "2026-03-02T10:00:00.000Z")
	with := func(key string, v any) map[string]any {
		d := map[string]any{}
		for k, x := range ok {
			d[k] = x
		}
		d[key] = v
		return d
	}
	for name, d := range map[string]map[string]any{
		"uid":  with("uid", strings.Repeat("a", 65)),
		"kind": with("kind", "Goal!"),
		"day":  with("day", "soon"),
		"when": with("edited_at", "yesterday"),
		"list": with("body", []int{1}),
		"size": with("body", map[string]any{"x": strings.Repeat("a", 128<<10)}),
	} {
		if code := putKept(t, uid, d); code != 422 {
			t.Errorf("%s = %d, want 422", name, code)
		}
	}
	many := make([]map[string]any, 51)
	for i := range many {
		many[i] = with("uid", fmt.Sprint("m", i))
	}
	if code := putKept(t, uid, many...); code != 422 {
		t.Errorf("51 = %d, want 422", code)
	}
	if len(listKept(t, uid, "goal")) != 0 {
		t.Error("something of a refused request was kept")
	}
}

func TestKeptDocumentsHaveALimitAPerson(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	if _, err := db.DB.Exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
		INSERT INTO kept_documents (user_id, uid, kind, day, body, edited_at) SELECT ?, 'x' || i, 'goal', NULL, '{}', '' FROM n`, stores.MaxKept, uid); err != nil {
		t.Fatal(err)
	}
	if code := putKept(t, uid, keptDoc("new", `{}`, "2026-03-02T10:00:00.000Z")); code != 422 {
		t.Errorf("one more = %d, want 422", code)
	}
	if code := putKept(t, uid, keptDoc("x1", `{"v":1}`, "2026-03-02T10:00:00.000Z")); code != 200 {
		t.Errorf("an edit at the limit = %d, want 200", code)
	}
}

func TestKeptDocumentsGoWithTheAccountAndItsExport(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	putKept(t, uid, keptDoc("goal-pushups-b-2026-03-01-2", `{"part":"begin"}`, "2026-03-02T10:00:00.000Z"))
	var file bytes.Buffer
	if err := th.s.Export.WriteJSON(&file, uid, stores.ExportMeta{Now: time.Now()}); err != nil {
		t.Fatal(err)
	}
	other := secondUser(t)
	if _, err := th.s.Restore.Restore(other, file.Bytes(), time.Now(), stores.RestoreOptions{}); err != nil {
		t.Fatal(err)
	}
	if got := listKept(t, other, "goal"); len(got) != 1 || got[0]["edited_at"] != "2026-03-02T10:00:00.000Z" {
		t.Fatalf("restored %v", got)
	}
	if err := th.s.User.Delete(uid); err != nil {
		t.Fatal(err)
	}
	var left int
	if err := db.DB.QueryRow(`SELECT COUNT(*) FROM kept_documents WHERE user_id = ?`, uid).Scan(&left); err != nil || left != 0 {
		t.Errorf("left %d %v", left, err)
	}
}

// What a phone needs to name a changed week's parts on a server of one's own.
func TestProgramRowsSayTheirUID(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	ex := createTestExercise(t)
	c, w := newContext(uid, http.MethodPost, "/programs", map[string]any{"name": "P", "days": []any{map[string]any{"name": "A", "exercises": []any{
		map[string]any{"exercise_id": ex, "sets": []any{map[string]any{"set_number": 1, "target_reps": 5}}},
	}}}})
	th.CreateProgram(c)
	if w.Code >= 300 {
		t.Fatalf("create = %d %s", w.Code, w.Body)
	}
	c, w = newContext(uid, http.MethodGet, "/programs", nil)
	th.ListPrograms(c)
	var out struct {
		Data []struct {
			UID  string
			Days []struct {
				UID       string
				Exercises []struct {
					UID  string
					Sets []struct{ UID string }
				}
			}
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	day := out.Data[0].Days[0]
	if out.Data[0].UID == "" || day.UID == "" || day.Exercises[0].UID == "" || day.Exercises[0].Sets[0].UID == "" {
		t.Errorf("uids missing: %+v", out.Data[0])
	}
}

// One phone with a wrong year must not lock what every other writes after it.
func TestKeptDocumentsNeverDateFromTheFuture(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	putKept(t, uid, keptDoc("goal-c-why", `{"v":1}`, "2031-01-01T00:00:00.000Z"))
	got := listKept(t, uid, "goal")[0]["edited_at"].(string)
	if got > time.Now().UTC().Add(time.Minute).Format("2006-01-02T15:04:05.000Z") {
		t.Fatalf("edited_at = %s", got)
	}
	// Restored from a file, too.
	var file bytes.Buffer
	if err := th.s.Export.WriteJSON(&file, uid, stores.ExportMeta{Now: time.Now()}); err != nil {
		t.Fatal(err)
	}
	other := secondUser(t)
	edited := strings.Replace(file.String(), got, "2031-01-01T00:00:00.000Z", 1)
	if _, err := th.s.Restore.Restore(other, []byte(edited), time.Now(), stores.RestoreOptions{}); err != nil {
		t.Fatal(err)
	}
	if at := listKept(t, other, "goal")[0]["edited_at"].(string); at >= "2031" {
		t.Errorf("restored edited_at = %s", at)
	}
}

func TestKeptDocumentsSayWhatWasNotTaken(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	putKept(t, uid, keptDoc("a", `{"v":2}`, "2026-03-03T10:00:00.000Z"), keptDoc("b", `{"v":1}`, "2026-03-03T10:00:00.000Z"))
	c, w := newContext(uid, http.MethodPut, "/kept", map[string]any{"documents": []any{
		keptDoc("a", `{"v":1}`, "2026-03-02T10:00:00.000Z"),
		// The same again is held already, not refused.
		keptDoc("b", `{"v":1}`, "2026-03-02T10:00:00.000Z"),
		keptDoc("c", `{"v":1}`, "2026-03-02T10:00:00.000Z"),
	}})
	th.PutKept(c)
	var out struct{ Data struct{ Ignored []string } }
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || fmt.Sprint(out.Data.Ignored) != "[a]" {
		t.Errorf("answered %s %v", w.Body, err)
	}
}

func TestKeptDocumentsHaveASizeAPerson(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	big := `{"x":"` + strings.Repeat("a", 127<<10) + `"}`
	taken := 0
	for i := 0; i < 70; i++ {
		if putKept(t, uid, keptDoc(fmt.Sprint("d", i), big, "2026-03-02T10:00:00.000Z")) == 200 {
			taken++
		}
	}
	if held := taken * len(big); held > stores.MaxKeptBytes || held < stores.MaxKeptBytes-len(big) {
		t.Errorf("took %d documents, %d bytes", taken, held)
	}
}
