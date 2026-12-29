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

// Mailer sends one message. Sending is slow and may fail; only deliver calls it.
type Mailer interface {
	Send(ctx context.Context, to, subject, body string) error
}

// resetFloor is how long a refused code takes to answer, more than the work behind any refusal, so
// that the time does not tell whether the address has an account.
const resetFloor = 300 * time.Millisecond

// forgotTime is how long every request for a code takes to answer, whatever happened meanwhile. A mail
// server is done well within it. The mail is sent while the person waits because some hosts stop a
// server's processor as soon as it has answered.
const forgotTime = 3 * time.Second

// With ACCOUNT_LOGIN=firebase Google is asked before the mail goes, so a request takes linkTime, and both
// together have linkWithin: the mail is out, or given up, before the answer.
const (
	linkTime   = 4 * time.Second
	linkWithin = linkTime - 500*time.Millisecond
)

// passwordReset is what resetting by mail needs. No answer of it may tell whether an address has an
// account, so the lookup, the code and the mail happen beside the answer and never change it.
type passwordReset struct {
	mailer Mailer
	// page is the address of our page for a new password, "" where Google mails a link of its own.
	page  string
	daily accounts.Limit
	// shared is what of the day's mail goes to places that the account is not known at, with
	// ACCOUNT_LOGIN=firebase. The rest is kept for those it is known at.
	shared accounts.Limit
	// within is how long the whole of one mail may take, 0 for as long as each part allows.
	within  time.Duration
	wait    time.Duration
	sending sync.WaitGroup
}

func newPasswordReset(c *config.Config) *passwordReset {
	// With Firebase the mail is Google's (firebase_reset.go) and everything around it is the same.
	if c == nil || (!c.Mail.Enabled() && !c.UsesFirebase()) {
		return nil
	}
	wait, within := forgotTime, time.Duration(0)
	if c.UsesFirebase() {
		wait, within = linkTime, linkWithin
	}
	page := ""
	if c.UsesFirebase() {
		if c.Mail.Enabled() {
			page = c.PublicURL + AccountActionPath
			log.Print("password mail: this server mails the link, through SMTP_HOST")
		} else {
			log.Print("password mail: Google mails the link, to the action URL of the template in Firebase (no SMTP_HOST)")
		}
	}
	return &passwordReset{
		page:   page,
		mailer: mail.NewSender(c.Mail),
		daily:  dayLimit("mail-day", c.MailDailyLimit),
		shared: dayLimit("mail-shared", max(1, c.MailDailyLimit-c.MailDailyLimit/4)),
		within: within,
		wait:   wait,
	}
}

// dayLimit is n uses a day. A limit gives its burst and then what flows in, so each gets a half.
func dayLimit(name string, n int) accounts.Limit {
	later := max(1, n/2)
	return accounts.Limit{Name: name, Burst: max(1, n-later), Every: 24 * time.Hour / time.Duration(later)}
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
	from := c.ClientIP()
	h.reset.sending.Go(func() {
		if h.reset.within > 0 {
			var cancel context.CancelFunc
			ctx, cancel = context.WithTimeout(ctx, h.reset.within)
			defer cancel()
		}
		send := h.sendCode
		if h.google != nil {
			send = func(ctx context.Context, email, place, network string, known bool) error {
				return h.sendLink(ctx, email, req.Lang, from, place, network, known)
			}
		}
		if err := send(ctx, req.Email, place, network, known); err != nil {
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

// mayMail spends what one mail to the account costs, or says why it is not sent. It gives what was spent,
// to be given back if the mail surely did not go out: of the account and of the day. The place's stays spent.
//
// With ACCOUNT_LOGIN=firebase the limits are tighter, for a server that anybody may sign up to: a part of
// the day's mail is only for a place the account is known at, an account made in the last newAccount is
// not known anywhere yet and gets fewer, and all of an IPv6 /48 counts as one IPv4 address.
func (h *Handler) mayMail(ctx context.Context, now time.Time, user models.User, place, network string, known bool) ([]accounts.Use, error) {
	hosted := h.google != nil
	account := strconv.FormatInt(user.ID, 10)
	var byPlace, byUser []accounts.Use
	if hosted {
		fresh := now.Sub(user.CreatedAt) < newAccount
		known = known && !fresh
		byPlace = []accounts.Use{use(mailFromNetwork, network)}
		if known {
			byUser = []accounts.Use{use(mailByOwner, account)}
		} else {
			byUser = []accounts.Use{use(mailByUser, account)}
		}
		if fresh {
			byUser = append(byUser, use(mailByNew, account))
		}
	} else {
		byPlace = []accounts.Use{use(mailByPlace, place)}
		if network != place {
			byPlace = append(byPlace, use(mailByNetwork, network))
		}
		if !known {
			byUser = []accounts.Use{use(mailByUser, account)}
		}
	}
	if wait, err := h.accounts.Take(ctx, now, slices.Concat(byPlace, byUser)...); err != nil {
		return nil, err
	} else if wait > 0 {
		return nil, fmt.Errorf("not sent to user %d: they, or the place that asked, had as many as one may", user.ID)
	}
	spent := byUser
	if hosted && !known {
		shared := accounts.Use{Limit: h.reset.shared}
		wait, err := h.accounts.Take(ctx, now, shared)
		if err != nil {
			return nil, err
		}
		h.warnShared(ctx, now)
		if wait > 0 {
			h.giveBack(ctx, slices.Concat(byPlace, byUser)...)
			return nil, fmt.Errorf("the shared part of MAIL_DAILY_LIMIT is used up. Not sent to user %d", user.ID)
		}
		spent = append(spent, shared)
	}
	daily := accounts.Use{Limit: h.reset.daily}
	if wait, err := h.accounts.Take(ctx, now, daily); err != nil {
		return nil, err
	} else if wait > 0 {
		h.giveBack(ctx, slices.Concat(byPlace, spent)...)
		return nil, fmt.Errorf("WARNING: MAIL_DAILY_LIMIT is reached, NOBODY gets a code for the next %s. Not sent to user %d", wait.Round(time.Minute), user.ID)
	}
	return append(spent, daily), nil
}

// warnShared says once a day, among all servers, that a fifth or less of the shared part is left.
func (h *Handler) warnShared(ctx context.Context, now time.Time) {
	nearly := h.reset.shared
	nearly.Burst -= max(1, nearly.Burst/5)
	if used, err := h.accounts.Spent(ctx, now, accounts.Use{Limit: nearly}); err != nil || !used {
		return
	}
	if wait, err := h.accounts.Take(ctx, now, accounts.Use{Limit: mailWarned}); err == nil && wait == 0 {
		log.Print("WARNING: the shared part of MAIL_DAILY_LIMIT is nearly used; then only a place an account has signed in from gets a code")
	}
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
	spent, err := h.mayMail(ctx, now, user, place, network, known)
	if err != nil {
		return err
	}
	code := newCode()
	if err := h.accounts.KeepCode(ctx, user.ID, resetHash(user, code), now); err != nil {
		return err
	}
	body := "Your code is " + code[:5] + "-" + code[5:] + ". It works for " + strconv.Itoa(int(accounts.CodeLife.Minutes())) + ` minutes.

Enter it in the app together with a new password. Every device that is signed in will be signed out.

If you did not ask for this, do nothing: your password is unchanged. Never give the code to anybody.
`
	return h.deliver(ctx, user, "Set a new Lyftr password", body, spent)
}

// deliver mails one message to the account. uses is what was spent on it.
func (h *Handler) deliver(ctx context.Context, user models.User, subject, body string, uses []accounts.Use) error {
	// To the address as stored, never as typed.
	err := h.reset.mailer.Send(ctx, user.Email, subject, body)
	if err == nil {
		return nil
	}
	// A mail that surely did not go out does not count, or a mail server that was down for a while would
	// cost people their code for the rest of the day. After any other failure it may have. The place's
	// use stays spent, as its request does: that it was answered must not tell anything.
	var answer *textproto.Error
	var dial *net.OpError
	refused := errors.As(err, &answer)
	// With linkWithin a slow mail server is cut off, so there every failure before it had the whole mail
	// counts as not sent.
	if refused || (errors.As(err, &dial) && dial.Op == "dial") || (h.google != nil && errors.Is(err, mail.ErrNotSent)) {
		h.giveBack(ctx, uses...)
	}
	if refused {
		// A mail server's sentence often repeats the address, which does not belong in the log.
		return fmt.Errorf("to user %d: the mail server answered %d", user.ID, answer.Code)
	}
	return fmt.Errorf("to user %d: %w", user.ID, err)
}
