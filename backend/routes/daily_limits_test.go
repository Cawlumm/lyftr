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

func TestSoManyReadsOfAWholeAccountADay(t *testing.T) {
	a := newSyncAPI(t, func(c *config.Config) { c.SyncFullDailyLimit = 4 })
	token, _ := a.register("a@example.com")
	fromStart := func() int {
		code, _ := a.do("POST", "/api/v1/sync", token, map[string]any{})
		return code
	}
	// An account with nothing in it costs nothing to read, however often.
	for range 5 {
		if code := fromStart(); code != 204 {
			t.Fatal(code)
		}
	}
	code, body := a.do("POST", "/api/v1/sync", token, pushOf("p", syncDoc("one", "x")))
	if code != 200 {
		t.Fatal(code, body)
	}
	epoch, seq := data(body)["epoch"], data(body)["seq"]
	for range 2 {
		if code := fromStart(); code != 200 {
			t.Fatal(code)
		}
	}
	if code := fromStart(); code != 429 {
		t.Error("a third from the start answered", code)
	}
	// A number of another log is from the start too.
	if code, _ := a.do("POST", "/api/v1/sync", token, map[string]any{"epoch": "another", "after": 1}); code != 429 {
		t.Error("another epoch answered", code)
	}
	// A phone that is up to date goes on.
	if code, _ := a.do("POST", "/api/v1/sync", token, map[string]any{"epoch": epoch, "after": seq}); code != 204 {
		t.Error("up to date answered", code)
	}
}
