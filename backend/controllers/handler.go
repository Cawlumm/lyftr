package controllers

import (
	"math"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/firebaseauth"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/phonephotos"
	"github.com/Cawlumm/lyftr-backend/phonesync"
	"github.com/Cawlumm/lyftr-backend/shop"
	"github.com/Cawlumm/lyftr-backend/social"
	"github.com/Cawlumm/lyftr-backend/stores"
)

// Handler carries the injected stores. Every HTTP handler is a method on Handler
// so it reaches the database only through h.s.<Entity>, never the global db.DB.
type Handler struct {
	// s is nil on a server for phones only (NewPhones), which has none of the routes that use it.
	s        *stores.Stores
	accounts accounts.Store
	now      func() time.Time
	// restoreSlot lets one restore at a time hold its file in memory.
	restoreSlot chan struct{}
	// syncByUser holds one account's phones to 60 visits at once, then 30 a minute: a full restore of
	// the largest account fits, a phone stuck in a loop does not. It guards the
	// server and not an account, so it is counted in memory and not in the database.
	syncByUser *middleware.Limiter
	sync       *phonesync.Server
	photos     phonephotos.Store
	// photoByUser holds one account's phones to 600 requests for photos at once, then 60 a minute: a
	// phone that was set up anew fetches both renditions of every photo.
	photoByUser *middleware.Limiter
	// uploading has a place for each photo that may be held in memory at once, one for an account.
	uploading places
	// syncing has a place for each visit that may be decoded and answered at once (Sync).
	syncing chan struct{}
	// visiting holds each account to one of them.
	visiting places
	exports  places
	// reset is nil on a server that sends no mail.
	reset *passwordReset
	// social is nil on a server without a provider to sign in with.
	social *social.Client
	// google is nil unless ACCOUNT_LOGIN=firebase: then Google keeps the passwords (firebase.go).
	google *firebaseauth.Client
}

func NewHandler(s *stores.Stores) *Handler {
	h := NewPhones(s.Accounts, s.Sync, s.PhonePhotos)
	h.s = s
	h.exports.most = maxExports
	return h
}

// SetClock is for a test whose limits must not refill while it runs.
func (h *Handler) SetClock(now func() time.Time) { h.now = now }

// NewPhones is the handler of a server that has only what a phone with its own data needs: accounts and
// sync, with the photos of their exercises. It goes with PHONES_ONLY, which leaves the other routes out.
func NewPhones(a accounts.Store, log phonesync.Store, photos phonephotos.Store) *Handler {
	h := &Handler{
		accounts:    a,
		now:         time.Now,
		syncByUser:  middleware.NewLimiter(30, 60, 10000),
		sync:        phonesync.NewServer(log),
		photos:      photos,
		photoByUser: middleware.NewLimiter(60, 600, 10000),
		reset:       newPasswordReset(config.C),
		social:      newSocial(config.C),
		google:      newGoogle(config.C),
		restoreSlot: make(chan struct{}, 1),
	}
	h.syncing, h.exports.most = make(chan struct{}, syncAtOnce), maxPhonesExports
	h.visiting.most = math.MaxInt // syncing bounds them all
	h.uploading.most = maxUploads
	h.sync.MayRead, h.sync.Read = h.mayReadParcels, h.readParcels
	if h.google != nil {
		a.OnDelete(h.forgetUser)
	}
	if config.C != nil && a != nil { // unset in some tests
		a.OnForgetCustomer(shop.New(config.C.RevenueCatProject, config.C.RevenueCatKey).Forget)
	}
	return h
}

// Admins is the handler's user store as AdminOnly needs it.
func (h *Handler) Admins() middleware.Admins { return h.s.User }

// TokenVersions is the accounts as the auth middleware needs them, so routes can
// wire Auth without reaching into the stores.
func (h *Handler) TokenVersions() middleware.TokenVersions { return h.accounts }
