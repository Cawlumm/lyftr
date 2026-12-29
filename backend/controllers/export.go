package controllers

import (
	"log"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// ExportData answers GET /export?format=json|csv with the caller's own data as a download:
// json is the whole account, csv is the workouts, one row per set.
//
// The body streams, so a failure after the first byte cannot become an error status; the file
// is then cut short and the server logs why. Everything that can fail cheaply (the format,
// the account's settings) is settled before anything is written.
func (h *Handler) ExportData(c *gin.Context) {
	uid := middleware.UserID(c)
	format := c.DefaultQuery("format", "json")
	// The table is made of the workouts on the server, which a server for phones only has none of.
	if format != "json" && (format != "csv" || h.s == nil) {
		utils.Fail(c, utils.CodeInvalidExportFormat, nil)
		return
	}
	done, ok := h.exports.begin(uid)
	if !ok {
		middleware.Reject(c, time.Minute)
		return
	}
	defer done()
	// An export reads the whole account, so a day has so many.
	// One that fails here before it has sent anything is given back; one that breaks off is not, or a
	// caller who hangs up could read without end.
	failed := func() {}
	if n := config.C.ExportDailyLimit; n > 0 {
		one := use(dayLimit("export", n), strconv.FormatInt(uid, 10))
		if !h.take(c, one) {
			return
		}
		failed = func() {
			if c.Request.Context().Err() == nil {
				h.giveBack(c.Request.Context(), one)
			}
		}
	}
	// A caller who stops reading would hold a place for good.
	_ = http.NewResponseController(c.Writer).SetWriteDeadline(time.Now().Add(exportTime))
	// The day in the filename is the account's today, the one question about now that
	// needs the account's zone.
	today := time.Now().UTC().Format(time.DateOnly)
	if h.s != nil {
		today, _ = h.resolveQueryDay(uid, "")
	}
	meta := stores.ExportMeta{AppVersion: config.Version(), Now: time.Now()}
	var err error
	if format == "json" {
		if meta.Identities, err = h.accounts.Identities(c.Request.Context(), uid); utils.DBError(c, err) {
			failed()
			return
		}
	}

	c.Header("Content-Disposition", `attachment; filename="lyftr-export-`+today+`.`+format+`"`)
	c.Header("Cache-Control", "no-store")
	if format == "csv" {
		c.Header("Content-Type", "text/csv; charset=utf-8")
		err = h.s.Export.WriteWorkoutsCSV(c.Writer, uid)
	} else {
		c.Header("Content-Type", "application/json; charset=utf-8")
		if h.s == nil {
			err = stores.WritePhonesJSON(c.Request.Context(), c.Writer, uid, h.sync, meta)
		} else {
			err = h.s.Export.WriteJSON(c.Writer, uid, meta)
		}
	}
	if err == nil {
		return
	}
	if !c.Writer.Written() {
		// Nothing has left the buffer yet, so this can still be an ordinary error response.
		for _, k := range []string{"Content-Disposition", "Content-Type"} {
			c.Writer.Header().Del(k)
		}
		failed()
		utils.DBError(c, err)
		return
	}
	log.Printf("export failed after the first byte (user %d, csv %t): %v", uid, format == "csv", err)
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

const (
	// maxExports is how many exports the server makes at once. Each holds an index of the account's
	// documents for as long as the caller takes to read.
	maxExports = 10
	// maxPhonesExports is maxExports of a server for phones only, which runs with little memory: ten
	// indexes took 177 MB.
	maxPhonesExports = 2
	exportTime       = 10 * time.Minute
)

// places counts what is being done at once, such as exports: one for an account, most in all.
type places struct {
	most int
	mu   sync.Mutex
	busy map[int64]bool
}

func (e *places) begin(uid int64) (done func(), ok bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.busy[uid] || len(e.busy) >= e.most {
		return nil, false
	}
	if e.busy == nil {
		e.busy = map[int64]bool{}
	}
	e.busy[uid] = true
	return func() {
		e.mu.Lock()
		defer e.mu.Unlock()
		delete(e.busy, uid)
	}, true
}
