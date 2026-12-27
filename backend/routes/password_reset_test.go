package routes

import (
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/mail"
)

func TestPasswordResetIsAbsentWithoutAMailServer(t *testing.T) {
	a := newAPI(t)
	for _, path := range []string{"forgot", "reset"} {
		if code, _ := a.do("POST", "/api/v1/auth/password/"+path, "", map[string]string{"email": "a@example.com"}); code != 404 {
			t.Errorf("%s = %d", path, code)
		}
	}
	if _, info := a.do("GET", "/api/v1/info", "", nil); data(info)["password_reset"] != nil {
		t.Error("advertised")
	}
}

func TestPasswordResetIsLimitedPerPlace(t *testing.T) {
	a := newSyncAPI(t, func(c *config.Config) {
		c.Mail, c.MailDailyLimit = mail.Config{Host: "mail.invalid", Port: "587", From: "a@example.com", Security: mail.StartTLS}, 200
	})
	if _, info := a.do("GET", "/api/v1/info", "", nil); data(info)["password_reset"] != true {
		t.Error("not advertised")
	}
	forgot := func(ip, email string) int {
		return a.raw("POST", "/api/v1/auth/password/forgot", ip+":1", nil, `{"email":"`+email+`"}`).Code
	}
	for n := range 2 {
		if code := forgot("203.0.113.1", "a@example.com"); code != 200 {
			t.Fatalf("request %d = %d", n, code)
		}
	}
	if code := forgot("203.0.113.1", "A@example.com"); code != 429 {
		t.Errorf("a third at once for one address = %d", code)
	}
	if code := forgot("203.0.113.2", "a@example.com"); code != 200 {
		t.Errorf("from elsewhere, where the owner may be = %d", code)
	}
	for n := range 6 {
		forgot("203.0.113.1", string(rune('b'+n))+"@example.com")
	}
	if code := forgot("203.0.113.1", "z@example.com"); code != 200 {
		t.Errorf("the tenth = %d", code)
	}
	if code := forgot("203.0.113.1", "y@example.com"); code != 429 {
		t.Errorf("the eleventh from one place = %d", code)
	}
}
