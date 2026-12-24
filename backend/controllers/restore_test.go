package controllers

import (
	"bufio"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/gin-gonic/gin"
)

// A body that stops arriving gives the one restore slot back, and while it is held a second
// restore is turned away.
func TestRestoreBodyMustArriveInTime(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	prev := restoreReadTimeout
	restoreReadTimeout = 500 * time.Millisecond
	t.Cleanup(func() { restoreReadTimeout = prev })

	r := gin.New()
	r.POST("/restore", func(c *gin.Context) { c.Set(middleware.UserIDKey, uid) }, th.RestoreAccount)
	srv := httptest.NewServer(r)
	defer srv.Close()

	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	start := time.Now()
	fmt.Fprint(conn, "POST /restore HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\n{")
	time.Sleep(100 * time.Millisecond)
	second, err := http.Post(srv.URL+"/restore", "application/json", strings.NewReader(`{"schema_version":1}`))
	if err != nil {
		t.Fatal(err)
	}
	second.Body.Close()
	if second.StatusCode != http.StatusTooManyRequests {
		t.Errorf("second restore = %d, want 429", second.StatusCode)
	}
	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	res, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode < 400 || time.Since(start) > 5*time.Second {
		t.Errorf("stalled body = %d after %v", res.StatusCode, time.Since(start))
	}
}
