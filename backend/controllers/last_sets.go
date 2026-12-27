package controllers

import (
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// GetLastSets is "last time" for every exercise the caller has logged, in one answer. It reads
// only the caller's workouts, and says whose they are: browser tabs share tokens, so the reader
// cannot take that for granted. Archived exercises keep their history.
func (h *Handler) GetLastSets(c *gin.Context) {
	uid := middleware.UserID(c)
	last, err := h.s.Workout.LastSets(uid)
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, gin.H{"user_id": uid, "exercises": last})
}
