//go:build firestore

package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"io"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/firestore"
	"github.com/Cawlumm/lyftr-backend/phonephotos"
	"github.com/Cawlumm/lyftr-backend/phonesync"
)

// hosted is a database of the emulator that the commands are pointed at.
func hosted(t *testing.T) *firestore.DB {
	t.Helper()
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("NOT TESTED: FIRESTORE_EMULATOR_HOST is not set")
	}
	t.Setenv("FIRESTORE_PROJECT", "test-"+strings.ToLower(rand.Text()))
	t.Setenv("FIRESTORE_DATABASE", "(default)")
	t.Setenv("ACCOUNT_LOGIN", "firebase")
	return openHosted(t)
}

func openHosted(t *testing.T) *firestore.DB {
	t.Helper()
	d, err := firestore.Open(context.Background(), os.Getenv("FIRESTORE_PROJECT"), "(default)")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { d.Close() })
	return d
}

// command runs the program with these arguments as main does.
func command(t *testing.T, stdin string, args ...string) (code int, printed string) {
	t.Helper()
	withStdin(t, stdin)
	var sink bytes.Buffer
	log.SetOutput(&sink)
	out, errs := os.Stdout, os.Stderr
	r, w, _ := os.Pipe()
	os.Stdout, os.Stderr = w, w
	said := make(chan string)
	go func() { b, _ := io.ReadAll(r); said <- string(b) }()
	code = dispatchSubcommand(append([]string{"lyftr-api"}, args...))
	w.Close()
	os.Stdout, os.Stderr = out, errs
	log.SetOutput(os.Stderr)
	return code, <-said
}

// oneEntry is what a phone sends that has one weigh-in, which says whose it is.
func oneEntry(id int64) phonesync.Visit {
	return phonesync.Visit{Push: "p", Docs: []json.RawMessage{json.RawMessage(
		`{"uid":"0198c0de-0000-7000-8000-000000000001","kind":"weight","edited_at":"2026-01-31T09:00:00.000Z","v":1,"body":{"notes":"of ` + strconv.FormatInt(id, 10) + `"}}`)}}
}

// The two things people may ask of us by mail: their data, and that it goes.
func TestTheHostedServiceAnswersWhoCannotGetIn(t *testing.T) {
	ctx, d := context.Background(), hosted(t)
	a := firestore.Accounts{DB: d}
	who := []accounts.Identity{{Provider: "password", Subject: "g1", Email: "Ann@example.com"}, {Provider: "apple", Subject: "g2", Email: "relay@example.com"}}
	ann, err := a.Create(ctx, "Ann@example.com", accounts.NoPassword(), nil, who...)
	if err != nil {
		t.Fatal(err)
	}
	bob, err := a.Create(ctx, "bob@example.com", accounts.NoPassword(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []int64{ann.ID, bob.ID} {
		if _, err := phonesync.NewServer(firestore.Sync{DB: d}).Visit(ctx, id, oneEntry(id)); err != nil {
			t.Fatal(err)
		}
	}
	if err := a.KeepSession(ctx, "jti", "", ann.ID, time.Now(), time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	export := func(email string) map[string]any {
		t.Helper()
		file := filepath.Join(t.TempDir(), "ann.json")
		if code, said := command(t, "", "export", "--email", email, "--out", file); code != 0 {
			t.Fatal(code, said)
		}
		b, _ := os.ReadFile(file)
		var got map[string]any
		if err := json.Unmarshal(b, &got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	if got := export("ann@example.com"); got["shop_id"] != nil {
		t.Fatal("an export made a shop id")
	}
	shopID, err := a.ShopID(ctx, ann.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := (firestore.Photos{DB: a.DB}).Put(ctx, ann.ID, phonephotos.Photo{ID: strings.Repeat("a", 32), Full: []byte("full"), Thumb: []byte("thumb")}); err != nil {
		t.Fatal(err)
	}
	// However the letters of the address are written: one address is one account here.
	got := export("ANN@example.com")
	docs, _ := json.Marshal(got["phone_documents"])
	if got["shop_id"] != shopID || got["account"].(map[string]any)["email"] != "Ann@example.com" || len(got["linked_sign_ins"].([]any)) != 2 || !strings.Contains(string(docs), "of "+strconv.FormatInt(ann.ID, 10)) || strings.Contains(string(docs), "of "+strconv.FormatInt(bob.ID, 10)) || len(got["phone_photos"].([]any)) != 1 {
		t.Fatal(got)
	}

	there := func(id int64) bool { _, err := a.ByID(ctx, id); return err == nil }
	for name, c := range map[string]struct {
		login, stdin string
		args         []string
		code         int
		says         string
	}{
		"a look":                    {"firebase", "Ann@example.com\n", []string{"--dry-run", "ann@example.com"}, 0, nothingDeleted},
		"another address typed":     {"firebase", "bob@example.com\n", []string{"ann@example.com"}, 1, "does not match"},
		"other letters typed":       {"firebase", "ann@example.com\n", []string{"ann@example.com"}, 1, "does not match"},
		"nothing typed":             {"firebase", "", []string{"ann@example.com"}, 1, "no confirmation"},
		"nobody's address":          {"firebase", "x@example.com\n", []string{"x@example.com"}, 1, "no account found"},
		"the login is not said":     {"", "Ann@example.com\n", []string{"ann@example.com"}, 2, "ACCOUNT_LOGIN"},
		"the login is another one":  {"own", "Ann@example.com\n", []string{"ann@example.com"}, 2, "ACCOUNT_LOGIN=firebase"},
		"a look with another login": {"own", "", []string{"--dry-run", "ann@example.com"}, 2, "Nothing was deleted"},
	} {
		t.Setenv("ACCOUNT_LOGIN", c.login)
		code, said := command(t, c.stdin, append([]string{"delete-account"}, c.args...)...)
		if code != c.code || !strings.Contains(said, c.says) || !there(ann.ID) {
			t.Error(name, code, said)
		}
		if name == "a look" {
			for _, w := range []string{"Database: (default) in project test-", "Ann@example.com", strconv.FormatInt(ann.ID, 10), shopID, "2 [apple password]", "phone photos     1", "Apple is not told"} {
				if !strings.Contains(said, w) {
					t.Error("a look does not show", w, said)
				}
			}
		}
	}
	t.Setenv("ACCOUNT_LOGIN", "firebase")
	t.Setenv("FIRESTORE_DATABASE", "")
	if code, said := command(t, "Ann@example.com\n", "delete-account", "ann@example.com"); code != 2 || !there(ann.ID) {
		t.Fatal("without the name of the database:", code, said)
	}
	t.Setenv("FIRESTORE_DATABASE", "(default)")

	if code, said := command(t, "Ann@example.com\n", "delete-account", "ann@example.com"); code != 0 || !strings.Contains(said, "Deleted account "+strconv.FormatInt(ann.ID, 10)) {
		t.Fatal(code, said)
	}
	if there(ann.ID) || !there(bob.ID) {
		t.Fatal("the wrong one went")
	}
	if r, err := a.Rotate(ctx, "jti", ann.ID, time.Now()); err != nil || r != accounts.RotateUnknown {
		t.Fatal("still signed in:", r, err)
	}
	if code, said := command(t, "", "export", "--email", "ann@example.com"); code != 1 || !strings.Contains(said, "no account found") {
		t.Fatal(code, said)
	}

	// The server, which may ask Google and the payment company, does the rest when it starts.
	server := firestore.Accounts{DB: openHosted(t)}
	var users, customers []string
	server.OnDelete(func(_ context.Context, i accounts.Identity) error { users = append(users, i.Subject); return nil })
	server.OnForgetCustomer(func(_ context.Context, id string) error { customers = append(customers, id); return nil })
	for range 2 {
		if err := server.FinishDeletes(ctx); err != nil {
			t.Fatal(err)
		}
	}
	slices.Sort(users)
	if !slices.Equal(users, []string{"g1", "g2"}) || !slices.Equal(customers, []string{shopID}) {
		t.Fatal("the server was left", users, customers)
	}
}

func TestTheOtherCommandsStayOnSQLite(t *testing.T) {
	t.Setenv("FIRESTORE_PROJECT", "test")
	if code, said := command(t, "", "reset-password", "ann@example.com"); code != 2 || !strings.Contains(said, "works on SQLite") {
		t.Fatal(code, said)
	}
}
