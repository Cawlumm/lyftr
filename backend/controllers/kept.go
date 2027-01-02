package controllers

import (
	"encoding/json"
	"errors"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// The most documents one request writes.
const maxKeptLot = 50

// GET kept?kind=goal
func (h *Handler) ListKept(c *gin.Context) {
	docs, err := h.s.Kept.List(middleware.UserID(c), c.Query("kind"))
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, docs)
}

// PUT kept
func (h *Handler) PutKept(c *gin.Context) {
	var req models.KeptRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	if len(req.Documents) > maxKeptLot {
		utils.Fail(c, utils.CodeValidationFailed, nil)
		return
	}
	docs := make([]stores.KeptDocument, len(req.Documents))
	for i, raw := range req.Documents {
		if json.Unmarshal(raw, &docs[i]) != nil {
			utils.Fail(c, utils.CodeValidationFailed, nil)
			return
		}
	}
	ignored, err := h.s.Kept.Put(middleware.UserID(c), docs, h.now())
	switch {
	case errors.Is(err, stores.ErrKeptInvalid), errors.Is(err, stores.ErrKeptFull):
		utils.Fail(c, utils.CodeValidationFailed, nil)
	default:
		if !utils.DBError(c, err) {
			utils.OK(c, gin.H{"ignored": ignored})
		}
	}
}
