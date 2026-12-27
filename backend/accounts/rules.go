package accounts

import "time"

// Rotation is what presenting a refresh token amounted to.
type Rotation int

const (
	// RotateOK: first use. The token is now spent and the caller may mint its successor.
	RotateOK Rotation = iota
	// RotateReplay: spent moments ago. A client whose response was lost in flight retries
	// with the token it still holds; treating that as theft would sign people out for
	// walking through a dead spot, so inside the grace window it is served again.
	RotateReplay
	// RotateReuse: spent longer ago than the grace window. Someone holds a copy of a token
	// that has already been rotated away, so the owner or a thief is presenting a stale
	// one. The caller revokes the user's sessions.
	RotateReuse
	// RotateRevoked: logged out.
	RotateRevoked
	// RotateUnknown: no such token for this user (purged, restored from backup, forged
	// claims behind a valid signature).
	RotateUnknown
)

// RefreshGrace is how long a refresh token that has already been rotated may be presented
// again and still be served rather than treated as theft. It covers the one honest cause of
// a repeat, a response lost after the server committed (a dropped connection, a client
// killed mid-write), and nothing a thief could use at leisure. It is minutes, not seconds:
// the client's request timeout is 20s, and an app killed or offline between the server's
// commit and its own storage write only retries when it is reopened, which takes longer
// than the few seconds that would be left. Reuse past it signs every device out.
const RefreshGrace = 10 * time.Minute

// Session is a recorded refresh token. Used and Revoked are zero until it is.
type Session struct{ Used, Revoked time.Time }

// Rotate decides, and marks the token used when it is the first time.
func (s *Session) Rotate(now time.Time) Rotation {
	switch {
	case !s.Revoked.IsZero():
		return RotateRevoked
	case s.Used.IsZero():
		s.Used = now
		return RotateOK
	case now.Sub(s.Used) <= RefreshGrace:
		return RotateReplay
	}
	return RotateReuse
}

const (
	// CodeLife is how long a code works, and codeTries how many tries it takes.
	CodeLife  = 15 * time.Minute
	codeTries = 5
	// Wrong tries are also counted over all of an account's codes: codeFails within codeWindow, and
	// no code works for codeLock.
	codeFails  = 10
	codeWindow = time.Hour
	codeLock   = time.Hour
)

// Code is an account's newest code for a new password, and how often a wrong one was tried. The zero
// Code is an account that never asked for one. Moments are unix seconds.
type Code struct {
	Hash        string
	Expires     int64
	Tries       int
	Fails       int
	FailsFrom   int64
	LockedUntil int64
}

// Renew puts a new code in place of the old one. It reports locked, and changes nothing, while the
// account takes no codes.
func (c *Code) Renew(hash string, now time.Time) (locked bool) {
	if c.LockedUntil > now.Unix() {
		return true
	}
	c.Hash, c.Expires, c.Tries = hash, now.Add(CodeLife).Unix(), 0
	return false
}

// Try spends one try and answers with the hash to compare with, or ErrNoReset and nothing spent.
func (c *Code) Try(now time.Time) (hash string, err error) {
	at := now.Unix()
	if c.Hash == "" || c.Expires <= at || c.Tries >= codeTries || c.LockedUntil > at {
		return "", ErrNoReset
	}
	c.Tries++
	if now.Sub(time.Unix(c.FailsFrom, 0)) >= codeWindow {
		c.Fails, c.FailsFrom = 0, at
	}
	if c.Fails++; c.Fails >= codeFails {
		c.Fails, c.LockedUntil = 0, now.Add(codeLock).Unix()
	}
	return c.Hash, nil
}

// Limit allows Burst at once and then one each Every.
type Limit struct {
	Name  string
	Burst int
	Every time.Duration
}

// Use is one use of a limit by somebody. By is stored, so it must hold nothing personal.
type Use struct {
	Limit
	By string
}

// Row is the name a use is stored under.
func (u Use) Row() string { return u.Name + ":" + u.By }

// Take is one use of a limit that is whole again at the moment whole, which is all that is stored of
// it: without a row it is whole. It gives the next such moment, or how long to wait.
func (l Limit) Take(whole, now time.Time) (next time.Time, wait time.Duration) {
	if whole.Before(now) {
		whole = now
	}
	next = whole.Add(l.Every)
	if wait = next.Sub(now) - time.Duration(l.Burst)*l.Every; wait > 0 {
		return whole, wait
	}
	return next, 0
}
