package controllers

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

// A stream that fails after its first byte must reach the client as a failed request, not as a
// short body that ends cleanly.
func TestAbortStreamDropsTheConnection(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(gin.Recovery())
	r.GET("/x", func(c *gin.Context) {
		c.Writer.WriteString("partial")
		c.Writer.Flush()
		abortStream(c)
	})
	srv := httptest.NewServer(r)
	defer srv.Close()

	res, err := http.Get(srv.URL + "/x")
	if err != nil {
		return // the drop can also surface here, which is a failure the client sees
	}
	defer res.Body.Close()
	if _, err := io.ReadAll(res.Body); err == nil {
		t.Fatal("a truncated export read as a complete body")
	}
}
