package controllers

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

// healthTimeout bounds the probe so it never hangs the orchestrator's check.
const healthTimeout = 2 * time.Second

// Health reports 503 when the database refuses the probe. The body on success is the one
// self-hosters' existing checks already match; the failure carries no error text.
//
// Running out of time is not a refusal. SQLite has one connection here, so the probe queues
// behind a long import or export, and a check that called that "down" would have the
// orchestrator restart a healthy server in the middle of someone's import.
func (h *Handler) Health(c *gin.Context) {
	// A server for phones only may have a database that is paid by the read, and one that somebody else
	// keeps up: asking it at every probe would cost and tell nothing a restart could mend.
	if h.s == nil {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), healthTimeout)
	defer cancel()
	if err := h.s.Ping(ctx); err != nil && !errors.Is(err, context.DeadlineExceeded) {
		// Not a user-facing error, so not a registry code: probes read the status line.
		c.Data(http.StatusServiceUnavailable, "application/json; charset=utf-8", []byte(`{"status":"unavailable"}`))
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}
