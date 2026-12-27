//go:build !firestore

package main

import (
	"context"
	"log"
)

func startFirestore(context.Context) backend {
	log.Fatal("FIRESTORE_PROJECT is set, but this program was built without Firestore (TAGS=firestore sh build.sh)")
	return backend{}
}
