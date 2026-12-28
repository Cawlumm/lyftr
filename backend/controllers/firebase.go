package controllers

// Passwords with ACCOUNT_LOGIN=firebase: Google keeps them, the account stays here. A user of Google's is
// the account's identity "password", whose subject is Google's id of the user, and the account's own hash
// is accounts.NoPassword. docs/guides/demo-and-registration.md has the rules.

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/firebaseauth"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/social"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// passwordIdentity is the name of the provider under which an account holds its user of Google's.
const passwordIdentity = "password"

const (
	// googleTime is how long one request waits for Google altogether.
	googleTime = 8 * time.Second
	// clockSlack is how far a time of Google's may be ahead of ours.
	clockSlack = 5 * time.Second
	// signInFloor is how long a refused address and password take to answer, so that the time does not tell
	// whether the address has an account. For one it asks Google twice, for none once, and the floor is
	// above what two calls take; cloudrun/check-firebase.sh measures them.
	signInFloor = 2 * time.Second
)

// claimed lets one request at a time, among all servers of one database, decide about a user of Google's:
// to store it for an account, or to remove or change it because no account holds it. It runs out long
// after any request has stopped working on Google, for a server that died in between.
var claimed = accounts.Limit{Name: "google", Burst: 1, Every: 30 * time.Second}

var errBusy = fmt.Errorf("%w: another request is at work on this user", firebaseauth.ErrUnreachable)

// claim is taken by the address for a password and by provider and subject for Apple and Google.
func (h *Handler) claim(ctx context.Context, by ...string) (release func(), err error) {
	u := use(claimed, by...)
	wait, err := h.accounts.Take(ctx, h.now(), u)
	if err == nil && wait > 0 {
		err = errBusy
	}
	if err != nil {
		return nil, err
	}
	return func() { h.giveBack(ctx, u) }, nil
}

func (h *Handler) claimAddress(ctx context.Context, email string) (release func(), err error) {
	return h.claim(ctx, "address", accounts.Key(email))
}

// forgetUser is accounts.Outside: it removes the user of Google's that an identity of a deleted or changed
// account stood for. One that an account holds again, after a new sign-in with the same Apple or Google, stays.
func (h *Handler) forgetUser(ctx context.Context, i accounts.Identity) error {
	ctx, cancel := context.WithTimeout(ctx, googleTime)
	defer cancel()
	u, there, err := h.google.User(ctx, i.Subject)
	if err != nil || !there {
		return err
	}
	by := []string{"address", accounts.Key(u.Email)}
	if !u.Password {
		by = []string{u.Provider, u.Subject}
	}
	release, err := h.claim(ctx, by...)
	if err != nil {
		return err
	}
	defer release()
	free, err := h.nobodys(ctx, i.Subject)
	if err != nil || !free {
		return err
	}
	return h.google.Delete(ctx, i.Subject)
}

// forgetDropped removes the users of Apple's and Google's identities that an account had and has no more:
// a new password takes away those with another address. The password's user is not one of them: it is the
// one the new password was set for.
func (h *Handler) forgetDropped(c *gin.Context, before []accounts.Identity) {
	if h.google == nil {
		return
	}
	ctx, cancel := googleContext(c)
	defer cancel()
	for _, i := range before {
		if i.Provider == passwordIdentity {
			continue
		}
		if err := h.forgetUser(ctx, i); err != nil {
			log.Printf("firebase: a user without an account is left: %v", err)
		}
	}
}

func newGoogle(c *config.Config) *firebaseauth.Client {
	if c == nil || !c.UsesFirebase() {
		return nil
	}
	return firebaseauth.New(c.Firebase, nil)
}

// googleContext goes on when the caller hangs up: what was begun on both sides is finished.
func googleContext(c *gin.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(c.Request.Context()), googleTime)
}

// unavailable answers for a request that Google did not serve. The error holds nothing secret.
func unavailable(c *gin.Context, err error) {
	if errors.Is(err, firebaseauth.ErrBlocked) {
		log.Printf("WARNING: Google takes no more tries for now: %v", err)
	} else {
		log.Printf("firebase: %v", err)
	}
	utils.Fail(c, utils.CodeSignInUnavailable, nil)
}

// invalidAddress answers as for an address that is none, which is what the app knows to show.
func invalidAddress(c *gin.Context) {
	utils.ValidationError(c, validate.Struct(struct {
		Email string `json:"email" validate:"email"`
	}{}))
}

// failed answers for an error that is Google's or the database's.
func failed(c *gin.Context, err error) {
	if errors.Is(err, firebaseauth.ErrEmail) {
		invalidAddress(c)
	} else if errors.Is(err, firebaseauth.ErrUnreachable) || errors.Is(err, firebaseauth.ErrBlocked) {
		unavailable(c, err)
	} else if !utils.DBError(c, err) {
		utils.InternalError(c)
	}
}

// waitFloor waits until d has passed since start.
func waitFloor(c *gin.Context, start time.Time, d time.Duration) {
	select {
	case <-time.After(d - time.Since(start)):
	case <-c.Request.Context().Done():
	}
}

// passwordUser is Google's id of the account's password, "" if it has none.
func (h *Handler) passwordUser(ctx context.Context, account int64) (string, error) {
	all, err := h.accounts.Identities(ctx, account)
	for _, i := range all {
		if i.Provider == passwordIdentity {
			return i.Subject, nil
		}
	}
	return "", err
}

func (h *Handler) passwordWith(id, email string) accounts.Identity {
	return accounts.Identity{Provider: passwordIdentity, Subject: id, Email: email, Added: h.now().UTC()}
}

// nobodys tells whether no account holds the user of Google's, under any name: only such a one may be
// removed.
func (h *Handler) nobodys(ctx context.Context, id string) (bool, error) {
	for _, provider := range []string{passwordIdentity, social.Apple, social.Google} {
		if _, err := h.accounts.ByIdentity(ctx, provider, id); !errors.Is(err, accounts.ErrNone) {
			return false, err
		}
	}
	return true, nil
}

// freeAddress removes users of Google's that have the address and no account: what a failure or a database
// put back from a copy left behind. accounts.ErrEmailTaken if one belongs to an account. The caller holds
// the claim on the address.
func (h *Handler) freeAddress(ctx context.Context, email string) error {
	ids, err := h.google.PasswordUsers(ctx, email)
	if err != nil {
		return err
	}
	for _, id := range ids {
		free, err := h.nobodys(ctx, id)
		if err != nil {
			return err
		}
		if !free {
			return accounts.ErrEmailTaken
		}
		if err := h.google.Delete(ctx, id); err != nil {
			return err
		}
	}
	return nil
}

// createAnew makes the user of a new sign-up where Google already has one for the address: what a lost
// answer or a failure left behind stands in nobody's way. One that no account holds is removed and never
// taken over, since whoever made it may still be signed in to it. The caller holds the claim on the address.
func (h *Handler) createAnew(ctx context.Context, email, password string) (string, error) {
	if err := h.freeAddress(ctx, email); err != nil {
		return "", err
	}
	id, err := h.google.Create(ctx, email, password)
	if errors.Is(err, firebaseauth.ErrEmailExists) {
		err = fmt.Errorf("%w: the address is taken and has no user", firebaseauth.ErrUnreachable)
	}
	return id, err
}

// restoreAddress moves the user of an account's password back to the account's address, and tells whether it
// did. The two differ where a change of address got no answer from Google and none could be had after it.
func (h *Handler) restoreAddress(ctx context.Context, user models.User) bool {
	id, err := h.passwordUser(ctx, user.ID)
	if err != nil || id == "" {
		return false
	}
	u, there, err := h.google.User(ctx, id)
	if err != nil || !there || accounts.Key(u.Email) == accounts.Key(user.Email) {
		return false
	}
	release, err := h.claimAddress(ctx, user.Email)
	if err != nil {
		return false
	}
	defer release()
	// Read again under the claim: a change of address may just have been stored.
	now, err := h.accounts.ByID(ctx, user.ID)
	if err != nil || accounts.Key(now.Email) != accounts.Key(user.Email) {
		return false
	}
	if err = h.freeAddress(ctx, user.Email); err == nil {
		err = h.google.SetEmail(ctx, id, user.Email)
	}
	if err != nil {
		log.Printf("firebase: account %d keeps another address at Google: %v", user.ID, err)
	}
	return err == nil
}

// readyForMail makes sure that Google can mail the account's address: it gives the account a user again
// where the one it had for its password is gone, with a password that nobody knows.
func (h *Handler) readyForMail(ctx context.Context, user models.User) error {
	all, err := h.accounts.Identities(ctx, user.ID)
	if err != nil {
		return err
	}
	id, err := h.passwordUser(ctx, user.ID)
	if err != nil || (id == "" && len(all) > 0) { // signs in with Apple or Google only
		return err
	}
	if id != "" {
		u, there, err := h.google.User(ctx, id)
		if err != nil {
			return err
		}
		if there {
			// The mail goes to the account's address, so the user must have it.
			if accounts.Key(u.Email) != accounts.Key(user.Email) {
				h.restoreAddress(ctx, user)
			}
			return nil
		}
	}
	release, err := h.claimAddress(ctx, user.Email)
	if err != nil {
		return err
	}
	defer release()
	if err := h.freeAddress(ctx, user.Email); err != nil {
		return err
	}
	if id, err = h.google.Create(ctx, user.Email, rand.Text()); err != nil {
		return err
	}
	if err := h.accounts.Join(ctx, user.ID, user.Password, h.passwordWith(id, user.Email)); err != nil {
		h.dropUser(ctx, id)
		return err
	}
	return nil
}

// setElsewhere tells when the password at Google was set, if that was after this server last stored the
// account's user: past this server, then, which whoever has a key of the project could do. What the server
// sets itself it stores afterwards, also the user it makes again for a mail. No answer says nothing.
func (h *Handler) setElsewhere(ctx context.Context, account int64) (accounts.Identity, time.Time, bool) {
	ctx, cancel := context.WithTimeout(ctx, answerWithin)
	defer cancel()
	all, err := h.accounts.Identities(ctx, account)
	if err != nil {
		return accounts.Identity{}, time.Time{}, false
	}
	for _, i := range all {
		if i.Provider != passwordIdentity {
			continue
		}
		u, there, err := h.google.User(ctx, i.Subject)
		if err != nil {
			log.Printf("firebase: %v", err)
		}
		return i, u.PasswordChanged, err == nil && there && u.PasswordChanged.After(i.Added.Add(clockSlack))
	}
	return accounts.Identity{}, time.Time{}, false
}

// endElsewhere ends every session for a password set past this server, and stores the user anew, so that
// the same change does not end the sessions that come after.
func (h *Handler) endElsewhere(ctx context.Context, user models.User, i accounts.Identity) error {
	log.Printf("firebase: the password of account %d was set elsewhere; sessions ended", user.ID)
	if err := h.accounts.EndSessions(ctx, user.ID); err != nil {
		return err
	}
	i.Added = h.now().UTC()
	return h.accounts.Join(ctx, user.ID, user.Password, i)
}

// changedAtGoogle tells whether the password was set at Google, past this server, after a session began,
// and then ends the sessions.
func (h *Handler) changedAtGoogle(c *gin.Context, claims *utils.Claims) bool {
	ctx := c.Request.Context()
	i, at, changed := h.setElsewhere(ctx, claims.UserID)
	if !changed || claims.IssuedAt == nil || !at.After(claims.IssuedAt.Add(clockSlack)) {
		return false
	}
	user, err := h.accounts.ByID(ctx, claims.UserID)
	if err == nil {
		err = h.endElsewhere(ctx, user, i)
	}
	if err != nil {
		log.Printf("firebase: %v", err)
	}
	return true
}

// registerAtGoogle is Register after every rule of this server has been held: only now is Google asked.
// It tells whether an account was made.
func (h *Handler) registerAtGoogle(c *gin.Context, req models.RegisterRequest, consentAt *time.Time) (made bool) {
	ctx, cancel := googleContext(c)
	defer cancel()
	release, err := h.claimAddress(ctx, req.Email)
	if err != nil {
		failed(c, err)
		return false
	}
	defer release()
	if _, err := h.accounts.ByEmail(ctx, req.Email); err == nil {
		utils.Fail(c, utils.CodeEmailTaken, nil)
		return false
	} else if !errors.Is(err, accounts.ErrNone) {
		utils.DBError(c, err)
		return false
	}

	id, err := h.google.Create(ctx, req.Email, req.Password)
	if errors.Is(err, firebaseauth.ErrEmailExists) {
		id, err = h.createAnew(ctx, req.Email, req.Password)
	}
	if errors.Is(err, firebaseauth.ErrWeak) {
		utils.Fail(c, utils.CodeValidationFailed, nil)
		return false
	}
	if errors.Is(err, accounts.ErrEmailTaken) {
		utils.Fail(c, utils.CodeEmailTaken, nil)
		return false
	}
	if err != nil {
		failed(c, err)
		return false
	}

	user, err := h.accounts.Create(ctx, req.Email, accounts.NoPassword(), consentAt, h.passwordWith(id, req.Email))
	if err != nil {
		h.dropUser(ctx, id)
		if errors.Is(err, accounts.ErrEmailTaken) || errors.Is(err, accounts.ErrIdentityTaken) {
			utils.Fail(c, utils.CodeEmailTaken, nil)
		} else {
			utils.DBError(c, err)
		}
		return false
	}
	h.registered(c, user)
	return true
}

// dropUser removes a user of Google's that was made for an account that then was not. It stays where the
// account is there after all, or may be: a later sign-up removes it. The caller holds the claim.
func (h *Handler) dropUser(ctx context.Context, id string) {
	// Its own time: the request's may be what ran out.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), googleTime)
	defer cancel()
	free, err := h.nobodys(ctx, id)
	if err == nil && free {
		err = h.google.Delete(ctx, id)
	}
	if err != nil {
		log.Printf("firebase: a user without an account is left: %v", err)
	}
}

// loginAtGoogle is checkLogin: uses are the tries it has spent.
func (h *Handler) loginAtGoogle(c *gin.Context, email, password string, uses []accounts.Use) (models.User, bool) {
	start := time.Now()
	ctx, cancel := googleContext(c)
	defer cancel()
	// The account as it is before Google is asked. A session made for it has the version of that moment, so
	// that one of an old password is born ended when the password changes meanwhile.
	user, err := h.accounts.ByEmail(ctx, email)
	known := err == nil
	if err != nil && !errors.Is(err, accounts.ErrNone) {
		h.giveBack(ctx, uses...)
		utils.DBError(c, err)
		return models.User{}, false
	}
	id, err := h.google.SignIn(ctx, email, password)
	if errors.Is(err, firebaseauth.ErrCredentials) && known && h.restoreAddress(ctx, user) {
		id, err = h.google.SignIn(ctx, email, password)
	}
	if err == nil {
		var holds models.User
		holds, err = h.accounts.ByIdentity(ctx, passwordIdentity, id)
		if err == nil && (!known || holds.ID != user.ID) {
			err = accounts.ErrNone
		}
	}
	// Google locks an address for a while after many wrong passwords, also one that Google was asked about
	// past us. Saying so would tell that the address has an account.
	locked := errors.Is(err, firebaseauth.ErrTooMany)
	if locked {
		log.Printf("WARNING: Google takes no more sign-ins for an address for now, answered as a wrong password: %v", err)
	}
	if locked || errors.Is(err, firebaseauth.ErrCredentials) || errors.Is(err, accounts.ErrNone) {
		waitFloor(c, start, signInFloor)
		utils.Fail(c, utils.CodeInvalidCredentials, nil)
		return models.User{}, false
	}
	if err != nil {
		// Nothing was learnt about the password, so it was no try.
		if errors.Is(err, firebaseauth.ErrUnreachable) {
			h.giveBack(ctx, uses...)
		}
		failed(c, err)
		return models.User{}, false
	}
	h.giveBack(ctx, uses...)
	// Signed in with a password that was set past this server: what was signed in before ends now, so
	// that it does not end this session with it later.
	if i, _, changed := h.setElsewhere(ctx, user.ID); changed {
		was := user.TokenVersion
		if err := h.endElsewhere(ctx, user, i); err != nil {
			log.Printf("firebase: %v", err)
		} else if now, err := h.accounts.Version(ctx, user.ID); err == nil && now == was+1 {
			user.TokenVersion = now // more than one step: something else changed meanwhile, born ended
		}
	}
	return user, true
}

// passwordAtGoogle is currentPassword.
func (h *Handler) passwordAtGoogle(c *gin.Context, user models.User, password string) bool {
	ctx, cancel := googleContext(c)
	defer cancel()
	id, err := h.passwordUser(ctx, user.ID)
	got := ""
	if err == nil && id != "" {
		got, err = h.google.SignIn(ctx, user.Email, password)
		if errors.Is(err, firebaseauth.ErrCredentials) && h.restoreAddress(ctx, user) {
			got, err = h.google.SignIn(ctx, user.Email, password)
		}
	}
	switch {
	case errors.Is(err, firebaseauth.ErrCredentials) || (err == nil && (id == "" || got != id)):
		utils.Fail(c, utils.CodeWrongCurrentPassword, nil)
	case err != nil:
		failed(c, err)
	default:
		return true
	}
	return false
}

// setAtGoogle gives the account a new password, or a first one. hash is what the account now holds, id the
// user of Google's it had, "" for none. An error is firebaseauth.ErrNotDone when the password surely did
// not change. The caller holds the claim on the address.
func (h *Handler) setAtGoogle(ctx context.Context, user models.User, hash, id, password string) error {
	err := firebaseauth.ErrNoUser
	if id != "" {
		err = h.google.SetPassword(ctx, id, password)
	}
	made := errors.Is(err, firebaseauth.ErrNoUser)
	if made {
		if id, err = h.google.Create(ctx, user.Email, password); errors.Is(err, firebaseauth.ErrEmailExists) {
			if err = h.freeAddress(ctx, user.Email); err == nil {
				id, err = h.google.Create(ctx, user.Email, password)
			}
		}
	}
	// Also after only a new password: SetPassword takes away an identity with an older address.
	if err == nil {
		err = h.accounts.Join(ctx, user.ID, hash, h.passwordWith(id, user.Email))
	}
	// A user that was made and is not joined signs in nowhere, so nothing changed.
	if err != nil && made {
		err = errors.Join(firebaseauth.ErrNotDone, err)
	}
	return err
}

// changePasswordAtGoogle is the rest of ChangePassword: here every session has ended and hash is stored,
// and Google has the password still to hear. It answers for the request when it does not go as asked, and
// then the device that asked keeps a session. before are the identities the account had.
func (h *Handler) changePasswordAtGoogle(c *gin.Context, user *models.User, hash, id, password string, before []accounts.Identity) bool {
	ctx, cancel := googleContext(c)
	defer cancel()
	err := h.setAtGoogle(ctx, *user, hash, id, password)
	sure := errors.Is(err, firebaseauth.ErrNotDone) || errors.Is(err, accounts.ErrEmailTaken)
	// Its own time: the request's may be what ran out.
	after, stop := context.WithTimeout(context.WithoutCancel(c.Request.Context()), googleTime)
	defer stop()
	var ended error
	// Ended again, also after no answer: whoever signed in with the old password while Google was asked has
	// a session of the version above. After a sure no the old password is still the password.
	if err == nil || !sure {
		ended = h.accounts.EndSessions(after, user.ID)
	}
	if err == nil {
		h.forgetDropped(c, before)
		if ended == nil {
			user.TokenVersion, ended = h.accounts.Version(after, user.ID)
		}
		if ended != nil {
			utils.Fail(c, utils.CodePasswordChangedSignIn, nil)
			return false
		}
		return true
	}
	if ended != nil {
		log.Printf("password of account %d: sessions of the moment before stay: %v", user.ID, ended)
	}
	if !sure && id != "" {
		// Google may have it. Stored anew, so that it does not count as set past this server, which would
		// end this device's session too.
		if joined := h.accounts.Join(after, user.ID, hash, h.passwordWith(id, user.Email)); joined != nil {
			log.Printf("password of account %d: the identity was not stored: %v", user.ID, joined)
		}
	}
	h.keepDevice(c, after, user.ID)
	switch {
	case errors.Is(err, firebaseauth.ErrWeak):
		utils.Fail(c, utils.CodeValidationFailed, nil)
	case errors.Is(err, accounts.ErrEmailTaken):
		utils.Fail(c, utils.CodeEmailTaken, nil)
	case errors.Is(err, firebaseauth.ErrEmail):
		invalidAddress(c)
	default:
		log.Printf("password of account %d: %v", user.ID, err)
		if sure {
			utils.Fail(c, utils.CodePasswordNotChanged, nil)
		} else {
			utils.Fail(c, utils.CodePasswordChangeUnsure, nil)
		}
	}
	return false
}

// keepDevice lets the device of this request renew its session, although every session has ended: its old
// refresh token, which was made with the access token of the request, is taken once more. The next end of
// every session ends this too.
func (h *Handler) keepDevice(c *gin.Context, ctx context.Context, account int64) {
	claims, err := utils.ValidateToken(strings.TrimPrefix(c.GetHeader("Authorization"), "Bearer "))
	if err != nil || claims.ID == "" {
		return
	}
	version, err := h.accounts.Version(ctx, account)
	if err == nil {
		_, err = h.accounts.Take(ctx, h.now(), spare(claims, version))
	}
	if err != nil {
		log.Printf("limits: %v", err)
	}
}

// spare is the mark that the refresh token of claims' pair may be renewed while the account is at version.
func spare(claims *utils.Claims, version int) accounts.Use {
	return use(spared, strconv.FormatInt(claims.UserID, 10), strconv.Itoa(utils.NormalizeTokenVersion(claims.TokenVersion)),
		claims.ID, strconv.Itoa(version))
}

// kept tells whether keepDevice left a mark for a refresh token.
func (h *Handler) kept(ctx context.Context, claims *utils.Claims, version int) bool {
	if h.google == nil || claims.ID == "" {
		return false
	}
	yes, err := h.accounts.Spent(ctx, h.now(), spare(claims, version))
	if err != nil {
		log.Printf("limits: %v", err)
	}
	return yes
}

// moveAtGoogle is SetEmail where Google signs the person in by address: there first, so that a failure
// leaves both as they were. answered says that it has answered for the request; err is SetEmail's.
func (h *Handler) moveAtGoogle(c *gin.Context, user models.User, email string) (updated models.User, answered bool, err error) {
	ctx, cancel := googleContext(c)
	defer cancel()
	id, err := h.passwordUser(ctx, user.ID)
	if err != nil {
		return updated, false, err
	}
	moved := false
	if id != "" && accounts.Key(email) != accounts.Key(user.Email) {
		// Both addresses: the old one, or restoreAddress could move the user back in the middle.
		for _, address := range []string{user.Email, email} {
			release, err := h.claimAddress(ctx, address)
			if err != nil {
				failed(c, err)
				return updated, true, nil
			}
			defer release()
		}
		if _, err := h.accounts.ByEmail(ctx, email); err == nil {
			return updated, false, accounts.ErrEmailTaken
		} else if !errors.Is(err, accounts.ErrNone) {
			return updated, false, err
		}
		if err = h.freeAddress(ctx, email); err == nil {
			err = h.google.SetEmail(ctx, id, email)
		}
		switch {
		case err == nil:
			moved = true
		case errors.Is(err, firebaseauth.ErrEmail):
			failed(c, err)
			return updated, true, nil
		case errors.Is(err, firebaseauth.ErrEmailExists):
			return updated, false, accounts.ErrEmailTaken
		case errors.Is(err, accounts.ErrEmailTaken):
			return updated, false, err
		case !errors.Is(err, firebaseauth.ErrNoUser):
			// Google may have moved all the same. Where this fails too, restoreAddress does it later.
			h.moveBack(ctx, user, id)
			failed(c, err)
			return updated, true, nil
		}
	}
	updated, err = h.accounts.SetEmail(ctx, user.ID, user.Password, email)
	if err != nil {
		if moved {
			h.moveBack(ctx, user, id)
		}
		return updated, false, err
	}
	if id != "" {
		if err := h.accounts.Join(ctx, user.ID, user.Password, h.passwordWith(id, updated.Email)); err != nil {
			log.Printf("firebase: the identity of account %d keeps the old address: %v", user.ID, err)
		}
	}
	return updated, false, nil
}

// moveBack puts the address at Google back to the account's, in a time of its own.
func (h *Handler) moveBack(ctx context.Context, user models.User, id string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), googleTime)
	defer cancel()
	if err := h.google.SetEmail(ctx, id, user.Email); err != nil {
		log.Printf("firebase: account %d may keep another address at Google: %v", user.ID, err)
	}
}

// socialAtGoogle is checkSocial: Google checks what Apple or Google signed and says which user it is, and
// makes one the first time. The caller ends with dropUnused.
func (h *Handler) socialAtGoogle(c *gin.Context, p models.SocialProof) (who social.Person, ok bool) {
	if !slices.Contains(config.C.FirebaseProviders, p.Provider) {
		utils.Fail(c, utils.CodeSocialNotOffered, nil)
		return who, false
	}
	var clients []string
	if p.Provider == social.Apple {
		// Deleting tells Apple in the name of the app the person signed in to.
		clients = config.C.Social.AppleClients
	}
	who, err := social.Claimed(p.Provider, p.IDToken, p.Nonce, clients, h.now())
	if err != nil {
		utils.Fail(c, utils.CodeSocialInvalid, nil)
		return who, false
	}
	ctx, cancel := googleContext(c)
	defer cancel()
	// Held until dropUnused, so that a request that is refused cannot remove what another one stores.
	release, err := h.claim(ctx, p.Provider+".com", who.Subject)
	if err != nil {
		failed(c, err)
		return who, false
	}
	defer func() {
		if !ok {
			release()
		}
	}()
	id, _, err := h.google.SignInIDP(ctx, p.Provider, p.IDToken, p.Nonce)
	switch {
	case errors.Is(err, firebaseauth.ErrToken) || errors.Is(err, firebaseauth.ErrCredentials):
		utils.Fail(c, utils.CodeSocialInvalid, nil)
	case err != nil:
		unavailable(c, err)
	default:
		who.AtProvider, who.Subject = who.Subject, id
		return who, true
	}
	return who, false
}

// dropUnused removes the user that a sign-in with Apple or Google stands for when no account holds it at the
// end of the request: whoever was refused leaves nothing at Google. The next try makes it anew. It ends the
// claim that socialAtGoogle took.
func (h *Handler) dropUnused(c *gin.Context, who social.Person) {
	if h.google == nil {
		return
	}
	ctx, cancel := googleContext(c)
	defer cancel()
	defer h.giveBack(ctx, use(claimed, who.Provider+".com", who.AtProvider))
	free, err := h.nobodys(ctx, who.Subject)
	if err == nil && free {
		err = h.google.Delete(ctx, who.Subject)
	}
	if err != nil {
		log.Printf("firebase: a user without an account may be left: %v", err)
	}
}
