package controllers

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"log"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// The limits that protect an account are kept in the database: a server that sleeps between visits
// would forget them, and two servers side by side would each allow the whole of them.
var (
	// loginByEmail caps password guesses against one account however many addresses they
	// come from; the per-address limit in front of the route cannot see a distributed
	// attack. It is a ceiling, loose enough that one caller cannot hold a victim out
	// with a trickle. Only failures count; a good login gives its use back.
	loginByEmail = accounts.Limit{Name: "login-email", Burst: 20, Every: time.Minute / 20}
	// loginByPair is the strict one, for address plus email. A guesser is stopped here long
	// before the account-wide ceiling, and the owner, coming from a different address, never
	// shares it.
	loginByPair = accounts.Limit{Name: "login-pair", Burst: 5, Every: time.Minute / 5}
	// reauthByUser caps current-password guesses by a signed-in caller (a stolen access
	// token would otherwise be a password oracle). Only failures count.
	reauthByUser = accounts.Limit{Name: "reauth", Burst: 5, Every: time.Minute}
	// resetByEmail is for the address as typed, with or without an account: never more than 3 in an hour.
	resetByEmail = accounts.Limit{Name: "reset-email", Burst: 2, Every: time.Hour}
	// mailByUser is the mail one account gets, at most 5 in a day, so that a few accounts cannot use up
	// what the limit of the whole server leaves for everybody.
	mailByUser = accounts.Limit{Name: "mail-user", Burst: 3, Every: 12 * time.Hour}
)

// use is one use of a limit by whoever the parts say. They are stored as a keyed hash: an address or an
// IP address does not belong in a table of its own.
func use(l accounts.Limit, by ...string) accounts.Use {
	return accounts.Use{Limit: l, By: keyed("limit", by...)[:32]}
}

// keyed is a hash that somebody with a copy of the database cannot make.
func keyed(what string, parts ...string) string {
	m := hmac.New(sha256.New, []byte(config.C.JWTSecret))
	m.Write([]byte(what))
	for _, p := range parts {
		m.Write([]byte("\x00" + p))
	}
	return hex.EncodeToString(m.Sum(nil))
}

// take spends the uses, or answers for the request and reports false.
func (h *Handler) take(c *gin.Context, uses ...accounts.Use) bool {
	wait, err := h.accounts.Take(c.Request.Context(), h.now(), uses...)
	if err != nil {
		if !utils.DBError(c, err) {
			utils.InternalError(c)
		}
		return false
	}
	if wait > 0 {
		middleware.Reject(c, wait)
		return false
	}
	return true
}

// giveBack returns uses that turned out not to count. Failing to only makes the limit stricter.
func (h *Handler) giveBack(ctx context.Context, uses ...accounts.Use) {
	if err := h.accounts.GiveBack(context.WithoutCancel(ctx), uses...); err != nil {
		log.Printf("limits: %v", err)
	}
}
