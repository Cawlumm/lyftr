package controllers

import (
	"database/sql"
	"strconv"
	"time"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// pageQuery reads limit and offset, keeping def for a limit that is missing or out of 1..most.
func pageQuery(c *gin.Context, def, most int) (limit, offset int) {
	limit = def
	if l, err := strconv.Atoi(c.Query("limit")); err == nil && l > 0 && l <= most {
		limit = l
	}
	if o, err := strconv.Atoi(c.Query("offset")); err == nil && o >= 0 {
		offset = o
	}
	return limit, offset
}

// GET stats/bests
func (h *Handler) GetBests(c *gin.Context) {
	uid := middleware.UserID(c)
	date, ok := h.resolveQueryDay(uid, c.Query("date"))
	if !ok {
		utils.Fail(c, utils.CodeInvalidDate, nil)
		return
	}
	out, err := h.s.Workout.Bests(uid, date, requestLocale(c))
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, out)
}

// GET workouts/summaries
func (h *Handler) ListWorkoutSummaries(c *gin.Context) {
	from, to := c.Query("from"), c.Query("to")
	for _, q := range []struct {
		day  string
		code utils.Code
	}{{from, utils.CodeInvalidFromDate}, {to, utils.CodeInvalidToDate}} {
		if _, err := time.Parse("2006-01-02", q.day); q.day != "" && err != nil {
			utils.Fail(c, q.code, nil)
			return
		}
	}
	limit, offset := pageQuery(c, 50, 400)
	out, err := h.s.Workout.Summaries(middleware.UserID(c), from, to, limit, offset, requestLocale(c))
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, out)
}

// GET workouts/:id/summary
func (h *Handler) GetWorkoutSummary(c *gin.Context) {
	wid, ok := pathID(c, "id", utils.CodeInvalidWorkoutID)
	if !ok {
		return
	}
	out, err := h.s.Workout.Summary(middleware.UserID(c), wid, requestLocale(c))
	if err == sql.ErrNoRows {
		utils.Fail(c, utils.CodeWorkoutNotFound, nil)
		return
	}
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, out)
}

// GET programs/:id/rounds
func (h *Handler) GetProgramRounds(c *gin.Context) {
	pid, ok := pathID(c, "id", utils.CodeInvalidProgramID)
	if !ok {
		return
	}
	limit, offset := pageQuery(c, 12, 52)
	out, err := h.s.Program.Rounds(middleware.UserID(c), pid, limit, offset)
	if err == sql.ErrNoRows {
		utils.Fail(c, utils.CodeProgramNotFound, nil)
		return
	}
	if utils.DBError(c, err) {
		return
	}
	utils.OK(c, out)
}
