//go:build firestore

package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"slices"
	"strconv"
	"time"

	"github.com/Cawlumm/lyftr-backend/accounts"
	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/firestore"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/phonesync"
	"github.com/Cawlumm/lyftr-backend/stores"
)

// firestoreCommands are the subcommands that work with FIRESTORE_PROJECT set. They run on the machine of
// the project's owner, signed in with "gcloud auth application-default login" (cloudrun/RUNBOOK.md).
var firestoreCommands = map[string]func(args []string) int{
	"delete-account": deleteFirestore,
	"export":         exportFirestore,
	"sync-restored":  restoredFirestore,
}

func startFirestore(ctx context.Context) backend {
	d, err := firestore.Open(ctx, config.C.FirestoreProject, config.C.FirestoreDatabase)
	if err != nil {
		log.Fatalf("firestore: %v", err)
	}
	accounts := firestore.Accounts{DB: d}
	h := controllers.NewPhones(accounts, firestore.Sync{DB: d}, firestore.Photos{DB: d})
	done := make(chan struct{})
	go func() {
		defer close(done)
		finishDeletes(ctx, accounts)
	}()
	return backend{h, done, d.Close}
}

// restoredFirestore is sync-restored on Firestore. It names the database it works on and never takes the
// usual one unasked, because a restore makes a new one beside it.
func restoredFirestore(args []string) int {
	project, database := os.Getenv("FIRESTORE_PROJECT"), os.Getenv("FIRESTORE_DATABASE")
	left := make([]int64, len(args))
	for i, a := range args {
		id, err := strconv.ParseInt(a, 10, 64)
		if err != nil || id < 1 {
			fmt.Fprintf(os.Stderr, "%q is not the number of an account\n", a)
			return 2
		}
		left[i] = id
	}
	if database == "" {
		fmt.Fprintln(os.Stderr, "usage: FIRESTORE_PROJECT=… FIRESTORE_DATABASE=… lyftr-api sync-restored [accounts to delete again]\nSee cloudrun/RUNBOOK.md.")
		return 2
	}
	ctx := context.Background()
	d, err := firestore.Open(ctx, project, database)
	if err == nil {
		defer d.Close()
		var n int
		if n, err = d.Restored(ctx, left); err == nil {
			fmt.Printf("Done. Deleted again: %d. Accounts whose phones will send everything they hold at their next visit: %d\n", len(left), n)
			return 0
		}
	}
	fmt.Fprintf(os.Stderr, "failed, run it again: %v\n", err)
	return 1
}

// hostedAccount finds the account with an address and hands it to fn, whose exit code it returns.
// Its first line to w names the database that is read.
func hostedAccount(w io.Writer, email string, fn func(context.Context, *firestore.DB, models.User) int) int {
	project, database := os.Getenv("FIRESTORE_PROJECT"), os.Getenv("FIRESTORE_DATABASE")
	if database == "" { // after a restore the usual one is the wrong one
		fmt.Fprintln(os.Stderr, "FIRESTORE_DATABASE is not set: name the database the server uses, usually '(default)'. See cloudrun/RUNBOOK.md.")
		return 2
	}
	ctx := context.Background()
	d, err := firestore.Open(ctx, project, database)
	if err != nil {
		fmt.Fprintf(os.Stderr, "cannot open the database: %v\n", err)
		return 1
	}
	defer d.Close()
	fmt.Fprintf(w, "Database: %s in project %s (Firestore)\n", database, project)
	u, err := firestore.Accounts{DB: d}.ByEmail(ctx, email)
	if errors.Is(err, accounts.ErrNone) {
		fmt.Fprintf(os.Stderr, "no account found for %s\n", email)
		return 1
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "lookup failed: %v\n", err)
		return 1
	}
	return fn(ctx, d, u)
}

// exportFirestore is export on Firestore: the file that GET /export gives there, without its daily limit.
func exportFirestore(args []string) int {
	email, format, out, ok := exportArgs(args)
	if !ok {
		return 2
	}
	if format != "json" {
		fmt.Fprintln(os.Stderr, "only --format json here: the server holds no table of workouts, only what the phones sent")
		return 2
	}
	return hostedAccount(os.Stderr, email, func(ctx context.Context, d *firestore.DB, u models.User) int {
		return writeExport(out, func(w io.Writer) error {
			meta := stores.ExportMeta{AppVersion: config.Version(), Now: time.Now()}
			if err := meta.About(ctx, firestore.Accounts{DB: d}, u.ID); err != nil {
				return err
			}
			return stores.WritePhonesJSON(ctx, w, u.ID, phonesync.NewServer(firestore.Sync{DB: d}), firestore.Photos{DB: d}, meta)
		})
	})
}

// deleteFirestore is delete-account on Firestore, through the Delete that the app's own request ends in.
//
// The user at Google and the customer at the payment company are left to the server, as after a deletion
// of the app's that could not reach them: only the server may delete the one, and only it has the key of
// the other. Both are noted in the same step, and the server does them when it starts and every hour.
func deleteFirestore(args []string) int {
	email, dryRun, ok := deleteArgs(args)
	if !ok {
		return 2
	}
	// Without it users at Google would be left behind for good, and nothing would say so.
	login := os.Getenv("ACCOUNT_LOGIN")
	if login != config.LoginOwn && login != config.LoginFirebase {
		fmt.Fprintln(os.Stderr, "ACCOUNT_LOGIN must be what the server has, own or firebase. See cloudrun/RUNBOOK.md.")
		return 2
	}
	return hostedAccount(os.Stdout, email, func(ctx context.Context, d *firestore.DB, u models.User) int {
		a := firestore.Accounts{DB: d}
		held, err := a.Held(ctx, u.ID)
		var about stores.ExportMeta
		if err == nil {
			err = about.About(ctx, a, u.ID)
		}
		if err != nil {
			fmt.Fprintf(os.Stderr, "could not read what the account holds: %v\n", err)
			return 1
		}
		var names []string
		for _, i := range about.Identities {
			names = append(names, i.Provider)
		}
		// An Apple or Google sign-in looks the same whoever checks it. With the wrong word here its user at
		// Google would stay for good, so an account with one is not deleted on somebody's word alone.
		if login == config.LoginOwn && len(names) > 0 {
			fmt.Fprintf(os.Stderr, "This account signs in with %v. On a server with ACCOUNT_LOGIN=firebase each of these is a user at Google, "+
				"which would be left there. Look up what the server has (cloudrun/RUNBOOK.md). If it is own, only the app can delete this account. Nothing was deleted.\n", names)
			return 2
		}

		fmt.Printf("This deletes %s:\n", u.Email)
		fmt.Printf("  %-16s %d, made on %s\n", "account number", u.ID, u.CreatedAt.UTC().Format(time.DateOnly))
		fmt.Printf("  %-16s %d (%d KB)\n", "phone entries", held.Documents, (held.Bytes+1023)/1024)
		fmt.Printf("  %-16s %d\n", "phone photos", held.Photos)
		fmt.Printf("  %-16s %d\n", "sign-ins kept", held.Sessions)
		if login == config.LoginFirebase {
			fmt.Printf("  %-16s %d %v\n", "users at Google", len(names), names)
		}
		if about.ShopID == "" {
			fmt.Printf("  %-16s none\n", "payment customer")
		} else {
			fmt.Printf("  %-16s %s\n", "payment customer", about.ShopID)
		}
		fmt.Println("The account, its entries and its sign-ins go now. The users at Google and the payment customer are")
		fmt.Println("deleted by the server: when it next starts, or once an hour while it is being used.")
		fmt.Println("Not touched: what is on the person's phone, and a subscription, which only they can cancel at Apple.")
		if slices.Contains(names, "apple") {
			fmt.Println("Apple is not told: the person takes Lyftr away under Sign in with Apple in their Apple Account.")
		}
		fmt.Println("This cannot be undone.")
		if dryRun {
			fmt.Println(nothingDeleted)
			return 0
		}
		if !confirmed(u.Email) {
			return 1
		}

		// The customer is noted without a word here; the users at Google only where somebody is to be told.
		if login == config.LoginFirebase {
			a.OnDelete(func(context.Context, accounts.Identity) error { return accounts.ErrLater })
		}
		if err := a.Delete(ctx, u.ID); err != nil {
			fmt.Fprintf(os.Stderr, "the deletion stopped, and the server will finish what was begun: %v\nRun this again to see whether the account is still there.\n", err)
			return 1
		}
		fmt.Printf("Deleted account %d. Note the number and the day: a database put back from an older copy must delete it again.\n", u.ID)
		return 0
	})
}
