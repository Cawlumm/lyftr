package main

import (
	"fmt"
	"os"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/oedb"
	"github.com/Cawlumm/lyftr-backend/seed"
	"github.com/Cawlumm/lyftr-backend/stores"
)

const demoResetUsage = `usage: DEMO_MODE=true lyftr-api demo-reset --delete-every-account

For a public demo only. Deletes EVERY account and everything in it, then creates the
demo account again with sample data ending today. The server can keep running.
`

// runDemoReset is what the public demo runs at each start and every hour (fly/reset.sh).
// It refuses without both DEMO_MODE and the flag, so that neither a contributor's DEMO_MODE
// nor a mistyped command wipes a database.
//
// Returns the process exit code.
func runDemoReset(args []string) int {
	if len(args) != 1 || args[0] != "--delete-every-account" {
		fmt.Fprint(os.Stderr, demoResetUsage)
		return 2
	}
	config.Load()
	if !config.C.DemoMode {
		fmt.Fprintln(os.Stderr, "DEMO_MODE is not on: this is not a demo, nothing was deleted")
		return 1
	}
	db.Connect()
	defer db.DB.Close()

	s := stores.New(db.DB)
	if len(config.C.OEDBCatalogURLs) > 0 {
		s.Exercise.UseSnapshot(oedb.NewSnapshot(config.C.OEDBCatalogURLs, config.Version()))
	}
	if err := seed.ResetDemo(db.DB, s.Exercise, time.Now()); err != nil {
		fmt.Fprintf(os.Stderr, "demo reset failed, nothing changed: %v\n", err)
		return 1
	}
	fmt.Println("demo reset: done")
	return 0
}
