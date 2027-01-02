//go:build !firestore

package main

import (
	"context"
	"fmt"
	"log"
	"os"
)

const withoutFirestore = "FIRESTORE_PROJECT is set, but this program was built without Firestore (TAGS=firestore sh build.sh)"

var firestoreCommands = map[string]func(args []string) int{
	"delete-account": needsFirestore,
	"export":         needsFirestore,
	"sync-restored":  needsFirestore,
}

func needsFirestore([]string) int {
	fmt.Fprintln(os.Stderr, withoutFirestore)
	return 2
}

func startFirestore(context.Context) backend {
	log.Fatal(withoutFirestore)
	return backend{}
}
