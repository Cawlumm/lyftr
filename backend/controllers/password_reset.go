package controllers

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"math/big"
	"strconv"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/mail"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// Mailer sends one message. Sending is slow and may fail; only RunMail calls it.
type Mailer interface {
	Send(to, subject, body string) error
}

// resetFloor is how long a refused code takes to answer, more than the work behind any refusal, so
// that the time does not tell whether the address has an account.
const resetFloor = 300 * time.Millisecond

// passwordReset is what resetting by mail needs. No answer of it may tell whether an address has an
// account, so the request only puts the address in a line: the lookup, the code and the mail all
// happen in RunMail, after everybody has had the same answer.
type passwordReset struct {
	mailer Mailer
	line   chan string
	// byEmail takes the address as typed, with or without an account: 3 at once, then 3 an hour.
	byEmail *middleware.Limiter
	// daily is for the whole server, so that nobody can use it to send mail without end.
	daily *middleware.Limiter
}

func newPasswordReset(c *config.Config) *passwordReset {
	if c == nil || !c.Mail.Enabled() {
		return nil
	}
	return &passwordReset{
		mailer:  mail.NewSender(c.Mail),
		line:    make(chan string, 100),
		byEmail: middleware.NewLimiterEvery(20*time.Minute, 3, 10000),
		daily:   middleware.NewLimiterEvery(24*time.Hour/time.Duration(c.MailDailyLimit), c.MailDailyLimit, 1),
	}
}

// ForgotPassword answers POST /auth/password/forgot: the same whether or not the address has an
// account.
func (h *Handler) ForgotPassword(c *gin.Context) {
	var req models.ForgotPasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}
	if ok, wait := h.reset.byEmail.Allow(strings.ToLower(req.Email)); !ok {
		middleware.Reject(c, wait)
		return
	}
	select {
	case h.reset.line <- req.Email:
		utils.OK(c, gin.H{"requested": true})
	default:
		middleware.Reject(c, time.Minute)
	}
}

// ResetPassword answers POST /auth/password/reset: the code from the mail and a new password. It
// signs nobody in; the person does that with the password they just chose.
func (h *Handler) ResetPassword(c *gin.Context) {
	start := time.Now()
	var req models.ResetPasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}
	// Before the code is tried, so that a password that cannot be stored does not spend one.
	if utils.PasswordTooLong(req.NewPassword) {
		utils.Fail(c, utils.CodePasswordTooLong, nil)
		return
	}
	err := h.completeReset(req)
	if errors.Is(err, stores.ErrNoReset) {
		select {
		case <-time.After(resetFloor - time.Since(start)):
		case <-c.Request.Context().Done():
		}
		utils.Fail(c, utils.CodeResetCodeInvalid, nil)
		return
	}
	if err != nil {
		if !utils.DBError(c, err) {
			utils.InternalError(c)
		}
		return
	}
	utils.OK(c, gin.H{"reset": true})
}

// completeReset answers ErrNoReset for every reason a code is refused.
func (h *Handler) completeReset(req models.ResetPasswordRequest) error {
	user, err := h.s.User.GetByEmail(req.Email)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && isDemoAccount(user.Email)) {
		return stores.ErrNoReset
	}
	if err != nil {
		return err
	}
	stored, err := h.s.Reset.Try(user.ID, time.Now())
	if err != nil {
		return err
	}
	given := resetHash(user, strings.ReplaceAll(req.Code, " ", ""))
	if !hmac.Equal([]byte(stored), []byte(given)) {
		return stores.ErrNoReset
	}
	hash, err := utils.HashPassword(req.NewPassword)
	if err != nil {
		return err
	}
	return h.s.Reset.Complete(user.ID, stored, user.Password, hash)
}

// resetHash is what is stored of a code. It is keyed, because a million codes are soon tried against
// a copied database. It also holds the address and the password it was made for: when either changes,
// also by another way than this, the code is void.
func resetHash(u models.User, code string) string {
	m := hmac.New(sha256.New, []byte(config.C.JWTSecret))
	m.Write([]byte(strings.Join([]string{"password reset", strconv.FormatInt(u.ID, 10), u.Email, u.Password, code}, "\x00")))
	return hex.EncodeToString(m.Sum(nil))
}

// RunMail sends the mail that requests have asked for, one at a time, until ctx ends. What is still
// waiting then is not sent; the person asks again.
func (h *Handler) RunMail(ctx context.Context) {
	if h.reset == nil {
		return
	}
	for {
		select {
		case <-ctx.Done():
			return
		case email := <-h.reset.line:
			if err := h.sendCode(email, time.Now()); err != nil {
				log.Printf("password reset mail: %v", err)
			}
		}
	}
}

func (h *Handler) sendCode(email string, now time.Time) error {
	user, err := h.s.User.GetByEmail(email)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && isDemoAccount(user.Email)) {
		return nil
	}
	if err != nil {
		return err
	}
	if ok, _ := h.reset.daily.Allow(""); !ok {
		return fmt.Errorf("not sent to user %d: MAIL_DAILY_LIMIT is reached", user.ID)
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return err
	}
	code := fmt.Sprintf("%06d", n)
	locked, err := h.s.Reset.Issue(user.ID, resetHash(user, code), now)
	if err != nil {
		return err
	}
	body := "Your code is " + code + ". It works for " + strconv.Itoa(int(stores.ResetCodeLife.Minutes())) + ` minutes.

Enter it in the app together with a new password. Every device that is signed in will be signed out.

If you did not ask for this, do nothing: your password is unchanged. Never give the code to anybody.
`
	if locked {
		body = `Somebody asked for a code to set a new password for your account. We did not make one, because too many wrong codes were entered.

If it was you, wait an hour and ask again. If it was not, do nothing: your password is unchanged.
`
	}
	// To the address as stored, never as typed.
	if err := h.reset.mailer.Send(user.Email, "Set a new Lyftr password", body); err != nil {
		return fmt.Errorf("to user %d: %w", user.ID, err)
	}
	return nil
}
