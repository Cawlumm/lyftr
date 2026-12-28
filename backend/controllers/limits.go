package controllers

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"log"
	"strconv"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/phonesync"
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
	// resetByPair is for the address as typed, with or without an account, from one place. By address
	// alone nothing is refused: anybody could then keep the owner from getting a code.
	resetByPair = accounts.Limit{Name: "reset-pair", Burst: 2, Every: time.Hour}
	// mailByUser is the mail one account gets, so that nobody can fill its mailbox. It is loose, because
	// strangers can use it up; the codes in the mails they caused work for the owner too.
	mailByUser = accounts.Limit{Name: "mail-user", Burst: 5, Every: 4 * time.Hour}
	// mailByPlace is what one place can have sent, so that a few cannot use up what the whole server may
	// send in a day.
	mailByPlace = accounts.Limit{Name: "mail-place", Burst: 10, Every: 2 * time.Hour}
	// mailByNetwork is the same for all of a wide IPv6 network, see middleware.Network.
	mailByNetwork = accounts.Limit{Name: "mail-network", Burst: 20, Every: time.Hour}
	// With ACCOUNT_LOGIN=firebase, in the place of the two above: one IPv4 address, or a whole IPv6 /48.
	mailFromNetwork = accounts.Limit{Name: "mail-from", Burst: 5, Every: 4 * time.Hour}
	// mailByOwner is the mail an account gets where it is known, out of the day's reserve. Strangers
	// cannot use it up.
	mailByOwner = accounts.Limit{Name: "mail-owner", Burst: 3, Every: 8 * time.Hour}
	// mailByNew is all that an account made in the last newAccount gets.
	mailByNew = accounts.Limit{Name: "mail-new", Burst: 2, Every: 12 * time.Hour}
	// mailWarned keeps the warning about the shared part of the day's mail to one a day.
	mailWarned = accounts.Limit{Name: "mail-warned", Burst: 1, Every: 24 * time.Hour}
	// spared lets the device that asked for a password change, which did not go as asked, renew its session
	// although every session ended (keepDevice).
	spared = accounts.Limit{Name: "spared", Burst: 1, Every: 30 * 24 * time.Hour}
	// knownPlace is spent while an account has signed in from a place in the last 30 days. The limits
	// that strangers elsewhere can use up do not hold there; those of the place itself do.
	knownPlace = accounts.Limit{Name: "known", Burst: 1, Every: 30 * 24 * time.Hour}
)

// newAccount is how long an account is very new.
const newAccount = 72 * time.Hour

// takeSignup counts a new account against what one network and the whole server may make in a day, or
// answers for the request and reports false. Accounts cost money for as long as they are there. counted is
// for giveBack where no account comes of it; the limits of the minute in front of the routes keep the try.
func (h *Handler) takeSignup(c *gin.Context) (counted []accounts.Use, ok bool) {
	var spent []accounts.Use
	for _, l := range []struct {
		setting, name string
		a             int
		by            string
	}{
		{"SIGNUP_NETWORK_DAILY_LIMIT", "signup-network", config.C.SignupNetworkDailyLimit, middleware.Network(c)},
		{"SIGNUP_DAILY_LIMIT", "signup-day", config.C.SignupDailyLimit, ""},
	} {
		if l.a == 0 {
			continue
		}
		u := use(dayLimit(l.name, l.a), l.by)
		wait, err := h.accounts.Take(c.Request.Context(), h.now(), u)
		if err == nil && wait == 0 {
			spent = append(spent, u)
			continue
		}
		h.giveBack(c.Request.Context(), spent...)
		switch {
		case err == nil:
			log.Printf("WARNING: %s is reached, no new account for the next %s", l.setting, wait.Round(time.Minute))
			middleware.Reject(c, wait)
		case !utils.DBError(c, err):
			utils.InternalError(c)
		}
		return nil, false
	}
	return spent, true
}

// parcelsRead is what was read of an account for its phones today. Reading parcels is what a visit costs,
// wherever the phone says it stands.
func parcelsRead(uid int64) accounts.Use {
	return use(dayLimit("sync-read", config.C.SyncReadDailyLimit), strconv.FormatInt(uid, 10))
}

// mayReadParcels refuses a visit that would read, once the account has had its day's parcels.
func (h *Handler) mayReadParcels(ctx context.Context, uid int64) error {
	if config.C.SyncReadDailyLimit == 0 {
		return nil
	}
	u := parcelsRead(uid)
	spent, err := h.accounts.Spent(ctx, h.now(), u)
	if err == nil && spent {
		log.Printf("WARNING: SYNC_READ_DAILY_LIMIT is reached by user %d", uid)
		return &phonesync.LaterError{Wait: max(time.Minute, u.Every)}
	}
	return err
}

// readParcels counts what an answer read. The last one of the day may go over.
func (h *Handler) readParcels(ctx context.Context, uid int64, parcels int) error {
	if config.C.SyncReadDailyLimit == 0 {
		return nil
	}
	u := parcelsRead(uid)
	u.Cost = parcels
	_, err := h.accounts.Take(ctx, h.now(), u)
	return err
}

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
	if len(uses) == 0 {
		return
	}
	if err := h.accounts.GiveBack(context.WithoutCancel(ctx), uses...); err != nil {
		log.Printf("limits: %v", err)
	}
}

// known tells whether the account with this address has signed in from where the request comes from.
// Not being able to tell only makes the limits stricter.
func (h *Handler) known(c *gin.Context, email string) bool {
	yes, err := h.accounts.Spent(c.Request.Context(), h.now(), use(knownPlace, middleware.Place(c), accounts.Key(email)))
	if err != nil {
		log.Printf("limits: %v", err)
	}
	return yes
}

// remember makes the place of the request known for 30 days from now. A place that was made known within
// the last day is left as it is, which saves writing it at every renewal of a session.
func (h *Handler) remember(c *gin.Context, email string) {
	ctx, known := c.Request.Context(), use(knownPlace, middleware.Place(c), accounts.Key(email))
	left, err := h.accounts.Take(ctx, h.now(), known)
	if err == nil && left > 0 && left < knownPlace.Every-24*time.Hour {
		if err = h.accounts.GiveBack(ctx, known); err == nil {
			_, err = h.accounts.Take(ctx, h.now(), known)
		}
	}
	if err != nil {
		log.Printf("limits: %v", err)
	}
}
