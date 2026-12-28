package controllers

import (
	"testing"

	"github.com/Cawlumm/lyftr-backend/middleware"
)

// device signs in and gives the pair a phone would hold.
func device(t *testing.T) (access, refresh string) {
	t.Helper()
	code, body := loginAnswer(t, "person@example.com", "old password")
	if code != 200 {
		t.Fatal(code, body)
	}
	access, refresh, _ = session(t, body)
	return access, refresh
}

// changeFrom asks for a new password with a device's own access token.
func changeFrom(t *testing.T, access string) (int, map[string]any) {
	t.Helper()
	c, w := newContext(7, "PUT", "/x", map[string]any{"current_password": "old password", "new_password": "password-2"})
	c.Request.Header.Set("Authorization", "Bearer "+access)
	c.Set(middleware.UserIDKey, int64(7))
	th.ChangePassword(c)
	return w.Code, decodeResponse(t, w)
}

// Google says no: nothing changed. The device that asked goes on, also while Google still says no.
func TestFirebaseRefusedPasswordChangeKeepsThisDevice(t *testing.T) {
	g := setupFirebase(t)
	access, mine := device(t)
	_, other := device(t)
	g.Fail("accounts:update", "OPERATION_NOT_ALLOWED")
	code, body := changeFrom(t, access)
	wants(t, "refused", code, body, 503, "PASSWORD_NOT_CHANGED")
	if refreshWith(t, other) != 401 {
		t.Fatal("another device goes on")
	}
	if got := reaches(t, access); got != 401 {
		t.Fatal("the old access token works:", got)
	}
	if refreshWith(t, mine) != 200 {
		t.Fatal("the device that asked is signed out")
	}
}

// No answer: nobody knows. Old sessions end, this device keeps one, also when Google has the new password.
func TestFirebaseLostAnswerToAPasswordChange(t *testing.T) {
	g := setupFirebase(t)
	access, mine := device(t)
	_, other := device(t)
	aged(t)
	g.Lose("accounts:update")
	code, body := changeFrom(t, access)
	wants(t, "no answer", code, body, 503, "PASSWORD_CHANGE_UNSURE")
	if refreshWith(t, other) != 401 {
		t.Fatal("another device goes on")
	}
	if refreshWith(t, mine) != 200 {
		t.Fatal("the device that asked is signed out")
	}
	if _, _, changed := th.setElsewhere(t.Context(), 7); changed {
		t.Fatal("our own change counts as one made past the server, which ends the session that was kept")
	}
	gets(t, "person@example.com", "password-2", 200)
}

// What was kept for one device is gone with the next end of every session.
func TestFirebaseSparedDeviceDoesNotOutliveTheNextEnd(t *testing.T) {
	g := setupFirebase(t)
	access, mine := device(t)
	g.Fail("accounts:update", "OPERATION_NOT_ALLOWED")
	changeFrom(t, access)
	if err := th.accounts.EndSessions(t.Context(), 7); err != nil {
		t.Fatal(err)
	}
	if refreshWith(t, mine) != 401 {
		t.Fatal("still in")
	}
}
