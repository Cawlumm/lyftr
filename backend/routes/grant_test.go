package routes

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/models"
)

// freeForTest: one limit that only accounts from the launch date on have, and one that all have.
func freeForTest() models.FreeLimits {
	programs, scans := 4, 5
	return models.FreeLimits{Programs: &programs, ScansADay: &scans}
}

// What goes with a session: on a hosted service with a shop the account's shop_id and the free limits,
// those on programs and own exercises for accounts made at or after the launch date. Every way of getting
// a session says the same.
func TestAGrantGoesWithEverySession(t *testing.T) {
	day := func(d int) time.Time { return time.Now().AddDate(0, 0, d) }
	for name, c := range map[string]struct {
		shop  bool
		from  time.Time
		limit string // as JSON; empty: the field is absent
	}{
		"no shop":                    {},
		"a shop without a date":      {shop: true, limit: `{"scans_a_day":5}`},
		"made after the date":        {shop: true, from: day(-1), limit: `{"programs":4,"scans_a_day":5}`},
		"made before the date":       {shop: true, from: day(1), limit: `{"scans_a_day":5}`},
		"a date without the shop on": {from: day(-1)},
	} {
		t.Run(name, func(t *testing.T) {
			a := newPhonesAPI(t)
			config.C.Shop, config.C.RoutineLimitFrom, config.C.Free = c.shop, c.from, models.FreeLimits{}
			if c.shop {
				config.C.Free = freeForTest()
			}

			var shopID any
			check := func(what string, code int, body map[string]any) map[string]any {
				t.Helper()
				if code >= 300 {
					t.Fatalf("%s: %d %v", what, code, body)
				}
				d := data(body)
				if shopID == nil {
					shopID = d["shop_id"]
					if s, _ := shopID.(string); c.shop != (len(s) >= 20) {
						t.Fatalf("%s: shop_id %v", what, shopID)
					}
				}
				limit := ""
				if d["free_limits"] != nil {
					b, _ := json.Marshal(d["free_limits"])
					limit = string(b)
				}
				if d["shop_id"] != shopID || limit != c.limit {
					t.Errorf("%s: shop_id %v free_limits %s, want %v %s", what, d["shop_id"], limit, shopID, c.limit)
				}
				if d["token"] == "" || d["refresh_token"] == "" {
					t.Errorf("%s: no tokens in %v", what, d)
				}
				return d
			}

			code, body := a.do("POST", "/api/v1/auth/register", "", map[string]any{"email": "a@example.com", "password": "password123"})
			check("register", code, body)
			code, body = a.do("POST", "/api/v1/auth/login", "", map[string]any{"email": "a@example.com", "password": "password123"})
			d := check("login", code, body)
			code, body = a.do("POST", "/api/v1/auth/refresh", "", map[string]any{"refresh_token": d["refresh_token"]})
			d = check("refresh", code, body)
			code, body = a.do("PUT", "/api/v1/me/password", d["token"].(string), map[string]any{"current_password": "password123", "new_password": "password456"})
			d = check("new password", code, body)
			code, body = a.do("PUT", "/api/v1/me/email", d["token"].(string), map[string]any{"email": "b@example.com", "current_password": "password456"})
			check("new address", code, body)
		})
	}
}

// A closed shop: /info says so, nobody is limited, no name is made at the payment company, and an account
// that has one keeps hearing it, so that a new phone finds what was bought.
func TestAClosedShop(t *testing.T) {
	a := newPhonesAPI(t)
	closed := func() any {
		_, body := a.do("GET", "/api/v1/info", "", nil)
		return data(body)["shop_closed"]
	}
	session := func(what, email string) map[string]any {
		t.Helper()
		code, body := a.do("POST", "/api/v1/auth/"+what, "", map[string]any{"email": email, "password": "password123"})
		if code >= 300 {
			t.Fatal(code, body)
		}
		return data(body)
	}
	config.C.Shop, config.C.RoutineLimitFrom, config.C.Free = true, time.Now().AddDate(0, 0, -1), freeForTest()
	mine := session("register", "a@example.com")["shop_id"]
	if mine == nil || closed() != false {
		t.Fatal("open:", mine, closed())
	}

	config.C.Shop, config.C.RoutineLimitFrom = false, time.Time{}
	d := session("login", "a@example.com")
	if closed() != true || d["shop_id"] != mine || d["free_limits"] != nil {
		t.Fatal("closed:", closed(), d)
	}
	d = session("register", "b@example.com")
	early := d["token"].(string)
	grant := func(token string) map[string]any {
		t.Helper()
		code, body := a.do("GET", "/api/v1/me/grant", token, nil)
		if code != 200 {
			t.Fatal(code, body)
		}
		return data(body)
	}
	if d["shop_id"] != nil || len(grant(early)) != 0 {
		t.Fatal("a closed shop made a shop_id")
	}

	// Opened: who made their account before it gets the same answer as with a new session, and keeps this one.
	config.C.Shop, config.C.RoutineLimitFrom, config.C.Free = true, time.Now().AddDate(0, 0, -1), freeForTest()
	g := grant(early)
	if id, _ := g["shop_id"].(string); id == "" || id == mine || g["free_limits"] == nil || len(g) != 2 {
		t.Fatal("opened:", g)
	}
	if d := session("login", "b@example.com"); d["shop_id"] != g["shop_id"] {
		t.Fatal("another shop_id with the session:", d, g)
	}
	if code, _ := a.do("GET", "/api/v1/me/grant", "", nil); code != 401 {
		t.Fatal("without a session:", code)
	}

	// A server of one's own has no shop to close.
	config.C.PhonesOnly = false
	if closed() != nil || len(grant(early)) != 0 {
		t.Fatal("own server:", closed(), grant(early))
	}
}

// Pro is never this server's to say: the app asks the payment company, which has the account by its
// shop_id whichever store was paid. So the two phones of one account must be told the same one, and
// nothing that depends on a store.
func TestBothPhonesOfAnAccountAreTheSameBuyer(t *testing.T) {
	a := newPhonesAPI(t)
	config.C.Shop, config.C.Free = true, freeForTest()
	token, _ := a.register("a@example.com")

	said := map[string]string{}
	for _, phone := range []string{"Lyftr/1 CFNetwork/1568.100.1 Darwin/24.0.0", "okhttp/4.12.0"} {
		req := httptest.NewRequest("GET", "/api/v1/me/grant", nil)
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("User-Agent", phone)
		w := httptest.NewRecorder()
		a.r.ServeHTTP(w, req)
		var body struct {
			Data map[string]any `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &body); w.Code != 200 || err != nil {
			t.Fatalf("%s: %d %v", phone, w.Code, err)
		}
		if len(body.Data) != 2 || body.Data["shop_id"] == nil || body.Data["free_limits"] == nil {
			t.Errorf("%s: %v, want a shop_id and the free limits alone", phone, body.Data)
		}
		said[w.Body.String()] = phone
	}
	if len(said) != 1 {
		t.Errorf("the phones are told different things: %v", said)
	}
}
