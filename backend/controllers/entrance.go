package controllers

import (
	"database/sql"
	"math"
	"strconv"
	"time"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// pageQuery reads limit and offset. A limit that is missing or not above 0 is def; one above
// most is over.
func pageQuery(c *gin.Context, def, most, over int) (limit, offset int) {
	limit = def
	if l, ok := intQuery(c, "limit", 1, most); ok {
		limit = l
	} else if _, ok := intQuery(c, "limit", most+1, math.MaxInt); ok {
		limit = over
	}
	offset, _ = intQuery(c, "offset", 0, math.MaxInt)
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
	f := stores.SummaryFilter{From: from, To: to, Query: c.Query("q"), Before: c.Query("before")}
	if _, err := time.Parse("2006-01-02", f.Before); f.Before != "" && err != nil {
		utils.Fail(c, utils.CodeInvalidDate, nil)
		return
	}
	if id := c.Query("before_id"); id != "" {
		var err error
		if f.BeforeID, err = strconv.ParseInt(id, 10, 64); err != nil {
			utils.Fail(c, utils.CodeInvalidID, nil)
			return
		}
	}
	f.Limit, f.Offset = pageQuery(c, 50, 400, 400)
	out, err := h.s.Workout.Summaries(middleware.UserID(c), f, requestLocale(c))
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
	limit, offset := pageQuery(c, 12, 52, 52)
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
