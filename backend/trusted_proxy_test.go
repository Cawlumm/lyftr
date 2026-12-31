package main

import (
	"net/http/httptest"
	"os"
	"regexp"
	"slices"
	"strings"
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

// cloudProxies is what cloudrun/deploy.sh trusts on Cloud Run, without and with BEHIND_HOSTING.
func cloudProxies(t *testing.T) (direct, hosting []string) {
	t.Helper()
	b, err := os.ReadFile("../cloudrun/deploy.sh")
	if os.IsNotExist(err) {
		t.Skip("NOT TESTED: no cloudrun/ beside the backend")
	}
	if err != nil {
		t.Fatal(err)
	}
	first := regexp.MustCompile(`(?m)^proxies=(\S+)$`).FindStringSubmatch(string(b))
	more := regexp.MustCompile(`(?m)^  proxies\+=,(\S+)$`).FindAllStringSubmatch(string(b), -1)
	if first == nil || more == nil {
		t.Fatal("deploy.sh: no list of proxies")
	}
	direct = strings.Split(first[1], ",")
	hosting = slices.Clone(direct)
	for _, m := range more {
		hosting = append(hosting, strings.Split(m[1], ",")...)
	}
	return direct, hosting
}

// Cloud Run's front is the peer, in 169.254.0.0/16, and adds who connected to it at the end. That is the
// caller, or with Firebase Hosting one of Google's addresses with the caller before it.
func TestClientIPOnCloudRun(t *testing.T) {
	direct, hosting := cloudProxies(t)
	const front = "169.254.1.1:443"
	for _, c := range []struct {
		name, forwardedFor, want string
		trusted                  []string
	}{
		{"direct", "203.0.113.5", "203.0.113.5", hosting},
		{"direct, forged", "198.51.100.9, 203.0.113.5", "203.0.113.5", hosting},
		{"direct, forged as if through Hosting", "198.51.100.9, 142.250.32.36, 203.0.113.5", "203.0.113.5", hosting},
		// A rented server at Google is not one of Google's fronts.
		{"direct from Google Cloud, forged", "198.51.100.9, 34.34.0.5", "34.34.0.5", hosting},
		{"through Hosting", "203.0.113.5, 142.250.32.36", "203.0.113.5", hosting},
		{"through Hosting, another of its addresses", "203.0.113.5, 66.249.84.1", "203.0.113.5", hosting},
		// Whether Hosting drops what the caller sent or adds to it.
		{"through Hosting, forged", "198.51.100.9, 203.0.113.5, 142.250.32.36", "203.0.113.5", hosting},
		{"through Hosting, IPv6", "2001:db8::7, 2607:f8b0::1", "2001:db8::7", hosting},
		// Until BEHIND_HOSTING is set everybody through Hosting has Google's address, and no one can choose.
		{"through Hosting, not yet trusted", "198.51.100.9, 203.0.113.5, 142.250.32.36", "142.250.32.36", direct},
		{"direct, not yet trusted", "198.51.100.9, 203.0.113.5", "203.0.113.5", direct},
	} {
		if got := clientIPForTest(t, c.trusted, front, c.forwardedFor); got != c.want {
			t.Errorf("%s: ClientIP() = %q, want %q", c.name, got, c.want)
		}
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
		for _, re := range []string{`TRUSTED_PROXIES=\$\{TRUSTED_PROXIES:-([^}]+)\}`, `ipv4_address: (\S+)`, `subnet: (\S+)`, `stop_grace_period: (\S+)`, `INVITE_CODE=\$\{INVITE_CODE:-([^}]*)\}`} {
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
