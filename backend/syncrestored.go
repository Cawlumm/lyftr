package main

import (
	"fmt"
	"os"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/stores"
)

const syncRestoredUsage = `usage: lyftr-api sync-restored

Run it once after putting the database back from a backup, if PHONE_SYNC is on.
It asks every phone to offer again everything it holds, so that what was sent after
the backup was made comes back. Running it without need is safe; the phones only
send more than they had to.

  docker compose exec backend ./lyftr-api sync-restored
`

// runSyncRestored returns the process exit code.
func runSyncRestored(args []string) int {
	if len(args) != 0 {
		fmt.Fprint(os.Stderr, syncRestoredUsage)
		return 2
	}
	config.Load()
	db.Connect()
	n, err := stores.New(db.DB).Sync.RenewAll()
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed: %v\n", err)
		return 1
	}
	fmt.Printf("Done. Accounts whose phones will send everything they hold at their next visit: %d\n", n)
	return 0
}
