package main

import (
	"bytes"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

// The address of the page behind the mailed link holds the code.
func TestTheAccountActionPageIsNotLogged(t *testing.T) {
	var log bytes.Buffer
	was := gin.DefaultWriter
	gin.DefaultWriter = &log
	defer func() { gin.DefaultWriter = was }()
	r, err := newRouter(nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/account/action?oobCode=the-code", "/logged"} {
		r.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", path, nil))
	}
	if !strings.Contains(log.String(), "/logged") || strings.Contains(log.String(), "the-code") {
		t.Fatal(log.String())
	}
}
