package main

import (
	"context"
	"database/sql"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/mail"
	"github.com/Cawlumm/lyftr-backend/oedb"
	"github.com/Cawlumm/lyftr-backend/routes"
	"github.com/Cawlumm/lyftr-backend/seed"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/gin-gonic/gin"
)

// warnIfUnclaimed says out loud, on every start, that first-user mode currently has the
// door open.
//
// first-user keys on the users table being empty, and that table lives on the data
// volume — so a volume that failed to mount, or a `docker compose up` from the wrong
// directory (which silently creates an empty ./data), is indistinguishable from a fresh
// install and re-opens registration. Immich shipped the same shape and had exactly this
// reported: immich-app/immich#24479, a reboot before the disk was mounted let anyone
// register as admin.
//
// Nothing stored in the database can guard against it, because any marker we wrote would
// be missing for the same reason. Only REGISTRATION=closed survives a missing volume,
// which is why the docs treat first-user as a setup mode rather than a resting state.
// What is left is to make the open door visible in the logs instead of silent.
func warnIfUnclaimed() {
	if config.C.Registration != config.RegistrationFirstUser {
		return
	}
	var n int
	if err := db.DB.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&n); err != nil || n > 0 {
		return
	}
	log.Print("NOTICE: REGISTRATION=first-user and no accounts exist yet — registration is " +
		"OPEN until the first one is created. If this instance already had an account, its " +
		"data volume is not mounted: stop it before someone else claims it.")
}

// warnIfWorkoutsHidden says so when a server that holds people's workouts is started as one for phones
// only, which has no way to reach them. Nothing is deleted.
func warnIfWorkoutsHidden() {
	if !config.C.PhonesOnly {
		return
	}
	var n int
	if err := db.DB.QueryRow(`SELECT COUNT(*) FROM workouts`).Scan(&n); err != nil || n == 0 {
		return
	}
	log.Printf("WARNING: PHONES_ONLY is on, but this database holds %d workouts. They are kept, and nobody "+
		"can see them until it is off again.", n)
}

// subcommands are the non-server entry points on this binary. Dispatched before
// flag.Parse, which would otherwise treat the name as a positional argument and start the
// server as usual.
var subcommands = map[string]func(args []string) int{
	"delete-account": runDeleteAccount,
	"demo-reset":     runDemoReset,
	"export":         runExport,
	"reset-password": runResetPassword,
	"sync-restored":  runSyncRestored,
}

// dispatchSubcommand runs a subcommand and reports its exit code, or -1 to carry on and
// start the server.
//
// A bare word that is not a known subcommand is an error rather than something to ignore:
// `lyftr-api reset-passwrod you@example.com` would otherwise silently boot the API, look
// like it worked, and leave the operator believing a password had been reset. Anything
// starting with "-" is left alone for flag.Parse.
func dispatchSubcommand(argv []string) int {
	if len(argv) < 2 || strings.HasPrefix(argv[1], "-") {
		return -1
	}
	if run, ok := subcommands[argv[1]]; ok {
		// They would make an empty SQLite database and report that all went well.
		if project, set := os.LookupEnv("FIRESTORE_PROJECT"); set && strings.TrimSpace(project) == "" {
			fmt.Fprintln(os.Stderr, "FIRESTORE_PROJECT is set but empty. Name the project, or unset it to work on SQLite.")
			return 2
		} else if set {
			if run, ok := firestoreCommands[argv[1]]; ok {
				return run(argv[2:])
			}
			fmt.Fprintln(os.Stderr, "this command works on SQLite, and FIRESTORE_PROJECT is set")
			return 2
		}
		return run(argv[2:])
	}
	names := make([]string, 0, len(subcommands))
	for name := range subcommands {
		names = append(names, name)
	}
	sort.Strings(names)
	fmt.Fprintf(os.Stderr, "unknown command %q\n", argv[1])
	fmt.Fprintf(os.Stderr, "available commands: %s\n", strings.Join(names, ", "))
	return 2
}

// newServer is r.Run with the timeouts it leaves unset. Without them a client that opens a
// socket and dribbles a header, or never reads the response, holds a goroutine and a file
// descriptor for ever (slowloris). WriteTimeout is generous because the slowest handler is
// the admin catalog sync's status call and a large export, not user traffic.
func newServer(addr string, h http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           h,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
}

// shutdownDrain is how long in-flight requests get to finish after SIGTERM. The compose
// file's stop_grace_period (30s) must stay above it plus the longer of syncStopWait and mail.Timeout, or the runtime
// SIGKILLs the process before the database is closed and the -wal is left behind.
const shutdownDrain = 20 * time.Second

// syncStopWait bounds the wait for the catalog sync to notice
// cancellation before the database is closed under them.
const syncStopWait = 5 * time.Second

// serve runs srv on ln until ctx is cancelled, then stops accepting and gives in-flight
// requests up to drain to finish. A clean stop returns nil; if the drain runs out the
// remaining connections are cut and the error says so.
func serve(ctx context.Context, srv *http.Server, ln net.Listener, drain time.Duration) error {
	errc := make(chan error, 1)
	go func() { errc <- srv.Serve(ln) }()

	select {
	case err := <-errc:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
	}

	dctx, cancel := context.WithTimeout(context.Background(), drain)
	defer cancel()
	if err := srv.Shutdown(dctx); err != nil {
		_ = srv.Close()
		return fmt.Errorf("drain: %w", err)
	}
	<-errc
	return nil
}

func newRouter(trustedProxies []string) (*gin.Engine, error) {
	// Not gin.Default: its log has every path with its query, and the query of the page for a new password
	// holds the code that sets it.
	r := gin.New()
	r.Use(gin.LoggerWithConfig(gin.LoggerConfig{SkipPaths: []string{controllers.AccountActionPath}}), gin.Recovery())
	if err := r.SetTrustedProxies(trustedProxies); err != nil {
		return nil, err
	}
	return r, nil
}

// finishDeletes does the rest of every deletion that stopped halfway, now and every hour, until ctx ends.
func finishDeletes(ctx context.Context, st accounts.Store) {
	again := time.NewTicker(time.Hour)
	defer again.Stop()
	for {
		if err := st.FinishDeletes(ctx); err != nil && ctx.Err() == nil {
			log.Printf("finishing deletions: %v", err)
		}
		select {
		case <-again.C:
		case <-ctx.Done():
			return
		}
	}
}

// backend is the handler with its database behind it.
type backend struct {
	h *controllers.Handler
	// done is closed when the work beside the requests is.
	done  <-chan struct{}
	close func() error
}

func startSQLite(ctx context.Context) backend {
	db.Connect()
	warnIfUnclaimed()
	warnIfWorkoutsHidden()
	// The demo account's credentials are published, so nothing gets it without asking:
	// DEMO_MODE is opt-in everywhere, development included. Only the Fly demo (fly.toml)
	// and a contributor who types DEMO_MODE=true turn it on.
	//
	// The else branch is not redundant. Turning the flag off stops the account being
	// created and hides the one-tap button, but it cannot un-create one already in the
	// database — and deleting it here would risk taking real workouts with it, since
	// someone may have trained under that login. So an existing account keeps working and
	// this warns at every startup until the operator removes it or changes its password.
	if config.C.DemoMode {
		seed.DemoUser(db.DB)
	} else {
		seed.WarnLeftoverDemoUser(db.DB)
	}
	// The background pass below fills the exercise catalog, so a fresh instance answers before
	// that pass finishes.
	s := stores.New(db.DB)
	if !config.C.PhonesOnly {
		useCatalog(s.Exercise)
	}
	// Thumbnails live beside the database, so they share its volume and its backups.
	s.Thumbs = stores.NewThumbStore(db.DB, filepath.Join(filepath.Dir(config.C.DBPath), "thumbs"), config.C.OEDBCatalogURLs)
	s.Photos.SetDir(filepath.Join(filepath.Dir(config.C.DBPath), "exercise-photos"))

	// The demo's exercises are primed first so the boot pass translates them too.
	h := controllers.NewHandler(s)
	if config.C.PhonesOnly {
		h = controllers.NewPhones(s.Accounts, s.Sync, s.PhonePhotos)
	}

	// Only with Firebase or a payment company is anything beside the database to remove. The handler has
	// said how by now.
	var finishing sync.WaitGroup
	if config.C.UsesFirebase() || config.C.RevenueCatKey != "" {
		finishing.Go(func() { finishDeletes(ctx, s.Accounts) })
	}

	syncDone := make(chan struct{})
	go func() {
		defer close(syncDone)
		defer finishing.Wait()
		runStartupSync(ctx, db.DB, s.Exercise, config.C.DemoMode, config.C.PhonesOnly, stores.CatalogSyncInterval)
	}()

	return backend{h, syncDone, db.DB.Close}
}

// useCatalog gives the store the exercise catalog the settings ask for.
func useCatalog(exercises *stores.ExerciseStore) {
	switch {
	case config.C.CatalogOff:
	case len(config.C.OEDBCatalogURLs) > 0:
		exercises.UseSnapshot(oedb.NewSnapshot(config.C.OEDBCatalogURLs, config.Version()))
	default:
		exercises.UseBuiltIn()
	}
}

func runStartupSync(ctx context.Context, conn *sql.DB, exercises *stores.ExerciseStore, demoMode, phonesOnly bool, interval time.Duration) {
	var afterSync func()
	if demoMode {
		seed.DemoData(conn, exercises)
		afterSync = func() { seed.DemoData(conn, exercises) }
	}
	if phonesOnly {
		return
	}
	exercises.RunCatalogSync(ctx, interval, afterSync)
}

func main() {
	if code := dispatchSubcommand(os.Args); code >= 0 {
		os.Exit(code)
	}

	showVersion := flag.Bool("version", false, "print the build version and exit")
	flag.Parse()
	if *showVersion {
		fmt.Printf("lyftr %s\n", config.Version())
		os.Exit(0)
	}

	config.Load()
	if config.C.Env == "production" {
		gin.SetMode(gin.ReleaseMode)
	}

	// Gin trusts every proxy by default. Always override that default, even when the
	// configured list is empty: direct clients must not be able to choose ClientIP via
	// X-Forwarded-For. Validate before touching the database so bad security config
	// fails closed without startup side effects.
	r, err := newRouter(config.C.TrustedProxies)
	if err != nil {
		log.Fatalf("invalid TRUSTED_PROXIES: %v", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	// Once the first signal has started the shutdown, hand signals back to the default
	// handler: a second Ctrl-C during the drain must still kill the process.
	go func() {
		<-ctx.Done()
		stop()
	}()

	start := startSQLite
	if config.C.FirestoreProject != "" {
		start = startFirestore
	}
	b := start(ctx)
	routes.Setup(r, b.h)

	addr := ":" + config.C.Port
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatalf("server error: %v", err)
	}
	log.Printf("lyftr API listening on %s (env=%s)", addr, config.C.Env)
	serveErr := serve(ctx, newServer(addr, r), ln, shutdownDrain)
	if serveErr != nil {
		log.Printf("server error: %v", serveErr)
	}

	// Closing the last connection is what makes SQLite checkpoint and remove the -wal, so
	// it happens after the drain and after the sync has stopped writing.
	stop()
	mailDone := make(chan struct{})
	go func() {
		defer close(mailDone)
		b.h.FinishMail()
	}()
	lateSync, lateMail := time.After(syncStopWait), time.After(mail.Timeout)
	select {
	case <-b.done:
	case <-lateSync:
		log.Print("the work beside the requests did not stop in time, closing the database anyway")
	}
	select {
	case <-mailDone:
	case <-lateMail:
		log.Print("a mail was still being sent when the server stopped")
	}
	if err := b.close(); err != nil {
		log.Printf("closing the database: %v", err)
	}
	if serveErr != nil {
		os.Exit(1)
	}
}
