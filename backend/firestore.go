//go:build firestore

package main

import (
	"context"
	"log"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/firestore"
)

func startFirestore(ctx context.Context) backend {
	d, err := firestore.Open(ctx, config.C.FirestoreProject)
	if err != nil {
		log.Fatalf("firestore: %v", err)
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		again := time.NewTicker(time.Hour)
		defer again.Stop()
		for {
			if err := d.FinishDeletes(ctx); err != nil && ctx.Err() == nil {
				log.Printf("finishing deletions: %v", err)
			}
			select {
			case <-again.C:
			case <-ctx.Done():
				return
			}
		}
	}()
	return backend{controllers.NewPhones(firestore.Accounts{DB: d}, firestore.Sync{DB: d}), done, d.Close}
}
