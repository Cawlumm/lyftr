package controllers

import (
	"context"
	"fmt"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/phonesync"
	"github.com/gin-gonic/gin"
)

// slowLog holds every visit at its first look at the log, until it is let go.
type slowLog struct {
	phonesync.Store // nil: only Log is asked by a visit that sends nothing
	release         chan struct{}
	mu              sync.Mutex
	in, atOnce      int
}

func (s *slowLog) Log(ctx context.Context, uid int64) (phonesync.Log, error) {
	s.mu.Lock()
	s.in++
	s.atOnce = max(s.atOnce, s.in)
	s.mu.Unlock()
	<-s.release
	s.mu.Lock()
	s.in--
	s.mu.Unlock()
	return phonesync.Log{}, nil
}

// A visit is decoded and answered in memory, so the server takes a few at a time. The others wait a
// moment and are then told to come again.
func TestOnlyAFewVisitsAtOnce(t *testing.T) {
	gin.SetMode(gin.TestMode)
	before := config.C
	config.C = &config.Config{}
	t.Cleanup(func() { config.C = before })
	slow := &slowLog{release: make(chan struct{})}
	h := NewPhones(nil, slow, nil)
	r := gin.New()
	r.POST("/sync/:uid", func(c *gin.Context) {
		uid, _ := strconv.ParseInt(c.Param("uid"), 10, 64)
		c.Set(middleware.UserIDKey, uid)
		h.Sync(c)
	})

	const visits = 8
	answers := make(chan *httptest.ResponseRecorder, visits)
	for i := range visits {
		go func() {
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest("POST", fmt.Sprint("/sync/", i+1), strings.NewReader("{}")))
			answers <- w
		}()
	}
	busy, late := 0, time.After(8*time.Second)
	for waiting := true; waiting && busy < visits/2; {
		select {
		case w := <-answers:
			if w.Code != 503 || w.Header().Get("Retry-After") == "" {
				t.Fatal(w.Code, w.Body)
			}
			busy++
		case <-late:
			waiting = false
		}
	}
	close(slow.release)
	for range visits - busy {
		if w := <-answers; w.Code != 204 {
			t.Error("a visit that was let in answered", w.Code)
		}
	}
	if slow.atOnce > visits/2 || busy != visits/2 {
		t.Errorf("%d visits at once and %d told to come again", slow.atOnce, busy)
	}
}

// One account has one place, or it could hold them all.
func TestOneVisitAtOnceForAnAccount(t *testing.T) {
	gin.SetMode(gin.TestMode)
	before := config.C
	config.C = &config.Config{}
	t.Cleanup(func() { config.C = before })
	slow := &slowLog{release: make(chan struct{})}
	h := NewPhones(nil, slow, nil)
	r := gin.New()
	r.POST("/sync", func(c *gin.Context) { c.Set(middleware.UserIDKey, int64(1)); h.Sync(c) })
	visit := func() *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("POST", "/sync", strings.NewReader("{}")))
		return w
	}
	first, second := make(chan int, 1), make(chan *httptest.ResponseRecorder, 1)
	go func() { first <- visit().Code }()
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(time.Millisecond) {
		slow.mu.Lock()
		in := slow.in
		slow.mu.Unlock()
		if in == 1 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the first never arrived")
		}
	}
	go func() { second <- visit() }()
	select {
	case w := <-second:
		if w.Code != 429 || w.Header().Get("Retry-After") == "" {
			t.Error(w.Code, w.Body)
		}
	case <-time.After(time.Second):
		t.Error("a second visit of one account was let in")
	}
	close(slow.release)
	if code := <-first; code != 204 {
		t.Error(code)
	}
}
