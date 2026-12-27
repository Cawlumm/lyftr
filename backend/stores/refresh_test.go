package stores

import (
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
)

func TestRefreshStoreRotate(t *testing.T) {
	conn := testDB(t)
	uid := mustExec(t, conn, `INSERT INTO users (email, password_hash) VALUES ('r@x.com', 'x')`)
	other := mustExec(t, conn, `INSERT INTO users (email, password_hash) VALUES ('o@x.com', 'x')`)
	s := NewRefreshStore(conn)
	now := time.Now()

	if err := s.Issue("a", "", uid, now, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	expect := func(name, jti string, who int64, at time.Time, want accounts.Rotation) {
		t.Helper()
		got, err := s.Rotate(jti, who, at)
		if err != nil || got != want {
			t.Errorf("%s = %v, %v; want %v", name, got, err, want)
		}
	}
	expect("another user's claim on the jti", "a", other, now, accounts.RotateUnknown)
	expect("unknown jti", "zzz", uid, now, accounts.RotateUnknown)
	expect("first use", "a", uid, now, accounts.RotateOK)
	expect("repeat inside grace", "a", uid, now.Add(10*time.Second), accounts.RotateReplay)
	expect("repeat after a reopen", "a", uid, now.Add(5*time.Minute), accounts.RotateReplay)
	expect("repeat after grace", "a", uid, now.Add(time.Hour), accounts.RotateReuse)

	if err := s.Issue("b", "", uid, now, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err := s.Revoke("b", other, now); err != nil { // someone else's revoke does nothing
		t.Fatal(err)
	}
	expect("not revoked by a stranger", "b", uid, now, accounts.RotateOK)
	if err := s.Revoke("b", uid, now); err != nil {
		t.Fatal(err)
	}
	expect("revoked", "b", uid, now, accounts.RotateRevoked)
}

func TestRefreshStoreIssueDropsExpiredRows(t *testing.T) {
	conn := testDB(t)
	uid := mustExec(t, conn, `INSERT INTO users (email, password_hash) VALUES ('r@x.com', 'x')`)
	s := NewRefreshStore(conn)
	now := time.Now()
	if err := s.Issue("old", "", uid, now.Add(-48*time.Hour), now.Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err := s.Issue("new", "", uid, now, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := conn.QueryRow(`SELECT COUNT(*) FROM refresh_tokens`).Scan(&n); err != nil || n != 1 {
		t.Errorf("rows = %d, %v; want only the unexpired one", n, err)
	}
}
