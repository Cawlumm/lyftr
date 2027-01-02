package stores_test

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/stores"
)

// What is owed to the payment company outlives the server that could not pay it, and is the shop_id,
// its three dates and nothing else. A command that deletes an account notes it too.
func TestCustomerToForgetSurvivesARestart(t *testing.T) {
	prev, prevDB := config.C, db.DB
	config.C = &config.Config{DBPath: filepath.Join(t.TempDir(), "lyftr.db")}
	t.Cleanup(func() { config.C, db.DB = prev, prevDB })
	ctx := context.Background()

	db.Connect()
	s := stores.New(db.DB)
	u, err := s.Accounts.Create(ctx, "one@example.com", "hash", nil)
	if err != nil {
		t.Fatal(err)
	}
	shopID, err := s.Accounts.ShopID(ctx, u.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.User.Delete(u.ID); err != nil { // as `delete-account` does
		t.Fatal(err)
	}
	db.DB.Close()

	db.Connect()
	defer db.DB.Close()
	var cols int
	if err := db.DB.QueryRow(`SELECT COUNT(*) FROM pragma_table_info('gone_customers')`).Scan(&cols); err != nil || cols != 4 {
		t.Fatalf("columns %d %v", cols, err)
	}
	again := stores.New(db.DB).Accounts
	var got []string
	again.OnForgetCustomer(func(_ context.Context, id string) error { got = append(got, id); return nil })
	if err := errors.Join(again.FinishDeletes(ctx), again.FinishDeletes(ctx)); err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0] != shopID {
		t.Fatalf("forgot %q, want %q", got, shopID)
	}
}
