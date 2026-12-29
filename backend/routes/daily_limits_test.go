package routes

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
)

// signUp makes an account from an address and gives the status.
func signUp(a *api, i int, from string) int {
	body, _ := json.Marshal(map[string]any{"email": fmt.Sprintf("p%d@example.com", i), "password": "password123"})
	req := httptest.NewRequest("POST", "/api/v1/auth/register", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = from
	w := httptest.NewRecorder()
	a.r.ServeHTTP(w, req)
	return w.Code
}

func TestSoManyAccountsADay(t *testing.T) {
	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	a := newAPI(t)
	for i := range 5 {
		if code := signUp(a, i, "203.0.113.1:1"); code != 201 {
			t.Fatal("without a setting there is no daily limit:", code)
		}
	}
	// A daily number is given half at once and half through the day (dayLimit).
	config.C.SignupNetworkDailyLimit, config.C.SignupDailyLimit = 2, 4
	for i, c := range []struct {
		from string
		want int
	}{
		{"203.0.113.1:1", 201},
		{"203.0.113.1:1", 429}, // that network has had its own
		{"203.0.113.2:1", 201},
		{"203.0.113.3:1", 429}, // and the server all of its
	} {
		if code := signUp(a, 10+i, c.from); code != c.want {
			t.Error(i, code)
		}
	}
	if !strings.Contains(logged.String(), "WARNING: SIGNUP_DAILY_LIMIT is reached") {
		t.Error("nothing in the log:", logged.String())
	}
}

// Reading parcels is what costs, wherever a phone says it stands.
func TestSoManyParcelsReadADay(t *testing.T) {
	// A daily number is given half at once, so 8 parcels here.
	a := newSyncAPI(t, func(c *config.Config) { c.SyncReadDailyLimit = 16 })
	token, _ := a.register("a@example.com")
	var epoch, seq any
	for i := range 6 {
		body := pushOf(fmt.Sprint("p", i), syncDoc(fmt.Sprint("d", i), "x"))
		if i > 0 {
			body["epoch"], body["after"] = epoch, seq
		}
		code, got := a.do("POST", "/api/v1/sync", token, body)
		if code != 200 {
			t.Fatal(i, code, got)
		}
		epoch, seq = data(got)["epoch"], data(got)["seq"]
	}
	visit := func(body map[string]any) int {
		code, _ := a.do("POST", "/api/v1/sync", token, body)
		return code
	}
	// All but the first, with the right epoch. The last answer may go over.
	almostAll := map[string]any{"epoch": epoch, "after": 1}
	for i := range 2 {
		if code := visit(almostAll); code != 200 {
			t.Fatal(i, code)
		}
	}
	for what, body := range map[string]map[string]any{"after 1": almostAll, "from the start": {}, "another epoch": {"epoch": "x", "after": 1}} {
		if code := visit(body); code != 429 {
			t.Error(what, "answered", code)
		}
	}
	// A phone that is up to date reads none and goes on.
	if code := visit(map[string]any{"epoch": epoch, "after": seq}); code != 204 {
		t.Error("up to date answered", code)
	}
}

func TestSoManyExportsADay(t *testing.T) {
	a := newSyncAPI(t, func(c *config.Config) { c.ExportDailyLimit = 4 })
	token, _ := a.register("a@example.com")
	for i, want := range []int{200, 200, 429} {
		if code, _ := a.do("GET", "/api/v1/export", token, nil); code != want {
			t.Error(i, code)
		}
	}
}

// An export the server could not make does not cost the account one of its day.
func TestAnExportThatFailsHereIsGivenBack(t *testing.T) {
	a := newSyncAPI(t, func(c *config.Config) { c.ExportDailyLimit = 4 })
	token, _ := a.register("a@example.com")
	rename := func(from, to string) {
		if _, err := db.DB.Exec("ALTER TABLE " + from + " RENAME TO " + to); err != nil {
			t.Fatal(err)
		}
	}
	rename("weight_logs", "gone")
	for range 3 {
		if code, _ := a.do("GET", "/api/v1/export", token, nil); code != 500 {
			t.Fatal(code)
		}
	}
	rename("gone", "weight_logs")
	if code, _ := a.do("GET", "/api/v1/export", token, nil); code != 200 {
		t.Error(code)
	}
}

// Only an account that was made counts. The limits of the minute go on counting every try.
func TestASignUpWithoutAnAccountIsGivenBack(t *testing.T) {
	a := newAPI(t)
	config.C.SignupNetworkDailyLimit, config.C.SignupDailyLimit = 4, 4
	try := func(email, password string) int {
		code, _ := a.do("POST", "/api/v1/auth/register", "", map[string]any{"email": email, "password": password})
		return code
	}
	if code := try("a@example.com", "password123"); code != 201 {
		t.Fatal(code)
	}
	for range 4 {
		if code := try("a@example.com", "password123"); code != 409 {
			t.Fatal("taken:", code)
		}
		if code := try("b@example.com", strings.Repeat("p", 73)); code < 400 || code == 429 {
			t.Fatal("too long:", code)
		}
	}
	if code := try("b@example.com", "password123"); code != 201 {
		t.Fatal("the second of the day:", code)
	}
	if code := try("c@example.com", "password123"); code != 429 {
		t.Error("10 tries in a minute went by, and this is the 11th:", code)
	}
}
