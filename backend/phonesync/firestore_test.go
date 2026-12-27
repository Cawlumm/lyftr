//go:build firestore

package phonesync_test

import (
	"testing"

	"github.com/Cawlumm/lyftr-backend/firestore"
	"github.com/Cawlumm/lyftr-backend/firestore/firestoretest"
	"github.com/Cawlumm/lyftr-backend/phonesync"
)

func init() {
	openFirestore = func(t *testing.T) phonesync.Store {
		return firestore.Sync{DB: firestoretest.Open(t, people...)}
	}
}
