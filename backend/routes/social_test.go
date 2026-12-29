package routes

import (
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
)

func TestSocialSignInIsAbsentUnlessSetUp(t *testing.T) {
	a := newAPI(t)
	if code, _ := a.do("POST", "/api/v1/auth/social", "", map[string]string{"provider": "apple"}); code != 404 {
		t.Errorf("= %d", code)
	}
	if _, info := a.do("GET", "/api/v1/info", "", nil); len(data(info)["social"].([]any)) != 0 {
		t.Error("advertised")
	}
	a = newSyncAPI(t, func(c *config.Config) { c.Social.GoogleClients = []string{"1-a.apps.googleusercontent.com"} })
	if code, _ := a.do("POST", "/api/v1/auth/social", "", map[string]string{"provider": "google"}); code != 422 {
		t.Errorf("set up = %d", code)
	}
	if _, info := a.do("GET", "/api/v1/info", "", nil); data(info)["social"].([]any)[0] != "google" {
		t.Error("not advertised")
	}
	token, _ := a.register("a@example.com")
	if code, body := a.do("GET", "/api/v1/me/sign-in", token, nil); code != 200 || data(body)["password"] != true || len(data(body)["social"].([]any)) != 0 {
		t.Error(code, body)
	}
	if code, _ := a.do("GET", "/api/v1/me/sign-in", "", nil); code != 401 {
		t.Error(code)
	}
}
