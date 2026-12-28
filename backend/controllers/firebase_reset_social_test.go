package controllers

import (
	"strings"
	"testing"
	"time"
)

// An account with only Apple or Google has no user with a password at Google, and gets a link all the same.
// The user is made and joined only when the link is used.
func TestFirebaseResetForAnAccountWithoutAPassword(t *testing.T) {
	g, box := setupOwnMail(t, 200)
	p := withProviders(t, g)
	uid := in(t, proof(p, "apple", "s", "x@example.com"), true)
	users := g.Users(t)
	// Somebody made a user with the address at Google, past this server.
	strangers, err := th.google.Create(t.Context(), "x@example.com", "the stranger's")
	if err != nil {
		t.Fatal(err)
	}

	askLink(t, "x@example.com", "", time.Now())
	if len(box.sent) != 1 {
		t.Fatal("no mail for an account without a password")
	}
	signsIn := func() any {
		_, body := call(t, uid, "sign-in", nil)
		return body["data"].(map[string]any)["password"]
	}
	if signsIn() != false {
		t.Fatal("a request for a mail gave the account a password")
	}
	gets(t, "x@example.com", "the stranger's", 401)

	code := linkIn(t, box.sent[0].body).Query().Get("oobCode")
	c, w := newContext(0, "POST", "/x", map[string]string{"code": code})
	th.CheckLink(c)
	if w.Code != 200 || decodeResponse(t, w)["data"].(map[string]any)["email"] != "x…@example.com" {
		t.Fatal(w.Code, w.Body.String())
	}
	// A code of this account's says nothing about another one.
	for _, other := range []string{strings.Replace(code, ".", ".7", 1), code + "x", "own.7.nothing", "own..", "own.x.y"} {
		status, got := byLink(t, other, "password-2")
		wants(t, other, status, got, 400, "RESET_CODE_INVALID")
	}

	if status, got := byLink(t, code, "password-2"); status != 200 {
		t.Fatal(status, got)
	}
	if signsIn() != true {
		t.Fatal("the used link gave no password")
	}
	gets(t, "x@example.com", "password-2", 200)
	gets(t, "x@example.com", "the stranger's", 401)
	if got := in(t, proof(p, "apple", "s", "x@example.com"), false); got != uid {
		t.Fatal("Apple is gone")
	}
	id, err := th.passwordUser(t.Context(), uid)
	if err != nil || id == strangers {
		t.Fatal("the stranger's user became the account's", err)
	}
	if got := g.Users(t); len(got) != len(users)+1 {
		t.Fatal("users are left over:", got)
	}
	status, got := byLink(t, code, "password-3")
	wants(t, "a second time", status, got, 400, "RESET_CODE_INVALID")
}

// A link that is never used leaves nothing at Google.
func TestFirebaseUnusedLinkLeavesNothing(t *testing.T) {
	g, box := setupOwnMail(t, 200)
	p := withProviders(t, g)
	in(t, proof(p, "google", "s", "x@example.com"), true)
	users := g.Users(t)
	askLink(t, "x@example.com", "", time.Now())
	if got := g.Users(t); len(box.sent) != 1 || len(got) != len(users) {
		t.Fatal(len(box.sent), got)
	}
}
