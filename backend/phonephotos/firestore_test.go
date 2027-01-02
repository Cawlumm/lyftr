//go:build firestore

package phonephotos_test

import (
	"testing"

	"github.com/Cawlumm/lyftr-backend/firestore"
	"github.com/Cawlumm/lyftr-backend/firestore/firestoretest"
	"github.com/Cawlumm/lyftr-backend/phonephotos"
)

func init() {
	openFirestore = func(t *testing.T) phonephotos.Store {
		return firestore.Photos{DB: firestoretest.Open(t, people...)}
	}
}
