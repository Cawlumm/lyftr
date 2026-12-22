package controllers

import (
	"database/sql"
	"errors"
	"strconv"
	"strings"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// pathID reads a numeric path parameter, answering with code when it is not one.
func pathID(c *gin.Context, name string, code utils.Code) (int64, bool) {
	id, err := strconv.ParseInt(c.Param(name), 10, 64)
	if err != nil {
		utils.Fail(c, code, nil)
		return 0, false
	}
	return id, true
}

// bound answers a body that could not be decoded or broke a rule, and reports whether it did
// not. Each handler declares its own request type, which the error wording is checked against.
func bound(c *gin.Context, err error, req any) bool {
	if err != nil {
		utils.BindError(c, err)
		return false
	}
	if err := validate.Struct(req); err != nil {
		utils.ValidationError(c, err)
		return false
	}
	return true
}

// trimName trims a name that is being changed, and refuses one that leaves nothing.
func trimName(c *gin.Context, name *string) bool {
	if name == nil {
		return true
	}
	if *name = strings.TrimSpace(*name); *name == "" {
		utils.Fail(c, utils.CodeRequired, map[string]any{"field": "name"})
		return false
	}
	return true
}

func programChange(c *gin.Context, out models.ProgramChange, err error) {
	switch {
	case errors.Is(err, sql.ErrNoRows):
		utils.Fail(c, utils.CodeProgramNotFound, nil)
	case errors.Is(err, stores.ErrProgramRowNotFound):
		utils.Fail(c, utils.CodeEntryNotFound, nil)
	case errors.Is(err, stores.ErrTooManyProgramRows):
		utils.Fail(c, utils.CodeTooManyProgramRows, map[string]any{"max": models.MaxProgramRows})
	case errors.Is(err, stores.ErrSupersetSplit):
		utils.Fail(c, utils.CodeSupersetNotContiguous, nil)
	case errors.Is(err, stores.ErrSetsRequired):
		utils.Fail(c, utils.CodeRequired, map[string]any{"field": "sets"})
	case errors.Is(err, stores.ErrRestDayExercises):
		utils.Fail(c, utils.CodeValidationFailed, nil)
	case utils.IsForeignKeyViolation(err):
		utils.Fail(c, utils.CodeUnknownExercises, nil)
	case utils.DBError(c, err):
	default:
		utils.OK(c, out)
	}
}

// PATCH programs/:id
func (h *Handler) UpdateProgramInfo(c *gin.Context) {
	pid, ok := pathID(c, "id", utils.CodeInvalidProgramID)
	if !ok {
		return
	}
	var req models.UpdateProgramInfoRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	if !trimName(c, req.Name) {
		return
	}
	out, err := h.s.Program.UpdateInfo(middleware.UserID(c), pid, req, requestLocale(c))
	programChange(c, out, err)
}

// PUT programs/:id/day-order
func (h *Handler) OrderProgramDays(c *gin.Context) {
	pid, ok := pathID(c, "id", utils.CodeInvalidProgramID)
	if !ok {
		return
	}
	var req models.ProgramDayOrderRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	out, err := h.s.Program.OrderDays(middleware.UserID(c), pid, req.IDs, requestLocale(c))
	programChange(c, out, err)
}

// POST programs/:id/days
func (h *Handler) AddProgramDay(c *gin.Context) {
	pid, ok := pathID(c, "id", utils.CodeInvalidProgramID)
	if !ok {
		return
	}
	var req models.AddProgramDayRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	if req.ClientID != "" && !clientIDPattern.MatchString(req.ClientID) {
		utils.Fail(c, utils.CodeInvalidClientID, nil)
		return
	}
	out, err := h.s.Program.AddDay(middleware.UserID(c), pid, req, requestLocale(c))
	programChange(c, out, err)
}

func dayPath(c *gin.Context) (pid, day int64, ok bool) {
	if pid, ok = pathID(c, "id", utils.CodeInvalidProgramID); ok {
		day, ok = pathID(c, "dayId", utils.CodeInvalidID)
	}
	return pid, day, ok
}

// PATCH programs/:id/days/:dayId
func (h *Handler) UpdateProgramDay(c *gin.Context) {
	pid, day, ok := dayPath(c)
	if !ok {
		return
	}
	var req models.UpdateProgramDayRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	out, err := h.s.Program.UpdateDay(middleware.UserID(c), pid, day, req, requestLocale(c))
	programChange(c, out, err)
}

// DELETE programs/:id/days/:dayId
func (h *Handler) RemoveProgramDay(c *gin.Context) {
	pid, day, ok := dayPath(c)
	if !ok {
		return
	}
	out, err := h.s.Program.RemoveDay(middleware.UserID(c), pid, day, requestLocale(c))
	programChange(c, out, err)
}

// POST programs/:id/days/:dayId/restore
func (h *Handler) RestoreProgramDay(c *gin.Context) {
	pid, day, ok := dayPath(c)
	if !ok {
		return
	}
	out, err := h.s.Program.RestoreDay(middleware.UserID(c), pid, day, requestLocale(c))
	programChange(c, out, err)
}

// PUT programs/:id/days/:dayId/order
func (h *Handler) OrderProgramExercises(c *gin.Context) {
	pid, day, ok := dayPath(c)
	if !ok {
		return
	}
	var req models.ProgramExerciseOrderRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	out, err := h.s.Program.OrderExercises(middleware.UserID(c), pid, day, req.Exercises, requestLocale(c))
	programChange(c, out, err)
}

// POST programs/:id/days/:dayId/exercises
func (h *Handler) AddProgramExercises(c *gin.Context) {
	uid := middleware.UserID(c)
	pid, day, ok := dayPath(c)
	if !ok {
		return
	}
	var req models.AddProgramExercisesRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	refs := make([]*int64, len(req.Exercises))
	for i := range req.Exercises {
		if id := req.Exercises[i].ClientID; id != "" && !clientIDPattern.MatchString(id) {
			utils.Fail(c, utils.CodeInvalidClientID, nil)
			return
		}
		refs[i] = &req.Exercises[i].ExerciseID
	}
	if !h.exercisesVisible(c, uid, refs) {
		return
	}
	out, err := h.s.Program.AddExercises(uid, pid, day, req, requestLocale(c))
	programChange(c, out, err)
}

func rowPath(c *gin.Context) (pid, day, row int64, ok bool) {
	if pid, day, ok = dayPath(c); ok {
		row, ok = pathID(c, "exId", utils.CodeInvalidID)
	}
	return pid, day, row, ok
}

// PATCH programs/:id/days/:dayId/exercises/:exId
func (h *Handler) UpdateProgramExercise(c *gin.Context) {
	uid := middleware.UserID(c)
	pid, day, row, ok := rowPath(c)
	if !ok {
		return
	}
	var req models.UpdateProgramExerciseRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	if req.ExerciseID != nil && !h.exercisesVisible(c, uid, []*int64{req.ExerciseID}) {
		return
	}
	out, err := h.s.Program.UpdateExercise(uid, pid, day, row, req, requestLocale(c))
	programChange(c, out, err)
}

// DELETE programs/:id/days/:dayId/exercises/:exId
func (h *Handler) RemoveProgramExercise(c *gin.Context) {
	pid, day, row, ok := rowPath(c)
	if !ok {
		return
	}
	out, err := h.s.Program.RemoveExercise(middleware.UserID(c), pid, day, row, requestLocale(c))
	programChange(c, out, err)
}

// POST programs/:id/days/:dayId/exercises/:exId/restore
func (h *Handler) RestoreProgramExercise(c *gin.Context) {
	pid, day, row, ok := rowPath(c)
	if !ok {
		return
	}
	out, err := h.s.Program.RestoreExercise(middleware.UserID(c), pid, day, row, requestLocale(c))
	programChange(c, out, err)
}
