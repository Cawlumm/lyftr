package controllers

import (
	"strconv"
	"strings"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// GetLastSets is "last time" for many exercises in one answer: ?ids=1,2,3, or every exercise the
// caller has logged when ids is absent. It reads only the caller's workouts, so an id that is not
// theirs, was merged away or never existed is just absent. Archived exercises keep their history.
func (h *Handler) GetLastSets(c *gin.Context) {
	var ids []int64
	if raw, given := c.GetQuery("ids"); given {
		ids = []int64{}
		for _, part := range strings.Split(raw, ",") {
			if part == "" {
				continue
			}
			id, err := strconv.ParseInt(part, 10, 64)
			if err != nil {
				utils.Fail(c, utils.CodeInvalidExerciseID, nil)
				return
			}
			ids = append(ids, id)
		}
	}
	last, err := h.s.Workout.LastSets(middleware.UserID(c), ids)
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, last)
}
