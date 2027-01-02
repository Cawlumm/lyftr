package controllers

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"log"
	"strconv"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/social"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

var validate = utils.NewValidator()

// registrationOpen reports whether a new account may be created right now. Errors are
// reported as closed: advertising an open instance because a COUNT failed is the wrong
// direction to fail.
func (h *Handler) registrationOpen() (bool, error) {
	switch config.C.Registration {
	case config.RegistrationClosed:
		return false, nil
	case config.RegistrationFirstUser:
		n, err := h.s.User.Count()
		if err != nil {
			return false, err
		}
		return n == 0, nil
	default:
		return true, nil
	}
}

// inviteAccepted is true when no code is configured, or the given one matches. Digests are
// compared so the answer's timing does not depend on how much of the code was right or how
// long it is.
func inviteAccepted(want, got string) bool {
	if want == "" {
		return true
	}
	a, b := sha256.Sum256([]byte(want)), sha256.Sum256([]byte(strings.TrimSpace(got)))
	return subtle.ConstantTimeCompare(a[:], b[:]) == 1
}

// mayRegister holds a new account to what this server asks for, whichever way it is made, and tells when
// the person agreed to the terms, nil if it has none. It answers itself when something is missing.
// counted is what was spent of the day's sign-ups: give it back when no account is made.
func (h *Handler) mayRegister(c *gin.Context, open bool, invite string, consent bool, password string) (consentAt *time.Time, counted []accounts.Use, ok bool) {
	asks := config.C.ConsentRequired()
	switch {
	case !open:
		utils.Fail(c, utils.CodeRegistrationClosed, nil)
	case !inviteAccepted(config.C.InviteCode, invite):
		utils.Fail(c, utils.CodeInviteCodeInvalid, nil)
	case asks && !consent:
		utils.Fail(c, utils.CodeConsentRequired, nil)
	// Before hashing and before the day's count: bcrypt refuses anything over 72 bytes outright, and mapping
	// that to a 500 told the user the server had broken on input their password manager generates by default.
	case utils.PasswordTooLong(password):
		utils.Fail(c, utils.CodePasswordTooLong, nil)
	default:
		if counted, ok = h.takeSignup(c); ok && asks {
			now := time.Now().UTC()
			consentAt = &now
		}
	}
	return consentAt, counted, ok
}

// creator is what makes an account on this server.
func (h *Handler) creator() func(context.Context, string, string, *time.Time, ...accounts.Identity) (models.User, error) {
	if config.C.Registration == config.RegistrationFirstUser {
		return h.s.Accounts.CreateFirst
	}
	return h.accounts.Create
}

func (h *Handler) Register(c *gin.Context) {
	// Before binding or hashing: bcrypt on an unauthenticated public endpoint is a free
	// CPU-burn for anyone who finds a closed instance, and the answer does not depend on
	// anything in the body.
	open, err := h.registrationOpen()
	if err != nil {
		utils.DBError(c, err)
		return
	}
	if !open {
		utils.Fail(c, utils.CodeRegistrationClosed, nil)
		return
	}

	var req models.RegisterRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}

	// Before hashing, for the same reason as the closed check: a wrong code must not be
	// a free CPU-burn either.
	consentAt, counted, ok := h.mayRegister(c, open, req.InviteCode, req.Consent, req.Password)
	if !ok {
		return
	}
	made := false
	defer func() {
		if !made {
			h.giveBack(c.Request.Context(), counted...)
		}
	}()

	if h.google != nil {
		made = h.registerAtGoogle(c, req, consentAt)
		return
	}

	hash, err := utils.HashPassword(req.Password)
	if err != nil {
		utils.InternalError(c)
		return
	}

	user, err := h.creator()(c.Request.Context(), req.Email, hash, consentAt)
	if errors.Is(err, stores.ErrRegistrationClosed) {
		utils.Fail(c, utils.CodeRegistrationClosed, nil)
		return
	}
	if errors.Is(err, accounts.ErrEmailTaken) {
		utils.Fail(c, utils.CodeEmailTaken, nil)
		return
	}
	if utils.DBError(c, err) {
		return
	}

	made = true
	h.registered(c, user)
}

// registered answers for an account that was just made with a password.
func (h *Handler) registered(c *gin.Context, user models.User) {
	h.remember(c, user.Email)
	access, refresh, grant, err := h.mintSession(c.Request.Context(), user, "")
	if err != nil {
		utils.InternalError(c)
		return
	}

	utils.Created(c, models.AuthResponse{Token: access, RefreshToken: refresh, User: user, Grant: grant})
}

func (h *Handler) Login(c *gin.Context) {
	var req models.LoginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}

	user, ok := h.checkLogin(c, req.Email, req.Password)
	if !ok {
		return
	}
	h.remember(c, user.Email)

	access, refresh, grant, err := h.mintSession(c.Request.Context(), user, "")
	if err != nil {
		utils.InternalError(c)
		return
	}

	user.Password = ""
	utils.OK(c, models.AuthResponse{Token: access, RefreshToken: refresh, User: user, Grant: grant})
}

// checkLogin gives the account of an address and its password, or answers for the request.
func (h *Handler) checkLogin(c *gin.Context, address, password string) (models.User, bool) {
	uses, ok := h.takeLogin(c, address)
	if !ok {
		return models.User{}, false
	}
	if h.google != nil {
		return h.loginAtGoogle(c, strings.TrimSpace(address), password, uses)
	}

	user, err := h.accounts.ByEmail(c.Request.Context(), address)
	if errors.Is(err, accounts.ErrNone) {
		// Pay the bcrypt round a real account would have cost. Returning straight away
		// made a missing address answer ~12x faster than a wrong password, which tells
		// anyone asking exactly which addresses are registered — undoing the point of
		// giving both cases the same message.
		utils.BurnPasswordComparison(password)
		utils.Fail(c, utils.CodeInvalidCredentials, nil)
		return models.User{}, false
	}
	if utils.DBError(c, err) {
		return models.User{}, false
	}
	if !utils.CheckPassword(password, user.Password) {
		utils.Fail(c, utils.CodeInvalidCredentials, nil)
		return models.User{}, false
	}

	h.giveBack(c.Request.Context(), uses...)
	return user, true
}

// takeLogin spends a try at the password of an address, or answers for the request.
func (h *Handler) takeLogin(c *gin.Context, address string) ([]accounts.Use, bool) {
	// Keyed on the address as typed, folded the way sign-in folds it, and spent before the
	// lookup so an address that does not exist is limited exactly like one that does.
	// A successful login gives its tokens back, so only failures are counted. The demo
	// account's password is published and every visitor shares it, so it is exempt here
	// (the per-address limit on the route still applies).
	email := accounts.Key(strings.TrimSpace(address))
	var uses []accounts.Use
	if !isDemoAccount(email) {
		uses = []accounts.Use{use(loginByPair, middleware.Place(c), email), use(loginByEmail, email)}
		if h.known(c, email) {
			uses = uses[:1]
		}
		if !h.take(c, uses...) {
			return nil, false
		}
	}
	return uses, true
}

// isDemoAccount reports whether the address is the seeded demo user's on an instance that seeds it.
func isDemoAccount(email string) bool { return config.C.DemoMode && config.IsDemoEmail(email) }

// refuseDemo answers 403 when the account is the seeded demo user on an instance that
// seeds it. Its password is published, so letting a visitor change it, move its address or
// delete it would let one of them lock everyone else out of the demo.
func refuseDemo(c *gin.Context, user models.User) bool {
	if isDemoAccount(user.Email) {
		utils.Fail(c, utils.CodeDemoAccountProtected, nil)
		return true
	}
	return false
}

// reauthenticate loads the caller and checks their current password, or a fresh sign-in with a provider
// in its place, writing the refusal itself on failure. The second result is who signed in, with a provider.
func (h *Handler) reauthenticate(c *gin.Context, password string, proof *models.SocialProof) (models.User, social.Person, bool) {
	var who social.Person
	guess := use(reauthByUser, middleware.UserKey(c))
	if !h.take(c, guess) {
		return models.User{}, who, false
	}
	// Looked up by ID, not by the email in the token: an address that changed since the
	// token was minted would otherwise resolve to the wrong row or to none at all.
	user, err := h.accounts.ByID(c.Request.Context(), middleware.UserID(c))
	if errors.Is(err, accounts.ErrNone) {
		utils.Fail(c, utils.CodeAccountNotFound, nil)
		return models.User{}, who, false
	}
	if utils.DBError(c, err) {
		return models.User{}, who, false
	}

	// Before the password is checked, because the demo password is public: a correct one
	// must not be what opens the door. Every account-changing route comes through here.
	if refuseDemo(c, user) {
		return models.User{}, who, false
	}
	if proof != nil {
		var ok bool
		if who, ok = h.vouches(c, user, *proof); !ok {
			return models.User{}, who, false
		}
	} else if !h.currentPassword(c, user, password) {
		return models.User{}, who, false
	}
	h.giveBack(c.Request.Context(), guess)
	return user, who, true
}

// currentPassword checks the password of a signed-in caller, and answers for the request when it is wrong.
func (h *Handler) currentPassword(c *gin.Context, user models.User, password string) bool {
	if h.google != nil {
		return h.passwordAtGoogle(c, user, password)
	}
	if !utils.CheckPassword(password, user.Password) {
		utils.Fail(c, utils.CodeWrongCurrentPassword, nil)
		return false
	}
	return true
}

// ChangePassword sets a new password for the signed-in caller, or a first one for an account without, and ends every other
// session. The device that made the change gets a fresh token pair in the response, so
// it stays signed in while the rest fall off as their access tokens lapse.
func (h *Handler) ChangePassword(c *gin.Context) {
	var req models.ChangePasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}

	user, who, ok := h.reauthenticate(c, req.CurrentPassword, req.Social)
	if !ok {
		return
	}
	// Rejected before hashing. Allowing it would burn a bcrypt round to no effect and,
	// worse, still bump token_version — signing every other device out for a change
	// that never happened.
	if req.CurrentPassword == req.NewPassword {
		utils.Fail(c, utils.CodePasswordUnchanged, nil)
		return
	}

	if utils.PasswordTooLong(req.NewPassword) {
		utils.Fail(c, utils.CodePasswordTooLong, nil)
		return
	}

	keep := accounts.Identity{Provider: who.Provider, Subject: who.Subject}
	var newHash, atGoogle string
	var before []accounts.Identity
	var err error
	if h.google != nil {
		// Before anything changes: with another request at work on the address, nothing does.
		release, err := h.claimAddress(c.Request.Context(), user.Email)
		if err != nil {
			failed(c, err)
			return
		}
		defer release()
		// Read before SetPassword, which may take the identity away.
		if atGoogle, err = h.passwordUser(c.Request.Context(), user.ID); utils.DBError(c, err) {
			return
		}
		if before, err = h.accounts.Identities(c.Request.Context(), user.ID); utils.DBError(c, err) {
			return
		}
		newHash = accounts.NoPassword()
	} else if newHash, err = utils.HashPassword(req.NewPassword); err != nil {
		utils.InternalError(c)
		return
	}

	user.TokenVersion, err = h.accounts.SetPassword(c.Request.Context(), user.ID, user.Password, newHash, keep)
	if errors.Is(err, accounts.ErrPasswordChanged) {
		utils.Fail(c, utils.CodePasswordChangedElsewhere, nil)
		return
	}
	if utils.DBError(c, err) {
		return
	}
	// The sessions have ended before the new password works.
	if h.google != nil && !h.changePasswordAtGoogle(c, &user, newHash, atGoogle, req.NewPassword, before) {
		return
	}

	access, refresh, grant, err := h.mintSession(c.Request.Context(), user, "")
	if err != nil {
		// The password did change — reporting a failure here would send the user off to
		// retry with a password that no longer works. Say what happened instead.
		utils.Fail(c, utils.CodePasswordChangedSignIn, nil)
		return
	}

	utils.OK(c, models.TokenPair{Token: access, RefreshToken: refresh, Grant: grant})
}

// ChangeEmail moves the signed-in caller to a new address and ends every other session,
// as ChangePassword does: with no confirmation mail to the old address, revoking the other
// sessions is the only containment if someone else's session made the change. The device
// that made it gets a fresh token pair in the response and stays signed in. The password
// is checked before the conflict lookup so a wrong password can never learn whether an
// address is registered. Re-submitting the current spelling is a no-op that ends nothing,
// and changing only its letter case is allowed and ends nothing either: the sign-in identity
// is the same, so there is nothing to contain.
func (h *Handler) ChangeEmail(c *gin.Context) {
	var req models.ChangeEmailRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}

	user, _, ok := h.reauthenticate(c, req.CurrentPassword, req.Social)
	if !ok {
		return
	}
	if req.Email == user.Email {
		h.respondWithSession(c, user)
		return
	}

	var updated models.User
	var err error
	if h.google != nil {
		var answered bool
		if updated, answered, err = h.moveAtGoogle(c, user, req.Email); answered {
			return
		}
	} else {
		updated, err = h.accounts.SetEmail(c.Request.Context(), user.ID, user.Password, req.Email)
	}
	if errors.Is(err, accounts.ErrEmailTaken) {
		utils.Fail(c, utils.CodeEmailTaken, nil)
		return
	}
	if errors.Is(err, accounts.ErrPasswordChanged) {
		utils.Fail(c, utils.CodePasswordChangedElsewhere, nil)
		return
	}
	if utils.DBError(c, err) {
		return
	}
	h.respondWithSession(c, updated)
}

// respondWithSession answers with the login-shaped body: a token pair minted at the user's
// current token version, plus the user. The email change already took effect by the time
// this runs, so a minting failure says what happened rather than reporting a failure that
// would send the user off to retry.
func (h *Handler) respondWithSession(c *gin.Context, user models.User) {
	access, refresh, grant, err := h.mintSession(c.Request.Context(), user, "")
	if err != nil {
		utils.Fail(c, utils.CodeEmailChangedSignIn, nil)
		return
	}
	utils.OK(c, models.AuthResponse{Token: access, RefreshToken: refresh, User: user, Grant: grant})
}

// mintSession mints a token pair whose refresh half is recorded server-side, which is what
// lets it be rotated, revoked and recognised if replayed. after is the id of the refresh token it is
// given for, "" when the person signed in.
func (h *Handler) mintSession(ctx context.Context, user models.User, after string) (access, refresh string, grant models.Grant, err error) {
	t, err := utils.GenerateSession(user.ID, user.Email, user.TokenVersion)
	if err != nil {
		return "", "", grant, err
	}
	if err := h.accounts.KeepSession(ctx, t.RefreshID, after, user.ID, time.Now(), t.RefreshExpires); err != nil {
		return "", "", grant, err
	}
	return t.Access, t.Refresh, h.grant(ctx, user), nil
}

// Logout ends the session of the refresh token it is given, so a copy of it, or of the one before,
// stops working at once instead of living out its 30 days. It is public on purpose: the access token is often
// expired by the time someone signs out, and the refresh token is the credential being
// retired. It answers 200 for a token that is invalid, already revoked or never tracked, so
// it is idempotent and tells a prober nothing. Access tokens already issued still run out
// their own hour; there is no list to put them on.
func (h *Handler) Logout(c *gin.Context) {
	var req models.RefreshRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}
	if claims, err := utils.ValidateToken(req.RefreshToken); err == nil && claims.Type == "refresh" && claims.ID != "" {
		if utils.DBError(c, h.accounts.Revoke(c.Request.Context(), claims.ID, claims.UserID, time.Now())) {
			return
		}
	}
	utils.OK(c, gin.H{"logged_out": true})
}

// SignOutEverywhere ends every session of the caller, this one too. It asks for no password: whoever
// has a session could end it anyway, and a person in a hurry must not be held up.
func (h *Handler) SignOutEverywhere(c *gin.Context) {
	// Everybody shares the demo account, so one visitor would sign out all the others.
	if isDemoAccount(c.GetString(middleware.UserEmailKey)) {
		utils.Fail(c, utils.CodeDemoAccountProtected, nil)
		return
	}
	if utils.DBError(c, h.accounts.EndSessions(c.Request.Context(), middleware.UserID(c))) {
		return
	}
	utils.OK(c, gin.H{"signed_out": true})
}

func (h *Handler) RefreshToken(c *gin.Context) {
	var req models.RefreshRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}

	claims, err := utils.ValidateToken(req.RefreshToken)
	if err != nil || claims.Type != "refresh" {
		utils.Fail(c, utils.CodeSessionInvalid, nil)
		return
	}

	// Signature validity says the token was minted by us; it cannot say the credentials
	// behind it still stand. A refresh lives 30 days, so without this check a password change
	// would leave every other device — including whoever the change was meant to evict — able
	// to mint fresh access tokens for a month. The auth middleware makes the same comparison
	// for access tokens on every request, so a revoked device stops at its next request.
	current, err := h.accounts.Version(c.Request.Context(), claims.UserID)
	if errors.Is(err, accounts.ErrNone) {
		utils.Fail(c, utils.CodeSessionInvalid, nil)
		return
	}
	if utils.DBError(c, err) {
		return
	}
	if utils.NormalizeTokenVersion(claims.TokenVersion) != current && !h.kept(c.Request.Context(), claims, current) {
		utils.Fail(c, utils.CodeSessionExpired, nil)
		return
	}

	if h.google != nil && h.changedAtGoogle(c, claims) {
		utils.Fail(c, utils.CodeSessionExpired, nil)
		return
	}

	// A token without a jti predates the table and is served on token_version alone; the
	// pair it earns below is tracked, so each device leaves the untracked shape on its
	// first refresh. A token with one is spent exactly once.
	if claims.ID != "" {
		result, err := h.accounts.Rotate(c.Request.Context(), claims.ID, claims.UserID, time.Now())
		if utils.DBError(c, err) {
			return
		}
		switch result {
		case accounts.RotateRevoked, accounts.RotateUnknown:
			utils.Fail(c, utils.CodeSessionInvalid, nil)
			return
		case accounts.RotateReuse:
			// A token that was already rotated away is being presented long after the
			// fact. Whoever holds it, the server cannot say which of two parties is the
			// owner, so it ends every session and the owner signs in again.
			if utils.DBError(c, h.accounts.EndSessions(c.Request.Context(), claims.UserID)) {
				return
			}
			log.Printf("auth: refresh token reuse for user %s; sessions revoked", logSafeString(strconv.FormatInt(claims.UserID, 10)))
			utils.Fail(c, utils.CodeSessionExpired, nil)
			return
		}
	}

	access, refresh, grant, err := h.mintSession(c.Request.Context(), models.User{ID: claims.UserID, Email: claims.Email, TokenVersion: current}, claims.ID)
	if err != nil {
		utils.InternalError(c)
		return
	}
	// A phone that stays signed in never signs in again.
	h.remember(c, claims.Email)

	utils.OK(c, models.TokenPair{Token: access, RefreshToken: refresh, Grant: grant})
}
