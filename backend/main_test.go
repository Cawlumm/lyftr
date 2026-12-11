package main

import (
	"context"
	"net"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"syscall"
	"testing"
	"time"
)

// A bare word that is not a subcommand used to fall through to the server. `reset-passwrod
// you@example.com` would boot the API, exit 0 on shutdown, and leave the operator
// believing a password had been reset.
func TestDispatchSubcommand(t *testing.T) {
	cases := []struct {
		name string
		argv []string
		want int
	}{
		{"no args starts the server", []string{"lyftr-api"}, -1},
		{"a flag is left for flag.Parse", []string{"lyftr-api", "-version"}, -1},
		{"a long flag is left for flag.Parse", []string{"lyftr-api", "--version"}, -1},
		{"an unknown word is rejected", []string{"lyftr-api", "reset-passwrod", "a@b.c"}, 2},
		{"an unknown word with no args is rejected", []string{"lyftr-api", "serve"}, 2},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := dispatchSubcommand(tc.argv); got != tc.want {
				t.Errorf("dispatchSubcommand(%q) = %d, want %d", tc.argv, got, tc.want)
			}
		})
	}
}

// The table is the registry; a name in it must be dispatchable.
func TestResetPasswordIsRegistered(t *testing.T) {
	if _, ok := subcommands["reset-password"]; !ok {
		t.Fatal("reset-password is not in the subcommand table")
	}
}

func TestDeleteAccountIsRegistered(t *testing.T) {
	if _, ok := subcommands["delete-account"]; !ok {
		t.Fatal("delete-account is not in the subcommand table")
	}
}

func TestNewServerSetsTimeouts(t *testing.T) {
	s := newServer(":0", http.NotFoundHandler())
	if s.ReadHeaderTimeout <= 0 || s.ReadTimeout <= 0 || s.WriteTimeout <= 0 || s.IdleTimeout <= 0 {
		t.Errorf("a server timeout is unset: %+v", s)
	}
	if s.ReadHeaderTimeout > s.ReadTimeout {
		t.Errorf("header timeout %v exceeds the whole-request timeout %v", s.ReadHeaderTimeout, s.ReadTimeout)
	}
}

func TestExportIsRegistered(t *testing.T) {
	if _, ok := subcommands["export"]; !ok {
		t.Fatal("export is not in the subcommand table")
	}
}

func TestExportRejectsBadArguments(t *testing.T) {
	for _, args := range [][]string{nil, {"--email", "a@x.com", "--format", "xml"}, {"--format", "csv"}, {"--email", "a@x.com", "stray"}} {
		if code := runExport(args); code != 2 {
			t.Errorf("runExport(%v) = %d, want 2 (usage) before touching the database", args, code)
		}
	}
}

func startBlocking(t *testing.T, ctx context.Context, drain time.Duration) (addr string, started, release chan struct{}, done chan error) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	started, release = make(chan struct{}), make(chan struct{})
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release
		w.WriteHeader(http.StatusOK)
	})
	done = make(chan error, 1)
	go func() { done <- serve(ctx, newServer("", h), ln, drain) }()
	return ln.Addr().String(), started, release, done
}

func TestServerDrainsInFlightRequestOnSIGTERM(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("cannot deliver SIGTERM to the test process on Windows")
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM)
	defer stop()
	addr, started, release, done := startBlocking(t, ctx, 10*time.Second)

	status := make(chan int, 1)
	go func() {
		resp, err := http.Get("http://" + addr + "/")
		if err != nil {
			status <- -1
			return
		}
		resp.Body.Close()
		status <- resp.StatusCode
	}()
	<-started

	p, err := os.FindProcess(os.Getpid())
	if err != nil {
		t.Fatal(err)
	}
	if err := p.Signal(syscall.SIGTERM); err != nil {
		t.Fatal(err)
	}
	<-ctx.Done()

	deadline := time.Now().Add(5 * time.Second)
	for {
		c, err := net.DialTimeout("tcp", addr, 200*time.Millisecond)
		if err != nil {
			break
		}
		c.Close()
		if time.Now().After(deadline) {
			t.Fatal("new connections still accepted during shutdown")
		}
		time.Sleep(10 * time.Millisecond)
	}

	select {
	case err := <-done:
		t.Fatalf("serve returned %v before the in-flight request finished", err)
	default:
	}

	close(release)
	if got := <-status; got != http.StatusOK {
		t.Fatalf("in-flight request = %d, want 200", got)
	}
	if err := <-done; err != nil {
		t.Fatalf("serve = %v, want nil", err)
	}
}

func TestServerDrainDeadlineIsHonoured(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	addr, started, release, done := startBlocking(t, ctx, 100*time.Millisecond)
	defer close(release)

	go func() {
		if resp, err := http.Get("http://" + addr + "/"); err == nil {
			resp.Body.Close()
		}
	}()
	<-started
	cancel()

	select {
	case err := <-done:
		if err == nil {
			t.Fatal("serve = nil, want a drain error")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("serve ignored the drain deadline")
	}
}
