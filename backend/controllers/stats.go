package controllers

import (
	"strconv"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// GetYearReview rolls up one calendar year of the caller's workouts. A missing or
// out-of-range year is not an error: it falls back to the current year in the user's zone.
func (h *Handler) GetYearReview(c *gin.Context) {
	uid := middleware.UserID(c)
	today, _ := h.resolveQueryDay(uid, "")
	current, _ := strconv.Atoi(today[:4])
	year := current
	if y, err := strconv.Atoi(c.Query("year")); err == nil && y >= 2000 && y <= current+1 {
		year = y
	}
	review, err := h.s.Workout.YearReview(uid, year, requestLocale(c))
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, review)
}

// GetTrainingProgress answers totals per week and the most-done lifts for the last year. `date` is
// the reader's today; without it the account's zone decides.
func (h *Handler) GetTrainingProgress(c *gin.Context) {
	uid := middleware.UserID(c)
	today, ok := h.resolveQueryDay(uid, c.Query("date"))
	if !ok {
		utils.Fail(c, utils.CodeInvalidDate, nil)
		return
	}
	progress, err := h.s.Workout.TrainingProgress(uid, today, requestLocale(c))
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, progress)
}
