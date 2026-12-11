package controllers

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

// healthTimeout bounds the probe so a wedged database answers 503 instead of hanging the
// orchestrator's check.
const healthTimeout = 2 * time.Second

// Health reports 200 only when the database answers. The body on success is the one
// self-hosters' existing checks already match; the failure carries no error text.
func (h *Handler) Health(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), healthTimeout)
	defer cancel()
	if err := h.s.Ping(ctx); err != nil {
		// Not a user-facing error, so not a registry code: probes read the status line.
		c.Data(http.StatusServiceUnavailable, "application/json; charset=utf-8", []byte(`{"status":"unavailable"}`))
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}
