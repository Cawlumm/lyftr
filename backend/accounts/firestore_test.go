//go:build firestore

package accounts_test

import (
	"testing"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/firestore"
	"github.com/Cawlumm/lyftr-backend/firestore/firestoretest"
)

func init() {
	openFirestore = func(t *testing.T) accounts.Store {
		return firestore.Accounts{DB: firestoretest.Open(t)}
	}
}
