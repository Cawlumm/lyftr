package accounts

import (
	"crypto/rand"
	"strings"
	"time"
)

// Identity is somebody at a provider such as Apple or Google. Provider and Subject say who it is. Email is
// the address the provider confirmed when it was joined to the account; it identifies nobody.
type Identity struct {
	Provider string    `json:"provider"`
	Subject  string    `json:"subject"`
	Email    string    `json:"email"`
	Added    time.Time `json:"added_at"`
}

// Confirms tells whether the provider said that the person has this address. A new password, also one set
// by mail, leaves only such identities. Else a stranger could make an account with an identity of their own
// and move it to an address that is not theirs, or, knowing a password for a while, move somebody's account
// to their own address, join it and move it back: either way they would still get in after the owner has
// set a new password.
func (i Identity) Confirms(email string) bool { return Key(i.Email) == Key(email) }

// Same tells whether the two are one person at one provider.
func (i Identity) Same(as Identity) bool { return i.Provider == as.Provider && i.Subject == as.Subject }

const noPassword = "none:"

// NoPassword is stored as the hash of an account without a password. No password matches it. Each is
// another one, so that whatever compares hashes to see a change (SetPassword, codes) works for it too.
func NoPassword() string { return noPassword + rand.Text() }

// HasPassword tells whether a stored hash is one of a password.
func HasPassword(hash string) bool { return !strings.HasPrefix(hash, noPassword) }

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

// CodeLife is how long a code for a new password works. It is not counted how often a wrong one is
// tried: a code has 50 bits, and a count would let anybody shut the owner out by using it up.
const CodeLife = 15 * time.Minute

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
	// Cost is how many uses this is, where that is known only afterwards. 0 is one.
	Cost int
}

// Take is Limit.Take for Cost uses at once. It refuses only when not one is left, so what was done already
// is counted whole, and what it took too much is waited for.
func (u Use) Take(whole, now time.Time) (next time.Time, wait time.Duration) {
	if next, wait = u.Limit.Take(whole, now); wait == 0 && u.Cost > 1 {
		next = next.Add(time.Duration(u.Cost-1) * u.Every)
	}
	return next, wait
}

// Row is the name a use is stored under.
func (u Use) Row() string { return u.Name + ":" + u.By }

// Take is one use of a limit that is whole again at the moment whole, which is all that is stored of
// it: without a row it is whole. It gives the next such moment, or how long to wait.
func (l Limit) Take(whole, now time.Time) (next time.Time, wait time.Duration) {
	if whole.Before(now) {
		whole = now
	}
	// Later than a use can make it only when a clock was wrong or the limit was a longer one. Nobody
	// waits for that.
	if latest := now.Add(time.Duration(l.Burst) * l.Every); whole.After(latest) {
		whole = latest
	}
	next = whole.Add(l.Every)
	if wait = next.Sub(now) - time.Duration(l.Burst)*l.Every; wait > 0 {
		return whole, wait
	}
	return next, 0
}
