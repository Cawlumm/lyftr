package controllers

import (
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/phonesync"
	"github.com/Cawlumm/lyftr-backend/stores"
)

// Handler carries the injected stores. Every HTTP handler is a method on Handler
// so it reaches the database only through h.s.<Entity>, never the global db.DB.
type Handler struct {
	s *stores.Stores
	// loginByEmail caps password guesses against one account however many addresses they
	// come from; the per-address limit in front of the route cannot see a distributed
	// attack. It is a ceiling, loose enough that one caller cannot hold a victim out
	// with a trickle: 20 at once, then 20 a minute. Only failures count; a good login
	// refunds its token.
	loginByEmail *middleware.Limiter
	// loginByPair is the strict one, keyed on address plus email: 5 at once, then 5 a
	// minute. A guesser is stopped here long before the account-wide ceiling, and
	// the owner, coming from a different address, never shares it.
	loginByPair *middleware.Limiter
	// reauthByUser caps current-password guesses by a signed-in caller (a stolen access
	// token would otherwise be a password oracle): 5 at once, then 1 a minute, keyed on the
	// user id. Only failures count; a right password refunds its token.
	reauthByUser *middleware.Limiter
	// restoreSlot lets one restore at a time hold its file in memory.
	restoreSlot chan struct{}
	// syncByUser holds one account's phones to 60 visits at once, then 30 a minute: a full restore of
	// the largest account fits, a phone stuck in a loop does not.
	syncByUser *middleware.Limiter
	sync       *phonesync.Server
	exports    exports
	// reset is nil on a server that sends no mail.
	reset *passwordReset
}

func NewHandler(s *stores.Stores) *Handler {
	return &Handler{
		s:            s,
		loginByEmail: middleware.NewLimiter(20, 20, 10000),
		loginByPair:  middleware.NewLimiter(5, 5, 10000),
		reauthByUser: middleware.NewLimiter(1, 5, 10000),
		restoreSlot:  make(chan struct{}, 1),
		syncByUser:   middleware.NewLimiter(30, 60, 10000),
		sync:         phonesync.NewServer(s.Sync),
		reset:        newPasswordReset(config.C),
	}
}

// TokenVersions is the handler's user store as the auth middleware needs it, so routes can
// wire Auth without reaching into the stores.
// Admins is the handler's user store as AdminOnly needs it.
func (h *Handler) Admins() middleware.Admins { return h.s.User }

func (h *Handler) TokenVersions() middleware.TokenVersions { return h.s.User }
