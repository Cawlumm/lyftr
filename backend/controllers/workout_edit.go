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

func workoutChange(c *gin.Context, out any, err error) {
	switch {
	case errors.Is(err, sql.ErrNoRows):
		utils.Fail(c, utils.CodeWorkoutNotFound, nil)
	case errors.Is(err, stores.ErrWorkoutRowNotFound):
		utils.Fail(c, utils.CodeEntryNotFound, nil)
	case errors.Is(err, stores.ErrTooManyWorkoutSets):
		utils.Fail(c, utils.CodeTooManyWorkoutSets, map[string]any{"max": models.MaxWorkoutSets})
	case utils.DBError(c, err):
	default:
		utils.OK(c, out)
	}
}

// PATCH workouts/:id
func (h *Handler) UpdateWorkoutInfo(c *gin.Context) {
	uid := middleware.UserID(c)
	wid, ok := pathID(c, "id", utils.CodeInvalidWorkoutID)
	if !ok {
		return
	}
	var req models.UpdateWorkoutInfoRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	if !trimName(c, req.Name) {
		return
	}
	// An offset describes a moment: without one there is nothing for it to describe.
	if req.StartedAt == nil {
		req.TZOffsetMinutes = nil
	}
	// As in UpdateWorkout: UTC in the row, and the offset of the new moment beside it.
	offset := req.TZOffsetMinutes
	if req.StartedAt != nil {
		if req.StartedAt.IsZero() {
			utils.Fail(c, utils.CodeValidationFailed, nil)
			return
		}
		at := req.StartedAt.UTC()
		req.StartedAt = &at
		if offset == nil {
			off := h.tzOffsetMinutes(uid, at)
			offset = &off
		}
	}
	w, err := h.s.Workout.UpdateInfo(uid, wid, req, offset)
	workoutChange(c, w, err)
}

func setPath(c *gin.Context) (wid, set int64, ok bool) {
	if wid, ok = pathID(c, "id", utils.CodeInvalidWorkoutID); ok {
		set, ok = pathID(c, "setId", utils.CodeInvalidID)
	}
	return wid, set, ok
}

// PATCH workouts/:id/sets/:setId
func (h *Handler) UpdateWorkoutSet(c *gin.Context) {
	wid, set, ok := setPath(c)
	if !ok {
		return
	}
	var req models.UpdateWorkoutSetRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	out, err := h.s.Workout.UpdateSet(middleware.UserID(c), wid, set, req)
	workoutChange(c, out, err)
}

// DELETE workouts/:id/sets/:setId
func (h *Handler) RemoveWorkoutSet(c *gin.Context) {
	wid, set, ok := setPath(c)
	if !ok {
		return
	}
	out, err := h.s.Workout.RemoveSet(middleware.UserID(c), wid, set)
	workoutChange(c, out, err)
}

// POST workouts/:id/exercises/:exId/sets
func (h *Handler) AddWorkoutSet(c *gin.Context) {
	wid, ok := pathID(c, "id", utils.CodeInvalidWorkoutID)
	if !ok {
		return
	}
	block, ok := pathID(c, "exId", utils.CodeInvalidID)
	if !ok {
		return
	}
	var req models.AddWorkoutSetRequest
	if !bound(c, c.ShouldBindJSON(&req), &req) {
		return
	}
	if req.ClientID != "" && !clientIDPattern.MatchString(req.ClientID) {
		utils.Fail(c, utils.CodeInvalidClientID, nil)
		return
	}
	out, err := h.s.Workout.AddSet(middleware.UserID(c), wid, block, req)
	workoutChange(c, out, err)
}
