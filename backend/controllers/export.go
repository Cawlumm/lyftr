package controllers

import (
	"log"
	"net/http"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// ExportData answers GET /export?format=json|csv with the caller's own data as a download:
// json is the whole account, csv is the workouts one row per set (Strong's columns).
//
// The body streams, so a failure after the first byte cannot become an error status; the file
// is then cut short and the server logs why. Everything that can fail cheaply (the format,
// the account's settings) is settled before anything is written.
func (h *Handler) ExportData(c *gin.Context) {
	uid := middleware.UserID(c)
	format := c.DefaultQuery("format", "json")
	if format != "json" && format != "csv" {
		utils.Fail(c, utils.CodeInvalidExportFormat, nil)
		return
	}
	// The day in the filename is the account's today, the one question about now that
	// needs the account's zone.
	today, _ := h.resolveQueryDay(uid, "")

	c.Header("Content-Disposition", `attachment; filename="lyftr-export-`+today+`.`+format+`"`)
	c.Header("Cache-Control", "no-store")
	var err error
	if format == "csv" {
		c.Header("Content-Type", "text/csv; charset=utf-8")
		err = h.s.Export.WriteWorkoutsCSV(c.Writer, uid)
	} else {
		c.Header("Content-Type", "application/json; charset=utf-8")
		err = h.s.Export.WriteJSON(c.Writer, uid, stores.ExportMeta{AppVersion: config.Version(), Now: time.Now()})
	}
	if err == nil {
		return
	}
	if !c.Writer.Written() {
		// Nothing has left the buffer yet, so this can still be an ordinary error response.
		for _, k := range []string{"Content-Disposition", "Content-Type", "Cache-Control"} {
			c.Writer.Header().Del(k)
		}
		utils.DBError(c, err)
		return
	}
	log.Printf("export %s for user %d failed after the first byte: %v", format, uid, err)
	abortStream(c)
}

// abortStream drops the connection instead of finishing the response. A chunked body that
// ends normally looks complete, so the client would save a truncated export as if it were the
// whole account; a dropped connection is a failed request that the client reports and retries.
// Gin's recovery swallows http.ErrAbortHandler, so the connection is closed directly; the
// panic is only the fallback where it cannot be hijacked.
func abortStream(c *gin.Context) {
	// Gin's own Hijack refuses once body bytes are written; the server's writer underneath allows it.
	var w http.ResponseWriter = c.Writer
	if u, ok := c.Writer.(interface{ Unwrap() http.ResponseWriter }); ok {
		w = u.Unwrap()
	}
	if conn, _, err := http.NewResponseController(w).Hijack(); err == nil {
		_ = conn.Close()
		return
	}
	panic(http.ErrAbortHandler)
}
