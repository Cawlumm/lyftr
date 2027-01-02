package controllers

import (
	"cmp"
	"context"
	"errors"
	"log"
	"slices"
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

const (
	// socialFresh is how old a sign-in with a provider may be where it stands for the password.
	socialFresh = 10 * time.Minute
	// revokeTime is how long somebody who deletes their account waits for Apple at most.
	revokeTime = 10 * time.Second
)

func newSocial(c *config.Config) *social.Client {
	if c == nil || len(c.Social.Providers()) == 0 {
		return nil
	}
	return social.New(c.Social, nil)
}

// SocialSignIn answers POST /auth/social: signing in with Apple or Google, which makes an account the first
// time. The account is found by who the person is at the provider and never by the address alone: sign-up
// does not prove that an address is somebody's, so an account that has it may be a stranger's. It is joined
// only with its password, which its owner can set by mail.
func (h *Handler) SocialSignIn(c *gin.Context) {
	var req models.SocialSignInRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}
	who, ok := h.checkSocial(c, req.SocialProof)
	if !ok {
		return
	}
	defer h.dropUnused(c, who)
	created := false
	user, err := h.accounts.ByIdentity(c.Request.Context(), who.Provider, who.Subject)
	switch {
	case errors.Is(err, accounts.ErrNone):
		if user, created, ok = h.joinOrCreate(c, req, who); !ok {
			return
		}
	case err != nil:
		utils.DBError(c, err)
		return
	default:
		if !h.spend(c, who) {
			return
		}
	}
	h.remember(c, user.Email)
	access, refresh, grant, err := h.mintSession(c.Request.Context(), user, "")
	if err != nil {
		utils.InternalError(c)
		return
	}
	utils.OK(c, models.SocialSignInResponse{AuthResponse: models.AuthResponse{Token: access, RefreshToken: refresh, User: user, Grant: grant}, Created: created})
}

// joinOrCreate is for somebody the server does not know yet. It writes the answer itself when it fails.
func (h *Handler) joinOrCreate(c *gin.Context, req models.SocialSignInRequest, who social.Person) (user models.User, created, ok bool) {
	ctx := c.Request.Context()
	if who.Email == "" || validate.Var(who.Email, "email") != nil {
		utils.Fail(c, utils.CodeSocialEmailMissing, nil)
		return user, false, false
	}
	with := accounts.Identity{Provider: who.Provider, Subject: who.Subject, Email: who.Email, Added: h.now().UTC()}
	there, err := h.accounts.ByEmail(ctx, who.Email)
	if err != nil && !errors.Is(err, accounts.ErrNone) {
		utils.DBError(c, err)
		return user, false, false
	}
	if err == nil {
		// Another request may have made it for them a moment ago.
		if user, err = h.accounts.ByIdentity(ctx, who.Provider, who.Subject); err == nil {
			return user, false, h.spend(c, who)
		} else if !errors.Is(err, accounts.ErrNone) {
			utils.DBError(c, err)
			return user, false, false
		}
		if req.Password == "" {
			methods, err := h.methods(ctx, there)
			if !utils.DBError(c, err) {
				utils.Fail(c, utils.CodeSocialAccountExists, map[string]any{"methods": methods})
			}
			return user, false, false
		}
		if refuseDemo(c, there) {
			return user, false, false
		}
		if user, ok = h.checkLogin(c, who.Email, req.Password); !ok || !h.spend(c, who) {
			return user, false, false
		}
		before, err := h.accounts.Identities(ctx, user.ID)
		if utils.DBError(c, err) {
			return user, false, false
		}
		ok = h.stored(c, who, h.accounts.Join(ctx, user.ID, user.Password, with))
		h.forgetDropped(c, before) // the join takes the place of another one from the same provider
		return user, false, ok
	}

	open, err := h.registrationOpen()
	if err != nil {
		utils.DBError(c, err)
		return user, false, false
	}
	consentAt, counted, ok := h.mayRegister(c, open, req.InviteCode, req.Consent, "") // no password of its own
	if !ok {
		return user, false, false
	}
	made := false
	defer func() {
		if !made {
			h.giveBack(ctx, counted...)
		}
	}()
	if !h.spend(c, who) {
		return user, false, false
	}
	user, err = h.creator()(ctx, who.Email, accounts.NoPassword(), consentAt, with)
	made = err == nil
	if errors.Is(err, accounts.ErrEmailTaken) || errors.Is(err, accounts.ErrIdentityTaken) {
		// The same, between the lookup and here.
		if theirs, err := h.accounts.ByIdentity(ctx, who.Provider, who.Subject); err == nil {
			return theirs, false, true
		}
	}
	return user, true, h.stored(c, who, err)
}

// stored answers for an account that could not be made or joined. Where nothing was stored for sure, the
// sign-in can be used again.
func (h *Handler) stored(c *gin.Context, who social.Person, err error) bool {
	if err == nil {
		return true
	}
	if slices.ContainsFunc([]error{stores.ErrRegistrationClosed, accounts.ErrEmailTaken, accounts.ErrPasswordChanged, accounts.ErrIdentityTaken},
		func(known error) bool { return errors.Is(err, known) }) {
		h.giveBack(c.Request.Context(), h.once(who))
	}
	switch {
	case errors.Is(err, stores.ErrRegistrationClosed):
		utils.Fail(c, utils.CodeRegistrationClosed, nil)
	case errors.Is(err, accounts.ErrEmailTaken):
		utils.Fail(c, utils.CodeEmailTaken, nil)
	case errors.Is(err, accounts.ErrPasswordChanged):
		utils.Fail(c, utils.CodePasswordChangedElsewhere, nil)
	case errors.Is(err, accounts.ErrIdentityTaken): // the next try finds the account
		utils.Fail(c, utils.CodeSocialInvalid, nil)
	default:
		utils.DBError(c, err)
	}
	return false
}

// methods are the ways into an account: "password" and the names of providers.
func (h *Handler) methods(ctx context.Context, u models.User) ([]string, error) {
	ways := []string{}
	if accounts.HasPassword(u.Password) {
		ways = append(ways, "password")
	}
	all, err := h.accounts.Identities(ctx, u.ID)
	for _, i := range all {
		ways = append(ways, i.Provider)
	}
	return ways, err
}

// checkSocial tells who signed in with the provider, or answers for the request.
func (h *Handler) checkSocial(c *gin.Context, p models.SocialProof) (who social.Person, ok bool) {
	if h.google != nil {
		return h.socialAtGoogle(c, p)
	}
	err := social.ErrOff
	if h.social != nil {
		who, err = h.social.Check(c.Request.Context(), p.Provider, p.IDToken, p.Nonce, h.now())
	}
	switch {
	case err == nil:
		return who, true
	case errors.Is(err, social.ErrOff):
		utils.Fail(c, utils.CodeSocialNotOffered, nil)
	case errors.Is(err, social.ErrUnreachable):
		utils.Fail(c, utils.CodeSocialUnreachable, nil)
	default:
		utils.Fail(c, utils.CodeSocialInvalid, nil)
	}
	return who, false
}

// once is the only use of a sign-in with a provider: a limit of one, for as long as the token would work.
func (h *Handler) once(who social.Person) accounts.Use {
	// The provider's id of the person: Firebase's is another one after the user was removed.
	return use(accounts.Limit{Name: "social", Burst: 1, Every: max(time.Second, who.Expires.Sub(h.now()))}, who.Provider, cmp.Or(who.AtProvider, who.Subject), who.Nonce)
}

// spend makes a sign-in with a provider work once.
func (h *Handler) spend(c *gin.Context, who social.Person) bool {
	wait, err := h.accounts.Take(c.Request.Context(), h.now(), h.once(who))
	if err != nil {
		if !utils.DBError(c, err) {
			utils.InternalError(c)
		}
		return false
	}
	if wait > 0 {
		utils.Fail(c, utils.CodeSocialInvalid, nil)
		return false
	}
	return true
}

// vouches is a sign-in with a provider in the place of the current password. It answers itself when it is
// not one of this account's, or not from just now.
func (h *Handler) vouches(c *gin.Context, user models.User, proof models.SocialProof) (social.Person, bool) {
	who, ok := h.checkSocial(c, proof)
	if !ok {
		return who, false
	}
	defer h.dropUnused(c, who)
	if h.now().Sub(who.Issued) > socialFresh {
		utils.Fail(c, utils.CodeSocialInvalid, nil)
		return who, false
	}
	owner, err := h.accounts.ByIdentity(c.Request.Context(), who.Provider, who.Subject)
	if err != nil && !errors.Is(err, accounts.ErrNone) {
		utils.DBError(c, err)
		return who, false
	}
	if err != nil || owner.ID != user.ID {
		utils.Fail(c, utils.CodeSocialOtherAccount, nil)
		return who, false
	}
	return who, h.spend(c, who)
}

// SignInMethods answers GET /me/sign-in: how the caller can sign in, so that the app knows what to ask for
// before it changes or deletes the account.
func (h *Handler) SignInMethods(c *gin.Context) {
	ctx, uid := c.Request.Context(), middleware.UserID(c)
	user, err := h.accounts.ByID(ctx, uid)
	if errors.Is(err, accounts.ErrNone) {
		utils.Fail(c, utils.CodeAccountNotFound, nil)
		return
	}
	if utils.DBError(c, err) {
		return
	}
	all, err := h.accounts.Identities(ctx, uid)
	if utils.DBError(c, err) {
		return
	}
	linked, password := []gin.H{}, accounts.HasPassword(user.Password)
	for _, i := range all {
		// With ACCOUNT_LOGIN=firebase the password is Google's, which is an identity like theirs.
		if i.Provider == passwordIdentity {
			password = true
			continue
		}
		linked = append(linked, gin.H{"provider": i.Provider, "email": i.Email, "added_at": i.Added})
	}
	utils.OK(c, gin.H{"password": password, "social": linked})
}

// belongsToApple tells whether Apple has to hear when the account goes.
func belongsToApple(all []accounts.Identity) bool {
	return slices.ContainsFunc(all, func(i accounts.Identity) bool { return i.Provider == social.Apple })
}

// revokeApple tells Apple that somebody left, with the code of the sign-in they left with. The account is
// gone by now, so a failure is only reported: the person can do it in Apple's settings themselves.
func (h *Handler) revokeApple(ctx context.Context, uid int64, who social.Person, code string) bool {
	if who.Provider != social.Apple || code == "" {
		return false
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), revokeTime)
	defer cancel()
	if err := h.social.RevokeApple(ctx, who.Client, code, h.now()); err != nil {
		log.Printf("deleted account %d, but Apple was not told: %v", uid, err)
		return false
	}
	return true
}
