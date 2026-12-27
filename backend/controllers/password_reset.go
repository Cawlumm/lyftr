package controllers

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log"
	"net"
	"net/textproto"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/mail"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// Mailer sends one message. Sending is slow and may fail; only sendCode calls it.
type Mailer interface {
	Send(to, subject, body string) error
}

// resetFloor is how long a refused code takes to answer, more than the work behind any refusal, so
// that the time does not tell whether the address has an account.
const resetFloor = 300 * time.Millisecond

// forgotTime is how long every request for a code takes to answer, whatever happened meanwhile. A mail
// server is done well within it. The mail is sent while the person waits because some hosts stop a
// server's processor as soon as it has answered.
const forgotTime = 3 * time.Second

// passwordReset is what resetting by mail needs. No answer of it may tell whether an address has an
// account, so the lookup, the code and the mail happen beside the answer and never change it.
type passwordReset struct {
	mailer  Mailer
	daily   accounts.Limit
	wait    time.Duration
	sending sync.WaitGroup
}

func newPasswordReset(c *config.Config) *passwordReset {
	if c == nil || !c.Mail.Enabled() {
		return nil
	}
	// A limit gives its burst and then what flows in, so each gets a half of the day's.
	later := max(1, c.MailDailyLimit/2)
	return &passwordReset{
		mailer: mail.NewSender(c.Mail),
		daily:  accounts.Limit{Name: "mail-day", Burst: max(1, c.MailDailyLimit-later), Every: 24 * time.Hour / time.Duration(later)},
		wait:   forgotTime,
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
	place, network := middleware.Place(c), middleware.Network(c)
	if !h.take(c, use(resetByPair, place, accounts.Key(req.Email))) {
		return
	}
	ctx, known := context.WithoutCancel(c.Request.Context()), h.known(c, req.Email)
	h.reset.sending.Go(func() {
		if err := h.sendCode(ctx, req.Email, place, network, known); err != nil {
			log.Printf("password reset mail: %v", err)
		}
	})
	// Also when the caller has hung up: the request is what keeps the server awake for the mail.
	time.Sleep(h.reset.wait)
	utils.OK(c, gin.H{"requested": true})
}

// FinishMail waits for the mails that are being sent. Call it once no request can come in any more.
func (h *Handler) FinishMail() {
	if h.reset != nil {
		h.reset.sending.Wait()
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
	err := h.completeReset(c.Request.Context(), req)
	if errors.Is(err, accounts.ErrNoReset) {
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
	// Whoever had the mail is the owner, also when strangers have used up what the account may try.
	h.remember(c, req.Email)
	utils.OK(c, gin.H{"reset": true})
}

// completeReset answers ErrNoReset for every reason a code is refused. A database that fails while the
// code is looked up is one of them: only an address with an account gets that far.
func (h *Handler) completeReset(ctx context.Context, req models.ResetPasswordRequest) error {
	user, err := h.accounts.ByEmail(ctx, req.Email)
	if errors.Is(err, accounts.ErrNone) || (err == nil && isDemoAccount(user.Email)) {
		return accounts.ErrNoReset
	}
	if err != nil {
		return err
	}
	code := resetHash(user, readCode(req.Code))
	if ok, err := h.accounts.HasCode(ctx, user.ID, code, h.now()); err != nil {
		log.Printf("password reset for user %d: %v", user.ID, err)
		return accounts.ErrNoReset
	} else if !ok {
		return accounts.ErrNoReset
	}
	hash, err := utils.HashPassword(req.NewPassword)
	if err != nil {
		return err
	}
	return h.accounts.UseCode(ctx, user, code, hash, h.now())
}

// resetHash is what is stored of a code. It is keyed, so that a copied database is of no use to
// find one. It also holds the address and the password it was made for: when either changes,
// also by another way than this, the code is void.
func resetHash(u models.User, code string) string {
	return keyed("password reset", strconv.FormatInt(u.ID, 10), u.Email, u.Password, code)
}

// codeLetters leaves out I, L, O and U, which are misread. A code is ten of these 32: 50 bits.
const codeLetters = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

func newCode() string {
	b := make([]byte, 10)
	_, _ = rand.Read(b) // does not fail
	for i := range b {
		b[i] = codeLetters[b[i]%32]
	}
	return string(b)
}

// readCode is a code as a person may type it: in small letters, with or without the dash.
func readCode(typed string) string {
	return strings.NewReplacer(" ", "", "-", "", "O", "0", "I", "1", "L", "1").Replace(strings.ToUpper(typed))
}

// sendCode mails a code to the account with this address. known means that it has signed in from place, which is
// a part of network.
func (h *Handler) sendCode(ctx context.Context, email, place, network string, known bool) error {
	user, err := h.accounts.ByEmail(ctx, email)
	if errors.Is(err, accounts.ErrNone) || (err == nil && isDemoAccount(user.Email)) {
		return nil
	}
	if err != nil {
		return err
	}
	now := h.now()
	daily := accounts.Use{Limit: h.reset.daily}
	byPlace := []accounts.Use{use(mailByPlace, place)}
	if network != place {
		byPlace = append(byPlace, use(mailByNetwork, network))
	}
	var byUser []accounts.Use
	if !known {
		byUser = []accounts.Use{use(mailByUser, strconv.FormatInt(user.ID, 10))}
	}
	if wait, err := h.accounts.Take(ctx, now, slices.Concat(byPlace, byUser)...); err != nil {
		return err
	} else if wait > 0 {
		return fmt.Errorf("not sent to user %d: they, or the place that asked, had as many as one may", user.ID)
	}
	if wait, err := h.accounts.Take(ctx, now, daily); err != nil {
		return err
	} else if wait > 0 {
		h.giveBack(ctx, slices.Concat(byPlace, byUser)...)
		return fmt.Errorf("WARNING: MAIL_DAILY_LIMIT is reached, NOBODY gets a code for the next %s. Not sent to user %d", wait.Round(time.Minute), user.ID)
	}
	code := newCode()
	if err := h.accounts.KeepCode(ctx, user.ID, resetHash(user, code), now); err != nil {
		return err
	}
	body := "Your code is " + code[:5] + "-" + code[5:] + ". It works for " + strconv.Itoa(int(accounts.CodeLife.Minutes())) + ` minutes.

Enter it in the app together with a new password. Every device that is signed in will be signed out.

If you did not ask for this, do nothing: your password is unchanged. Never give the code to anybody.
`
	// To the address as stored, never as typed.
	err = h.reset.mailer.Send(user.Email, "Set a new Lyftr password", body)
	if err == nil {
		return nil
	}
	// A mail that surely did not go out does not count, or a mail server that was down for a while would
	// cost people their code for the rest of the day. After any other failure it may have. The place's
	// use stays spent, as its request does: that it was answered must not tell anything.
	var answer *textproto.Error
	var dial *net.OpError
	refused := errors.As(err, &answer)
	if refused || (errors.As(err, &dial) && dial.Op == "dial") {
		h.giveBack(ctx, append(byUser, daily)...)
	}
	if refused {
		// A mail server's sentence often repeats the address, which does not belong in the log.
		return fmt.Errorf("to user %d: the mail server answered %d", user.ID, answer.Code)
	}
	return fmt.Errorf("to user %d: %w", user.ID, err)
}
