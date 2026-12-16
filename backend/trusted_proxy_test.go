package main

import (
	"net/http/httptest"
	"os"
	"regexp"
	"testing"

	"github.com/gin-gonic/gin"
)

func clientIPForTest(t *testing.T, trusted []string, remoteAddr, forwardedFor string) string {
	t.Helper()

	gin.SetMode(gin.TestMode)
	r, err := newRouter(trusted)
	if err != nil {
		t.Fatalf("newRouter(%v): %v", trusted, err)
	}

	var got string
	r.GET("/", func(c *gin.Context) {
		got = c.ClientIP()
		c.Status(204)
	})

	req := httptest.NewRequest("GET", "/", nil)
	req.RemoteAddr = remoteAddr
	if forwardedFor != "" {
		req.Header.Set("X-Forwarded-For", forwardedFor)
	}
	r.ServeHTTP(httptest.NewRecorder(), req)
	return got
}

func TestClientIPIgnoresSpoofedForwardedForWithoutTrustedProxy(t *testing.T) {
	got := clientIPForTest(t, nil, "192.168.1.50:54321", "198.51.100.99")
	if got != "192.168.1.50" {
		t.Fatalf("ClientIP() = %q, want socket peer %q", got, "192.168.1.50")
	}
}

func TestClientIPStopsAtLANClientBehindTrustedProxy(t *testing.T) {
	// The bundled Compose stack trusts only its pinned Docker network. nginx appends
	// the real socket client to any inbound XFF, so a normal private LAN client is
	// the first untrusted hop and attacker input farther left stays unreachable.
	got := clientIPForTest(
		t,
		[]string{"172.28.0.0/16"},
		"172.28.0.5:54321",
		"198.51.100.99, 192.168.1.50",
	)
	if got != "192.168.1.50" {
		t.Fatalf("ClientIP() = %q, want rightmost untrusted client %q", got, "192.168.1.50")
	}
}

func TestInvalidTrustedProxyIsRejected(t *testing.T) {
	gin.SetMode(gin.TestMode)
	if _, err := newRouter([]string{"not-an-ip-or-cidr"}); err == nil {
		t.Fatal("newRouter accepted invalid proxy config")
	}
}

func TestBundledComposeFilesPinTheSameProxyHop(t *testing.T) {
	pins := func(file string) []string {
		b, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, re := range []string{`TRUSTED_PROXIES=\$\{TRUSTED_PROXIES:-([^}]+)\}`, `ipv4_address: (\S+)`, `subnet: (\S+)`} {
			m := regexp.MustCompile(re).FindStringSubmatch(string(b))
			if m == nil {
				t.Fatalf("%s: no match for %s", file, re)
			}
			out = append(out, m[1])
		}
		return out
	}
	root, portainer := pins("../docker-compose.yml"), pins("../deploy/portainer/docker-compose.yml")
	for i := range root {
		if root[i] != portainer[i] {
			t.Errorf("compose files disagree: %v vs %v", root, portainer)
		}
	}
	if root[0] != root[1] {
		t.Errorf("TRUSTED_PROXIES default %q is not the nginx address %q", root[0], root[1])
	}
}
