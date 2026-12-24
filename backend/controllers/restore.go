package controllers

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// MaxRestoreBytes bounds a restore file; routes.go raises the body cap to it, and the proxies
// in front allow 21 MB.
const MaxRestoreBytes = 20 << 20

// restoreReadTimeout replaces the server's 30 s ReadTimeout: the time a whole file has to
// arrive in. A variable so a test need not wait it out.
var restoreReadTimeout = time.Minute

// RestoreAccount answers POST /restore: the body is a JSON export (GET /export), and what it
// holds that the caller's account does not is added to it (stores.RestoreStore).
// ?bring_back_deleted=true also adds what was deleted here.
func (h *Handler) RestoreAccount(c *gin.Context) {
	uid := middleware.UserID(c)
	user, err := h.s.User.GetByID(uid)
	if errors.Is(err, sql.ErrNoRows) {
		utils.Fail(c, utils.CodeAccountNotFound, nil)
		return
	}
	// The demo account is shared by strangers: nobody fills it for the next one.
	if utils.DBError(c, err) || refuseDemo(c, user) {
		return
	}
	select {
	case h.restoreSlot <- struct{}{}:
		defer func() { <-h.restoreSlot }()
	default:
		utils.Fail(c, utils.CodeRateLimited, nil)
		return
	}
	size := c.Request.ContentLength
	if size > MaxRestoreBytes {
		utils.Fail(c, utils.CodeRestoreTooLarge, nil)
		return
	}
	_ = http.NewResponseController(c.Writer).SetReadDeadline(time.Now().Add(restoreReadTimeout))
	// One buffer of the announced size: growing into it would copy the file several times over.
	body := bytes.NewBuffer(make([]byte, 0, max(size, 0)+bytes.MinRead))
	if _, err := body.ReadFrom(c.Request.Body); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			utils.Fail(c, utils.CodeRestoreTooLarge, nil)
			return
		}
		utils.BindError(c, err)
		return
	}
	res, err := h.s.Restore.Restore(uid, body.Bytes(), time.Now(),
		stores.RestoreOptions{BringBackDeleted: c.Query("bring_back_deleted") == "true"})
	var syntax *json.SyntaxError
	var wrongType *json.UnmarshalTypeError
	switch {
	case err == nil:
		utils.OK(c, res)
	case errors.Is(err, stores.ErrRestoreTooComplex):
		utils.Fail(c, utils.CodeRestoreTooLarge, nil)
	case errors.Is(err, stores.ErrRestoreNotExport):
		utils.Fail(c, utils.CodeRestoreNotExport, nil)
	case errors.Is(err, stores.ErrRestoreCatalogNotReady):
		utils.Fail(c, utils.CodeRestoreCatalogNotReady, nil)
	case errors.As(err, &syntax), errors.As(err, &wrongType), errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, io.EOF):
		utils.BindError(c, err)
	default:
		utils.DBError(c, err)
	}
}
