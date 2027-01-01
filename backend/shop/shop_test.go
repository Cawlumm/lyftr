package shop_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/shop"
)

func TestForget(t *testing.T) {
	var status, project int
	var asked []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.Method+" "+r.URL.RequestURI()+" "+r.Header.Get("Authorization"))
		if r.Method == http.MethodGet {
			w.WriteHeader(project)
			return
		}
		w.WriteHeader(status)
	}))
	defer srv.Close()
	rc := shop.NewAt(srv.URL, "proj1", "sk_made_up")
	const del, list = "DELETE /projects/proj1/customers/SHOPID Bearer sk_made_up", "GET /projects/proj1/customers?limit=1 Bearer sk_made_up"

	for _, c := range []struct {
		status, project int
		done            bool
		asked           []string
	}{
		{200, 0, true, []string{del}},
		// No such customer, in a project that is there.
		{404, 200, true, []string{del, list}},
		// A wrong project id answers 404 to everything: nothing was deleted.
		{404, 404, false, []string{del, list}},
		{404, 500, false, []string{del, list}},
		{401, 0, false, []string{del}}, {409, 0, false, []string{del}}, {423, 0, false, []string{del}},
		{429, 0, false, []string{del}}, {500, 0, false, []string{del}}, {302, 0, false, []string{del}},
	} {
		status, project, asked = c.status, c.project, nil
		err := rc.Forget(context.Background(), "SHOPID")
		if (err == nil) != c.done {
			t.Errorf("%d/%d: %v", c.status, c.project, err)
		}
		if err != nil && strings.Contains(err.Error(), "SHOPID") {
			t.Errorf("%d: the error names the customer: %v", c.status, err)
		}
		if !slices.Equal(asked, c.asked) {
			t.Errorf("%d/%d: asked %q", c.status, c.project, asked)
		}
	}

	srv.Close()
	if err := rc.Forget(context.Background(), "SHOPID"); err == nil || strings.Contains(err.Error(), "SHOPID") {
		t.Errorf("no server: %v", err)
	}
}

func TestWithoutAKeyNobodyIsAsked(t *testing.T) {
	if err := shop.New("", "").Forget(context.Background(), "SHOPID"); !errors.Is(err, accounts.ErrLater) {
		t.Fatalf("%v", err)
	}
}
