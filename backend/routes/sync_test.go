package routes

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/seed"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/gin-gonic/gin"
)

// newSyncAPI is newAPI with settings changed before the routes are made.
func newSyncAPI(t *testing.T, set func(*config.Config)) *api {
	t.Helper()
	a := newAPI(t)
	config.C.PhoneSync = true
	if set != nil {
		set(config.C)
	}
	st := stores.New(db.DB)
	st.Photos.SetDir(t.TempDir())
	a.r = gin.New()
	Setup(a.r, controllers.NewHandler(st))
	return a
}

func syncDoc(uid, body string) map[string]any {
	return map[string]any{"uid": uid, "edited_at": "2026-01-02T03:04:05.000Z", "deleted_at": nil, "body": body}
}

func pushOf(id string, docs ...any) map[string]any { return map[string]any{"push": id, "docs": docs} }

func TestSyncIsAbsentUnlessTurnedOn(t *testing.T) {
	a := newAPI(t)
	token, _ := a.register("a@example.com")
	if code, _ := a.do("POST", "/api/v1/sync", token, map[string]any{}); code != 404 {
		t.Fatalf("sync while off = %d", code)
	}
	if _, info := a.do("GET", "/api/v1/info", "", nil); data(info)["phone_sync"] != nil {
		t.Fatal("advertised while off")
	}
	a = newSyncAPI(t, nil)
	if _, info := a.do("GET", "/api/v1/info", "", nil); data(info)["phone_sync"] != true {
		t.Fatal("not advertised while on")
	}
}

func TestSyncKeepsAccountsApart(t *testing.T) {
	a := newSyncAPI(t, nil)
	one, _ := a.register("one@example.com")
	two, _ := a.register("two@example.com")
	if code, body := a.do("POST", "/api/v1/sync", one, pushOf("p", syncDoc("shared-uid", "ONE"))); code != 200 {
		t.Fatal(code, body)
	}
	_, mine := a.do("POST", "/api/v1/sync", one, map[string]any{})
	epoch := data(mine)["epoch"]

	// The other account uses the same uid, the same push id, and claims the first one's epoch.
	code, body := a.do("POST", "/api/v1/sync", two, map[string]any{"epoch": epoch, "after": 0, "push": "p", "docs": []any{syncDoc("shared-uid", "TWO")}})
	if raw, _ := json.Marshal(body); code != 200 || strings.Contains(string(raw), "ONE") || data(body)["epoch"] == epoch {
		t.Fatalf("two sees %d %s", code, raw)
	}
	_, body = a.do("POST", "/api/v1/sync", one, map[string]any{})
	if raw, _ := json.Marshal(body); !strings.Contains(string(raw), "ONE") || strings.Contains(string(raw), "TWO") {
		t.Fatalf("one sees %s", raw)
	}
	if code, _ := a.do("POST", "/api/v1/sync", "", map[string]any{}); code != 401 {
		t.Fatalf("without a token = %d", code)
	}
}

func TestSyncStopsWithTheAccountAndTheSession(t *testing.T) {
	a := newSyncAPI(t, nil)
	token, _ := a.register("a@example.com")
	a.do("POST", "/api/v1/sync", token, pushOf("p", syncDoc("x", "x")))
	code, body := a.do("PUT", "/api/v1/me/password", token, map[string]string{"current_password": "password123", "new_password": "password456"})
	if code != 200 {
		t.Fatal(code, body)
	}
	if code, _ := a.do("POST", "/api/v1/sync", token, pushOf("q", syncDoc("y", "y"))); code != 401 {
		t.Fatalf("an ended session pushed: %d", code)
	}
	fresh := data(body)["token"].(string)
	if code, body := a.do("DELETE", "/api/v1/me", fresh, map[string]string{"current_password": "password456"}); code != 200 {
		t.Fatal(code, body)
	}
	if code, _ := a.do("POST", "/api/v1/sync", fresh, pushOf("r", syncDoc("z", "z"))); code != 401 {
		t.Fatalf("a deleted account pushed: %d", code)
	}
	for _, table := range []string{"sync_logs", "sync_parcels"} {
		var n int
		if err := db.DB.QueryRow(`SELECT COUNT(*) FROM ` + table).Scan(&n); err != nil || n != 0 {
			t.Errorf("%s: %d rows left of a deleted account (%v)", table, n, err)
		}
	}
}

func TestSyncRefusesWhatItCannotKeep(t *testing.T) {
	a := newSyncAPI(t, nil)
	token, _ := a.register("a@example.com")
	ahead := syncDoc("x", "x")
	ahead["edited_at"] = time.Now().UTC().AddDate(1, 0, 0).Format("2006-01-02T15:04:05.000Z")
	var many []any
	for n := range 8 {
		many = append(many, syncDoc(fmt.Sprint(n), strings.Repeat("a", 120<<10)))
	}
	for name, c := range map[string]struct {
		body   any
		status int
		code   string
	}{
		"clock":           {pushOf("p", ahead), 422, "SYNC_CLOCK_AHEAD"},
		"document":        {pushOf("p", map[string]any{"uid": "x"}), 422, "SYNC_DOCUMENT_INVALID"},
		"large document":  {pushOf("p", syncDoc("x", strings.Repeat("a", 130<<10))), 413, "SYNC_DOCUMENT_TOO_LARGE"},
		"large request":   {pushOf("p", many...), 413, "BODY_TOO_LARGE"},
		"no push id":      {pushOf("", syncDoc("x", "x")), 422, "REQUIRED"},
		"long push id":    {pushOf(strings.Repeat("p", 65), syncDoc("x", "x")), 422, "VALIDATION_FAILED"},
		"negative number": {map[string]any{"after": -1}, 422, "VALIDATION_FAILED"},
		"not a list":      {map[string]any{"push": "p", "docs": "x"}, 400, "NOT_A_LIST"},
	} {
		if code, body := a.do("POST", "/api/v1/sync", token, c.body); code != c.status || body["code"] != c.code {
			t.Errorf("%s = %d %v, want %d %s", name, code, body, c.status, c.code)
		}
	}
	if _, body := a.do("POST", "/api/v1/sync", token, pushOf("p", ahead)); body["params"].(map[string]any)["uid"] != "x" {
		t.Errorf("the refusal does not name the document: %v", body)
	}

	// A gzip body is not opened, so a small one cannot unfold into a large one.
	var z bytes.Buffer
	g := gzip.NewWriter(&z)
	_, _ = g.Write(bytes.Repeat([]byte(" "), 50<<20))
	g.Close()
	r := httptest.NewRequest("POST", "/api/v1/sync", &z)
	r.Header.Set("Authorization", "Bearer "+token)
	r.Header.Set("Content-Encoding", "gzip")
	w := httptest.NewRecorder()
	a.r.ServeHTTP(w, r)
	if w.Code != 400 {
		t.Errorf("a gzip body = %d", w.Code)
	}
	if code, _ := a.do("POST", "/api/v1/sync", token, map[string]any{}); code != 204 {
		t.Errorf("something was stored: %d", code)
	}
}

func TestSyncAnswersSqueezedToWhoTakesIt(t *testing.T) {
	a := newSyncAPI(t, nil)
	token, _ := a.register("a@example.com")
	a.do("POST", "/api/v1/sync", token, pushOf("p", syncDoc("x", strings.Repeat("deadlift ", 1000))))
	h := map[string]string{"Authorization": "Bearer " + token}
	plain := a.raw("POST", "/api/v1/sync", "10.0.0.9:1", h, `{}`)
	h["Accept-Encoding"] = "gzip"
	packed := a.raw("POST", "/api/v1/sync", "10.0.0.9:1", h, `{}`)
	g, err := gzip.NewReader(packed.Body)
	if err != nil || packed.Header().Get("Content-Encoding") != "gzip" {
		t.Fatal(err, packed.Header())
	}
	got, _ := io.ReadAll(g)
	if !json.Valid(got) || string(got) != plain.Body.String() || !strings.Contains(string(got), "deadlift") {
		t.Fatalf("squeezed %.100s, plain %.100s", got, plain.Body)
	}
}

func TestSyncIsLimitedPerAccount(t *testing.T) {
	a := newSyncAPI(t, nil)
	one, _ := a.register("one@example.com")
	two, _ := a.register("two@example.com")
	last := 0
	for range 61 {
		last, _ = a.do("POST", "/api/v1/sync", one, map[string]any{})
	}
	if last != 429 {
		t.Fatalf("the 61st visit at once = %d", last)
	}
	if code, _ := a.do("POST", "/api/v1/sync", two, map[string]any{}); code != 204 {
		t.Fatalf("another account pays for it: %d", code)
	}
}

func TestTheDemoAccountDoesNotSync(t *testing.T) {
	a := newSyncAPI(t, func(c *config.Config) { c.DemoMode = true })
	seed.DemoUser(db.DB)
	code, body := a.do("POST", "/api/v1/auth/login", "", map[string]string{"email": config.DemoEmail, "password": seed.DemoPassword})
	if code != 200 {
		t.Fatal(code, body)
	}
	code, body = a.do("POST", "/api/v1/sync", data(body)["token"].(string), pushOf("p", syncDoc("x", "a stranger's weight")))
	if code != 403 || body["code"] != "DEMO_ACCOUNT_PROTECTED" {
		t.Fatal(code, body)
	}
}

func TestExportHoldsWhatThePhonesSent(t *testing.T) {
	a := newSyncAPI(t, nil)
	token, _ := a.register("a@example.com")
	later := syncDoc("x", "second <b>")
	later["edited_at"] = "2026-01-03T00:00:00.000Z"
	a.do("POST", "/api/v1/sync", token, pushOf("p", syncDoc("x", "first"), syncDoc("y", "other")))
	a.do("POST", "/api/v1/sync", token, pushOf("q", later))
	code, body := a.do("GET", "/api/v1/export", token, nil)
	docs, _ := body["phone_documents"].([]any)
	raw, _ := json.Marshal(docs)
	if code != 200 || len(docs) != 2 || strings.Contains(string(raw), "first") || !strings.Contains(string(raw), "other") {
		t.Fatalf("export = %d %s", code, raw)
	}
}
