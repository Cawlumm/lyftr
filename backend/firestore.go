//go:build firestore

package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"strconv"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/firestore"
)

func startFirestore(ctx context.Context) backend {
	d, err := firestore.Open(ctx, config.C.FirestoreProject, config.C.FirestoreDatabase)
	if err != nil {
		log.Fatalf("firestore: %v", err)
	}
	accounts := firestore.Accounts{DB: d}
	h := controllers.NewPhones(accounts, firestore.Sync{DB: d})
	done := make(chan struct{})
	go func() {
		defer close(done)
		finishDeletes(ctx, accounts)
	}()
	return backend{h, done, d.Close}
}

// restoredFirestore is sync-restored on Firestore. It names the database it works on and never takes the
// usual one unasked, because a restore makes a new one beside it.
func restoredFirestore(args []string) int {
	project, database := os.Getenv("FIRESTORE_PROJECT"), os.Getenv("FIRESTORE_DATABASE")
	left := make([]int64, len(args))
	for i, a := range args {
		id, err := strconv.ParseInt(a, 10, 64)
		if err != nil || id < 1 {
			fmt.Fprintf(os.Stderr, "%q is not the number of an account\n", a)
			return 2
		}
		left[i] = id
	}
	if database == "" {
		fmt.Fprintln(os.Stderr, "usage: FIRESTORE_PROJECT=… FIRESTORE_DATABASE=… lyftr-api sync-restored [accounts to delete again]\nSee cloudrun/RUNBOOK.md.")
		return 2
	}
	ctx := context.Background()
	d, err := firestore.Open(ctx, project, database)
	if err == nil {
		defer d.Close()
		var n int
		if n, err = d.Restored(ctx, left); err == nil {
			fmt.Printf("Done. Deleted again: %d. Accounts whose phones will send everything they hold at their next visit: %d\n", len(left), n)
			return 0
		}
	}
	fmt.Fprintf(os.Stderr, "failed, run it again: %v\n", err)
	return 1
}
