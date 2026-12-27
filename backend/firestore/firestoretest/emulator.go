//go:build firestore

// Package firestoretest opens the Firestore emulator for the contract tests.
package firestoretest

import (
	"context"
	"crypto/rand"
	"os"
	"strconv"
	"strings"
	"testing"

	fs "cloud.google.com/go/firestore"
	"github.com/Cawlumm/lyftr-backend/firestore"
)

// Open is an empty database of the emulator with accounts under the given ids. Without an emulator the
// test is skipped, and says so.
func Open(t testing.TB, people ...int64) *firestore.DB {
	t.Helper()
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("NOT TESTED: FIRESTORE_EMULATOR_HOST is not set")
	}
	ctx, project := context.Background(), "test-"+strings.ToLower(rand.Text()) // the emulator gives every project its own
	c, err := fs.NewClient(ctx, project)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	for _, id := range people {
		if _, err := c.Collection("people").Doc(strconv.FormatInt(id, 10)).Set(ctx, map[string]any{"version": 1}); err != nil {
			t.Fatal(err)
		}
	}
	d, err := firestore.Open(ctx, project, "(default)")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { d.Close() })
	return d
}
