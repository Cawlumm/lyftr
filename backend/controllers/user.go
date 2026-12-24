package controllers

import (
	"database/sql"
	"errors"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

func (h *Handler) GetMe(c *gin.Context) {
	uid := middleware.UserID(c)
	u, err := h.s.User.GetMe(uid)
	if err == sql.ErrNoRows {
		utils.Fail(c, utils.CodeAccountNotFound, nil)
		return
	}
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, u)
}

func (h *Handler) GetSettings(c *gin.Context) {
	uid := middleware.UserID(c)
	s, err := h.s.User.GetSettings(uid)
	if err == sql.ErrNoRows {
		// No row yet — return the defaults.
		utils.OK(c, models.DefaultUserSettings(uid))
		return
	}
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, s)
}

func (h *Handler) UpdateSettings(c *gin.Context) {
	uid := middleware.UserID(c)
	var req models.UpdateSettingsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	var refused *stores.SettingsError
	if err := stores.CheckSettings(&req); errors.As(err, &refused) {
		utils.Fail(c, refused.Code, refused.Params)
		return
	} else if err != nil {
		utils.BindError(c, err)
		return
	}

	s, err := h.s.User.UpsertSettings(uid, req)
	if utils.DBError(c, err) {
		return
	}

	utils.OK(c, s)
}

// DeleteAccount removes the caller and everything they own, after checking their current
// password. reauthenticate also refuses the demo account, before the password is looked at.
func (h *Handler) DeleteAccount(c *gin.Context) {
	var req models.DeleteAccountRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		utils.BindError(c, err)
		return
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return
	}

	user, ok := h.reauthenticate(c, req.CurrentPassword)
	if !ok {
		return
	}
	if utils.DBError(c, h.s.User.Delete(user.ID)) {
		return
	}
	utils.OK(c, gin.H{"deleted": true})
}
