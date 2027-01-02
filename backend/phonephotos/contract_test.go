package phonephotos_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"sync"
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/phonephotos"
	"github.com/Cawlumm/lyftr-backend/stores"
)

// eachStore runs a test against every implementation of the Store contract. people are accounts that
// exist; no other does.
var people = []int64{1, 2}

func eachStore(t *testing.T, fn func(t *testing.T, st phonephotos.Store)) {
	t.Run("sqlite", func(t *testing.T) { fn(t, openSQLite(t)) })
	if openFirestore != nil {
		t.Run("firestore", func(t *testing.T) { fn(t, openFirestore(t)) })
	}
}

// openFirestore is set in a build with the tag firestore.
var openFirestore func(t *testing.T) phonephotos.Store

// openSQLite opens a database file as the server does.
func openSQLite(t *testing.T) phonephotos.Store {
	t.Helper()
	prev, prevDB := config.C, db.DB
	config.C = &config.Config{DBPath: filepath.Join(t.TempDir(), "photos.db")}
	db.Connect()
	conn := db.DB
	t.Cleanup(func() { conn.Close(); config.C, db.DB = prev, prevDB })
	for _, uid := range people {
		if _, err := conn.Exec(`INSERT INTO users (id, email, password_hash) VALUES (?, ? || '@example.com', 'x')`, uid, uid); err != nil {
			t.Fatal(err)
		}
	}
	return stores.NewPhonePhotoStore(conn)
}

func id(n int) string { return fmt.Sprintf("%032x", n) }

func photo(n int, mark string) phonephotos.Photo {
	return phonephotos.Photo{ID: id(n), Full: []byte("full " + mark), Thumb: []byte("thumb " + mark)}
}

func TestContract(t *testing.T) {
	ctx := context.Background()
	must := func(t *testing.T, err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	put := func(t *testing.T, st phonephotos.Store, uid int64, p phonephotos.Photo, want bool) {
		t.Helper()
		added, err := st.Put(ctx, uid, p)
		must(t, err)
		if added != want {
			t.Fatalf("put %s: added = %v", p.ID, added)
		}
	}
	ids := func(t *testing.T, st phonephotos.Store, uid int64, want ...string) {
		t.Helper()
		got, err := st.IDs(ctx, uid)
		must(t, err)
		if !slices.Equal(got, want) {
			t.Fatalf("ids of %d = %v, want %v", uid, got, want)
		}
	}
	reads := func(t *testing.T, st phonephotos.Store, uid int64, n int, mark string) {
		t.Helper()
		for thumb, want := range map[bool]string{false: "full " + mark, true: "thumb " + mark} {
			got, err := st.Get(ctx, uid, id(n), thumb)
			must(t, err)
			if !bytes.Equal(got, []byte(want)) {
				t.Fatalf("get %d thumb=%v = %q, want %q", n, thumb, got, want)
			}
		}
	}
	none := func(t *testing.T, st phonephotos.Store, uid int64, photoID string) {
		t.Helper()
		for _, thumb := range []bool{false, true} {
			if _, err := st.Get(ctx, uid, photoID, thumb); !errors.Is(err, phonephotos.ErrNone) {
				t.Fatalf("get %q of %d: %v", photoID, uid, err)
			}
		}
		has, err := st.Has(ctx, uid, photoID)
		must(t, err)
		if has {
			t.Fatalf("%q of %d is there", photoID, uid)
		}
	}

	eachStore(t, func(t *testing.T, st phonephotos.Store) {
		t.Run("kept, listed and removed", func(t *testing.T) {
			ids(t, st, 1)
			none(t, st, 1, id(2))
			put(t, st, 1, photo(2, "two"), true)
			put(t, st, 1, photo(1, "one"), true)
			put(t, st, 1, photo(2, "other"), false)
			reads(t, st, 1, 2, "two")
			if has, err := st.Has(ctx, 1, id(2)); err != nil || !has {
				t.Fatal(has, err)
			}
			ids(t, st, 1, id(1), id(2))
			must(t, st.Delete(ctx, 1, id(2)))
			must(t, st.Delete(ctx, 1, id(2)))
			none(t, st, 1, id(2))
			ids(t, st, 1, id(1))
		})

		t.Run("each account its own", func(t *testing.T) {
			none(t, st, 2, id(1))
			ids(t, st, 2)
			put(t, st, 2, photo(1, "theirs"), true)
			reads(t, st, 1, 1, "one")
			reads(t, st, 2, 1, "theirs")
			must(t, st.Delete(ctx, 2, id(1)))
			reads(t, st, 1, 1, "one")
		})

		t.Run("nobody", func(t *testing.T) {
			if added, err := st.Put(ctx, 99, photo(1, "x")); added || !errors.Is(err, phonephotos.ErrNobody) {
				t.Fatal(added, err)
			}
			ids(t, st, 99)
			none(t, st, 99, id(1))
			must(t, st.Delete(ctx, 99, id(1)))
		})

		t.Run("only ids a phone makes", func(t *testing.T) {
			for _, bad := range []string{"", "..", "a/b", id(1) + "0", "0123456789ABCDEF0123456789ABCDEF"} {
				p := photo(1, "x")
				p.ID = bad
				if _, err := st.Put(ctx, 1, p); !errors.Is(err, phonephotos.ErrID) {
					t.Fatalf("put %q: %v", bad, err)
				}
				none(t, st, 1, bad)
				must(t, st.Delete(ctx, 1, bad))
			}
			ids(t, st, 1, id(1))
		})

		t.Run("full", func(t *testing.T) {
			for n := 2; n <= phonephotos.MaxPhotos-2; n++ {
				put(t, st, 1, photo(n, "x"), true)
			}
			// Puts at the same moment for the last two places.
			var wg sync.WaitGroup
			var mu sync.Mutex
			added := 0
			for n := 1000; n < 1008; n++ {
				wg.Go(func() {
					ok, err := st.Put(ctx, 1, photo(n, "late"))
					mu.Lock()
					defer mu.Unlock()
					if ok {
						added++
					} else if !errors.Is(err, phonephotos.ErrFull) {
						t.Error(err)
					}
				})
			}
			wg.Wait()
			got, err := st.IDs(ctx, 1)
			must(t, err)
			if added != 2 || len(got) != phonephotos.MaxPhotos {
				t.Fatalf("%d added, %d held", added, len(got))
			}
			put(t, st, 1, photo(1, "again"), false) // one that is there is still taken
			if _, err := st.Put(ctx, 1, photo(2000, "x")); !errors.Is(err, phonephotos.ErrFull) {
				t.Fatal(err)
			}
			put(t, st, 2, photo(2000, "x"), true)
			must(t, st.Delete(ctx, 1, id(1)))
			put(t, st, 1, photo(2000, "x"), true)
		})
	})
}
