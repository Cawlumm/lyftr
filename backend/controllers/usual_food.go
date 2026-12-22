package controllers

import (
	"strconv"
	"time"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// GetUsualFood answers what is usually eaten at this hour, yesterday's entries and the foods
// written by hand. `date` and `hour` are the reader's; without them the account's zone decides.
func (h *Handler) GetUsualFood(c *gin.Context) {
	uid := middleware.UserID(c)
	date, ok := h.resolveQueryDay(uid, c.Query("date"))
	if !ok {
		utils.Fail(c, utils.CodeInvalidDate, nil)
		return
	}
	hour, err := strconv.Atoi(c.Query("hour"))
	if err != nil || hour < 0 || hour > 23 {
		hour = time.Now().In(h.userLocation(uid)).Hour()
	}
	usual, err := h.s.Food.Usual(uid, date, hour)
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, usual)
}

func (h *Handler) DeleteOwnFood(c *gin.Context) {
	id, ok := pathID(c, "id", utils.CodeInvalidID)
	if !ok {
		return
	}
	n, err := h.s.Food.DeleteOwn(middleware.UserID(c), id)
	if utils.DBError(c, err) {
		return
	}
	if n == 0 {
		utils.Fail(c, utils.CodeSavedFoodNotFound, nil)
		return
	}
	utils.OK(c, gin.H{"deleted": true})
}
