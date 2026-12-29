package controllers

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/phonesync"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
	"github.com/gin-gonic/gin/binding"
)

// SyncBodyLimit is one visit. With the few bytes squeezing can add, a parcel then stays under 1 MiB,
// the largest document some databases take. A phone with more to send visits again.
const SyncBodyLimit = 900 << 10

// A visit is decoded and answered in memory, many times its size: 20 at once took 312 MB. So only
// syncAtOnce of them are worked on, and another waits syncWait for a place before it is told to come again.
const (
	syncAtOnce = 4
	syncWait   = 3 * time.Second
)

// Sync answers POST /sync: what changed on this phone goes in, what is new for it comes out, in one
// request. 204 is "nothing new".
func (h *Handler) Sync(c *gin.Context) {
	uid := middleware.UserID(c)
	if ok, wait := h.syncByUser.Allow(middleware.UserKey(c)); !ok {
		middleware.Reject(c, wait)
		return
	}
	// Everybody shares the demo account, so what one visitor's phone sent would reach the next one's.
	if isDemoAccount(c.GetString(middleware.UserEmailKey)) {
		utils.Fail(c, utils.CodeDemoAccountProtected, nil)
		return
	}
	// Read before a place is taken: a phone that sends slowly holds none up.
	raw, err := io.ReadAll(c.Request.Body)
	if err != nil {
		utils.BindError(c, err)
		return
	}
	done, ok := h.visiting.begin(uid)
	if !ok { // one place for an account, or one could hold them all
		middleware.Reject(c, syncWait)
		return
	}
	done = sync.OnceFunc(done)
	defer done()
	select {
	case h.syncing <- struct{}{}:
	case <-time.After(syncWait):
		utils.Fail(c, utils.CodeDatabaseBusy, nil) // a 503 with Retry-After: the phone tries later
		return
	case <-c.Request.Context().Done():
		return
	}
	// Given back before the answer is written, so that nor does one that receives slowly.
	free := sync.OnceFunc(func() { <-h.syncing; done() })
	defer free()
	var req models.SyncRequest
	if err := binding.JSON.BindBody(raw, &req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}
	if len(req.Docs) > 0 && strings.TrimSpace(req.Push) == "" {
		utils.Fail(c, utils.CodeRequired, map[string]any{"field": "push"})
		return
	}

	news, err := h.sync.Visit(c.Request.Context(), uid, phonesync.Visit{Epoch: req.Epoch, After: req.After, Push: req.Push, Docs: req.Docs})
	free()
	var refused *phonesync.DocumentError
	var later *phonesync.LaterError
	switch {
	case errors.As(err, &later):
		middleware.Reject(c, later.Wait)
	case errors.As(err, &refused):
		code := utils.CodeSyncDocumentInvalid
		switch refused.Fault {
		case phonesync.TooLarge:
			code = utils.CodeSyncDocumentTooLarge
		case phonesync.ClockAhead:
			code = utils.CodeSyncClockAhead
		}
		utils.Fail(c, code, map[string]any{"uid": refused.UID})
	case errors.Is(err, phonesync.ErrNobody):
		utils.Fail(c, utils.CodeSessionInvalid, nil)
	case errors.Is(err, phonesync.ErrFull):
		utils.Fail(c, utils.CodeSyncAccountFull, nil)
	case errors.Is(err, phonesync.ErrReadOnly):
		utils.Fail(c, utils.CodeSubscriptionRequired, nil)
	case utils.DBError(c, err):
	case news == nil:
		c.Status(http.StatusNoContent)
		c.Writer.WriteHeaderNow()
	default:
		utils.OKRaw(c, news)
	}
}
