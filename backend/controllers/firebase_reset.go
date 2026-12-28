package controllers

// A new password by the link in Google's mail, with ACCOUNT_LOGIN=firebase. The link opens a page of this
// server, so that the server hears of the reset and ends the sessions.

import (
	"context"
	"crypto/rand"
	_ "embed"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/firebaseauth"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// AccountActionPath is what the action URL of the mail templates in the Firebase console must point at.
// It is never logged: its query holds the code.
const AccountActionPath = "/account/action"

//go:embed account_action.html
var accountActionPage string

// The app's mascot with the key, apps/app/assets/brand/mascot-key.webp: a copy, because Go embeds only what
// is beside it. A test holds the two together.
//
//go:embed mascot-key.webp
var mascotKey []byte

// AccountPicturePath is the picture on the page.
const AccountPicturePath = "/account/mascot-key.webp"

// AccountPicture answers GET AccountPicturePath.
func (h *Handler) AccountPicture(c *gin.Context) {
	c.Header("Cache-Control", "public, max-age=86400")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Data(http.StatusOK, "image/webp", mascotKey)
}

// AccountAction answers GET /account/action with the page that takes the new password. It reads the code
// from its own address and posts it to /auth/password/reset.
func (h *Handler) AccountAction(c *gin.Context) {
	nonce := rand.Text()
	c.Header("Content-Security-Policy", "default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+
		"'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
	c.Header("Referrer-Policy", "no-referrer")
	c.Header("Cache-Control", "no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(strings.ReplaceAll(accountActionPage, "__NONCE__", nonce)))
}

// answerWithin is how long a check that nobody asked for by name waits for Google.
const answerWithin = 3 * time.Second

// sendLink is sendCode where Google makes the code: it mails the link, or with a mail server we do. language is the one the person asked in, from the
// address they asked from.
func (h *Handler) sendLink(ctx context.Context, email, language, from, place, network string, known bool) error {
	user, err := h.accounts.ByEmail(ctx, email)
	if errors.Is(err, accounts.ErrNone) {
		return nil
	}
	if err != nil {
		return err
	}
	uses, err := h.mayMail(ctx, h.now(), user, place, network, known)
	if err != nil {
		return err
	}
	if h.reset.page != "" {
		// Where Google has no password of the account's there is nothing to have a code from, and nothing
		// may be made and joined for a request anybody can send. So the link holds a code of ours.
		if id, err := h.passwordUser(ctx, user.ID); err != nil {
			h.giveBack(ctx, uses...)
			return fmt.Errorf("to user %d: %w", user.ID, err)
		} else if id == "" {
			return h.sendOwnLink(ctx, user, language, uses)
		}
	}
	code := ""
	if err = h.readyForMail(ctx, user); err == nil {
		// To the address as stored, never as typed.
		if h.reset.page == "" {
			err = h.google.SendReset(ctx, user.Email, language, from)
		} else {
			code, err = h.google.ResetCode(ctx, user.Email, from)
		}
	}
	if err != nil {
		// Where we mail, nothing has gone out. Google may have sent its mail unless it refused.
		if h.reset.page != "" || errors.Is(err, firebaseauth.ErrBlocked) {
			h.giveBack(ctx, uses...)
		}
		return fmt.Errorf("to user %d: %w", user.ID, err)
	}
	if h.reset.page == "" {
		return nil
	}
	subject, body := linkMail(h.reset.page, language, code)
	return h.deliver(ctx, user, subject, body, uses)
}

// ownCodes begins a code of ours in a link, which Google's codes, having no dot, cannot.
const ownCodes = "own."

// sendOwnLink mails a link with a code of this server's, for an account without a password. It is kept like
// the code of ACCOUNT_LOGIN=own: it names the account, works once and for accounts.CodeLife, and only as
// long as address and password are those it was made for.
func (h *Handler) sendOwnLink(ctx context.Context, user models.User, language string, uses []accounts.Use) error {
	code := ownCodes + strconv.FormatInt(user.ID, 10) + "." + rand.Text()
	if err := h.accounts.KeepCode(ctx, user.ID, resetHash(user, code), h.now()); err != nil {
		h.giveBack(ctx, uses...)
		return fmt.Errorf("to user %d: %w", user.ID, err)
	}
	subject, body := linkMail(h.reset.page, language, code)
	return h.deliver(ctx, user, subject, body, uses)
}

// byOwnCode is the account a code of ours works for, firebaseauth.ErrCode if it works for none.
func (h *Handler) byOwnCode(ctx context.Context, code string) (models.User, error) {
	number, _, _ := strings.Cut(strings.TrimPrefix(code, ownCodes), ".")
	id, err := strconv.ParseInt(number, 10, 64)
	if err != nil {
		return models.User{}, firebaseauth.ErrCode
	}
	user, err := h.accounts.ByID(ctx, id)
	if errors.Is(err, accounts.ErrNone) {
		return models.User{}, firebaseauth.ErrCode
	}
	if err != nil {
		return models.User{}, err
	}
	works, err := h.accounts.HasCode(ctx, user.ID, resetHash(user, code), h.now())
	if err == nil && !works {
		err = firebaseauth.ErrCode
	}
	return user, err
}

// firstByLink is ResetByLink for a code of ours. The link reached the address, which is the proof that
// joining needs. The user at Google is made now, anew: one that is there without an account, left behind
// or made by somebody else, is removed, and none of it is taken over.
func (h *Handler) firstByLink(c *gin.Context, ctx context.Context, req models.LinkResetRequest, refuse func()) {
	answer := func(err error) {
		switch {
		case errors.Is(err, firebaseauth.ErrCode) || errors.Is(err, accounts.ErrNoReset):
			refuse()
		case errors.Is(err, firebaseauth.ErrWeak):
			utils.Fail(c, utils.CodeValidationFailed, nil)
		case errors.Is(err, accounts.ErrEmailTaken):
			utils.Fail(c, utils.CodeEmailTaken, nil)
		default:
			failed(c, err)
		}
	}
	user, err := h.byOwnCode(ctx, req.Code)
	if err != nil {
		answer(err)
		return
	}
	release, err := h.claimAddress(ctx, user.Email)
	if err != nil {
		answer(err)
		return
	}
	defer release()
	// Read again under the claim.
	if user, err = h.byOwnCode(ctx, req.Code); err != nil {
		answer(err)
		return
	}
	before, err := h.accounts.Identities(ctx, user.ID)
	if utils.DBError(c, err) {
		return
	}
	var id string
	if err = h.freeAddress(ctx, user.Email); err == nil {
		id, err = h.google.Create(ctx, user.Email, req.NewPassword)
	}
	if err != nil {
		answer(err)
		return
	}
	// Nobody signs in with it until it is joined, so the sessions end before the password works.
	hash := accounts.NoPassword()
	if err = h.accounts.UseCode(ctx, user, resetHash(user, req.Code), hash, h.now()); err == nil {
		err = h.accounts.Join(ctx, user.ID, hash, h.passwordWith(id, user.Email))
	}
	if err != nil {
		h.dropUser(ctx, id)
		answer(err)
		return
	}
	h.forgetDropped(c, before)
	h.remember(c, user.Email)
	utils.OK(c, gin.H{"reset": true})
}

// linkMail is the mail with our link, in the language the person asked in where there is one, else English.
func linkMail(page, language, code string) (subject, body string) {
	lang, subject, text := "en", "Set a new Lyftr password", `Open this link to set a new password:

%s

It works once, and only for a short while. Every device that is signed in will be signed out.

If you did not ask for this, do nothing: your password is unchanged. Never give the link to anybody.
`
	if strings.HasPrefix(strings.ToLower(language), "es") {
		lang, subject, text = "es", "Pon una contraseña nueva en Lyftr", `Abre este enlace para poner una contraseña nueva:

%s

Sirve una sola vez y durante poco tiempo. Se cerrará la sesión en todos tus dispositivos.

Si no lo has pedido, no hagas nada: tu contraseña no cambia. No des el enlace a nadie.
`
	}
	link := page + "?" + url.Values{"mode": {"resetPassword"}, "oobCode": {code}, "lang": {lang}}.Encode()
	return subject, fmt.Sprintf(text, link)
}

// CheckLink answers POST /auth/password/reset/check: whose the link is, partly hidden, so that the page can
// say it before anybody types, or that the link does not work. The code is left as it is.
func (h *Handler) CheckLink(c *gin.Context) {
	start := time.Now()
	var req models.LinkCheckRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}
	ctx, cancel := googleContext(c)
	defer cancel()
	var user models.User
	var err error
	if strings.HasPrefix(req.Code, ownCodes) {
		user, err = h.byOwnCode(ctx, req.Code)
	} else {
		var email string
		if email, err = h.google.CheckCode(ctx, req.Code); err == nil {
			user, err = h.accounts.ByEmail(ctx, email)
		}
	}
	if errors.Is(err, firebaseauth.ErrCode) || errors.Is(err, accounts.ErrNone) {
		waitFloor(c, start, resetFloor)
		utils.Fail(c, utils.CodeResetCodeInvalid, nil)
		return
	}
	if err != nil {
		failed(c, err)
		return
	}
	utils.OK(c, gin.H{"email": maskedAddress(user.Email)})
}

// maskedAddress is an address as far as its owner needs it to know it: s…@example.com.
func maskedAddress(email string) string {
	at := strings.LastIndex(email, "@")
	if at < 1 {
		return ""
	}
	first, _ := utf8.DecodeRuneInString(email)
	return string(first) + "…" + email[at:]
}

// ResetByLink answers POST /auth/password/reset with the code of the link. It signs nobody in.
func (h *Handler) ResetByLink(c *gin.Context) {
	start := time.Now()
	var req models.LinkResetRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}
	if utils.PasswordTooLong(req.NewPassword) {
		utils.Fail(c, utils.CodePasswordTooLong, nil)
		return
	}
	ctx, cancel := googleContext(c)
	defer cancel()
	refuse := func() {
		waitFloor(c, start, resetFloor)
		utils.Fail(c, utils.CodeResetCodeInvalid, nil)
	}

	if strings.HasPrefix(req.Code, ownCodes) {
		h.firstByLink(c, ctx, req, refuse)
		return
	}

	// Google says whose code it is, and leaves it unused.
	email, err := h.google.CheckCode(ctx, req.Code)
	if errors.Is(err, firebaseauth.ErrCode) {
		refuse()
		return
	}
	if err != nil {
		failed(c, err)
		return
	}
	user, err := h.accounts.ByEmail(ctx, email)
	if errors.Is(err, accounts.ErrNone) {
		refuse()
		return
	}
	if utils.DBError(c, err) {
		return
	}

	// Our side first: every session has ended, and every identity with another address is gone, before
	// the new password works.
	before, err := h.accounts.Identities(ctx, user.ID)
	if utils.DBError(c, err) {
		return
	}
	hash := accounts.NoPassword()
	_, err = h.accounts.SetPassword(ctx, user.ID, user.Password, hash, accounts.Identity{})
	if errors.Is(err, accounts.ErrPasswordChanged) {
		utils.Fail(c, utils.CodePasswordChangedElsewhere, nil)
		return
	}
	if utils.DBError(c, err) {
		return
	}
	err = h.google.UseCode(ctx, req.Code, req.NewPassword)
	// And again: whoever signed in with the old password between the two has a session of the new version.
	// Also after no answer, when Google may have the new password.
	if !errors.Is(err, firebaseauth.ErrCode) && !errors.Is(err, firebaseauth.ErrWeak) {
		if ended := h.accounts.EndSessions(context.WithoutCancel(ctx), user.ID); ended != nil {
			log.Printf("password reset for user %d: sessions of the moment before stay: %v", user.ID, ended)
		}
	}
	switch {
	case errors.Is(err, firebaseauth.ErrCode):
		refuse()
		return
	case errors.Is(err, firebaseauth.ErrWeak):
		utils.Fail(c, utils.CodeValidationFailed, nil)
		return
	case err != nil:
		failed(c, err)
		return
	}
	// Whose password it is now may be somebody the account did not know: join them. The password is set
	// whatever comes of this.
	id, err := h.google.SignIn(ctx, user.Email, req.NewPassword)
	if err == nil {
		err = h.accounts.Join(ctx, user.ID, hash, h.passwordWith(id, user.Email))
	}
	if err != nil {
		log.Printf("password reset for user %d: the identity was not stored: %v", user.ID, err)
	}
	// Last, when the account holds its user again.
	h.forgetDropped(c, before)
	h.remember(c, user.Email)
	utils.OK(c, gin.H{"reset": true})
}
