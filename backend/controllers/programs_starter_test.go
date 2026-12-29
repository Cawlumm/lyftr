package controllers

import (
	"net/http"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
)

const starterClientID = "7c9e6679-7425-40de-944b-e07fc1f90ae7"

func seedStarterCatalog(t *testing.T) {
	t.Helper()
	for _, e := range [][3]string{
		{"barbell-squat", "Barbell Squat", "barbell"},
		{"barbell-bench-press-medium-grip", "Barbell Bench Press - Medium Grip", "barbell"},
		{"bent-over-barbell-row", "Bent Over Barbell Row", "barbell"},
		{"barbell-deadlift", "Barbell Deadlift", "barbell"},
		{"barbell-curl", "Barbell Curl", "barbell"},
		{"barbell-hip-thrust", "Barbell Hip Thrust", "barbell"},
		{"bench-dips", "Bench Dips", "body-only"},
	} {
		if _, err := db.DB.Exec(`INSERT INTO exercises (name, slug, equipment) VALUES (?, ?, ?)`, e[1], e[0], e[2]); err != nil {
			t.Fatal(err)
		}
	}
}

func starterBody(clientID string) map[string]any {
	return map[string]any{
		"client_id": clientID, "goal": "build_muscle", "days_per_week": 3,
		"experience": "new", "equipment": []string{"barbell"},
	}
}

func postStarter(t *testing.T, uid int64, body map[string]any) (int, map[string]any) {
	t.Helper()
	c, w := newContext(uid, http.MethodPost, "/api/v1/programs/starter", body)
	th.CreateStarterProgram(c)
	return w.Code, decodeResponse(t, w)
}

func TestCreateStarterProgram_buildsThenReplays(t *testing.T) {
	setupTestDB(t)
	seedStarterCatalog(t)
	uid := createTestUser(t)

	code, first := postStarter(t, uid, starterBody(starterClientID))
	if code != http.StatusCreated {
		t.Fatalf("first = %d %v", code, first)
	}
	p := first["data"].(map[string]any)
	if p["name"] != "Starter plan" || len(p["days"].([]any)) != 3 {
		t.Fatalf("program = %v", p)
	}
	code, again := postStarter(t, uid, starterBody(starterClientID))
	if code != http.StatusOK || again["data"].(map[string]any)["id"] != p["id"] {
		t.Fatalf("replay = %d %v, want 200 with the same id", code, again)
	}
	if n := count(t, `SELECT COUNT(*) FROM programs`); n != 1 {
		t.Errorf("programs = %d, want 1", n)
	}
}

func TestCreateStarterProgram_replayIgnoresChangedAnswers(t *testing.T) {
	setupTestDB(t)
	seedStarterCatalog(t)
	uid := createTestUser(t)
	_, first := postStarter(t, uid, starterBody(starterClientID))
	b := starterBody(starterClientID)
	b["days_per_week"] = 2
	code, again := postStarter(t, uid, b)
	if code != http.StatusOK || len(again["data"].(map[string]any)["days"].([]any)) != 3 ||
		again["data"].(map[string]any)["id"] != first["data"].(map[string]any)["id"] {
		t.Fatalf("replay with other answers = %d %v", code, again)
	}
}

func TestCreateStarterProgram_otherUsersClientIDDoesNotLeak(t *testing.T) {
	setupTestDB(t)
	seedStarterCatalog(t)
	a := createTestUser(t)
	res, _ := db.DB.Exec(`INSERT INTO users (email, password_hash) VALUES ('b@example.com', 'x')`)
	b, _ := res.LastInsertId()

	_, first := postStarter(t, a, starterBody(starterClientID))
	code, other := postStarter(t, b, starterBody(starterClientID))
	if code != http.StatusCreated {
		t.Fatalf("B with A's client_id = %d %v, want its own new program", code, other)
	}
	if other["data"].(map[string]any)["id"] == first["data"].(map[string]any)["id"] {
		t.Error("B was handed A's program")
	}
	if n := count(t, `SELECT COUNT(*) FROM programs WHERE user_id = ?`, b); n != 1 {
		t.Errorf("B programs = %d", n)
	}
}

func TestCreateStarterProgram_unavailableWhenCatalogTooThin(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	// Empty catalog: nothing resolves.
	code, body := postStarter(t, uid, starterBody(starterClientID))
	if code != http.StatusUnprocessableEntity || body["code"] != "STARTER_UNAVAILABLE" {
		t.Fatalf("empty catalog = %d %v", code, body)
	}
	if body["error"] != "We couldn't build a starter plan from the exercises available. You can create your own program." {
		t.Errorf("error text = %v", body["error"])
	}
	if n := count(t, `SELECT COUNT(*) FROM programs`); n != 0 {
		t.Errorf("a failed build left %d programs", n)
	}
}

func TestCreateStarterProgram_usesOnlyCatalogRows(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	// Someone's own exercise with a catalog slug must never be picked.
	for _, s := range []string{"barbell-squat", "barbell-bench-press-medium-grip", "bent-over-barbell-row"} {
		db.DB.Exec(`INSERT INTO exercises (name, slug, equipment, owner_user_id) VALUES (?, ?, 'barbell', ?)`, "mine "+s, s, uid)
	}
	code, body := postStarter(t, uid, starterBody(starterClientID))
	if code != http.StatusUnprocessableEntity {
		t.Fatalf("custom rows were used: %d %v", code, body)
	}
}

func TestCreateStarterProgram_validation(t *testing.T) {
	setupTestDB(t)
	seedStarterCatalog(t)
	uid := createTestUser(t)
	cases := map[string]func(b map[string]any){
		"no client_id":   func(b map[string]any) { delete(b, "client_id") },
		"bad client_id":  func(b map[string]any) { b["client_id"] = "not-a-uuid" },
		"days 1":         func(b map[string]any) { b["days_per_week"] = 1 },
		"days 7":         func(b map[string]any) { b["days_per_week"] = 7 },
		"no days":        func(b map[string]any) { delete(b, "days_per_week") },
		"bad goal":       func(b map[string]any) { b["goal"] = "tone" },
		"bad experience": func(b map[string]any) { b["experience"] = "pro" },
		"bad equipment":  func(b map[string]any) { b["equipment"] = []string{"none"} },
		"dup equipment":  func(b map[string]any) { b["equipment"] = []string{"barbell", "barbell"} },
	}
	for name, mutate := range cases {
		b := starterBody(starterClientID)
		mutate(b)
		code, body := postStarter(t, uid, b)
		if code < 400 || code >= 500 {
			t.Errorf("%s: %d %v", name, code, body)
		}
	}
	if n := count(t, `SELECT COUNT(*) FROM programs`); n != 0 {
		t.Errorf("invalid requests created %d programs", n)
	}
	for _, goal := range []string{"", "get_stronger", "lose_weight", "stay_consistent"} {
		b := starterBody("7c9e6679-7425-40de-944b-e07fc1f90a" + map[string]string{"": "01", "get_stronger": "02", "lose_weight": "03", "stay_consistent": "04"}[goal])
		b["goal"] = goal
		delete(b, "experience")
		if code, body := postStarter(t, uid, b); code != http.StatusCreated {
			t.Errorf("goal %q: %d %v", goal, code, body)
		}
	}
}

// The names are written in the language asked in, and a replay or another language leaves them alone.
func TestCreateStarterProgram_namesInTheReadersLanguage(t *testing.T) {
	setupTestDB(t)
	seedStarterCatalog(t)
	uid := createTestUser(t)
	post := func(locale string) map[string]any {
		c, w := newContext(uid, http.MethodPost, "/api/v1/programs/starter?locale="+locale, starterBody(starterClientID))
		th.CreateStarterProgram(c)
		return decodeResponse(t, w)["data"].(map[string]any)
	}
	for _, locale := range []string{"es", "en"} {
		p := post(locale)
		if day := p["days"].([]any)[0].(map[string]any)["name"]; p["name"] != "Plan inicial" || day != "Cuerpo completo A" {
			t.Errorf("%s: %v, %v", locale, p["name"], day)
		}
	}
}
