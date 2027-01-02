package main

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/stores"
)

const deleteUsage = `usage: lyftr-api delete-account [--dry-run] <email>

Deletes an account and everything in it, after showing what that is and asking you
to type the address again. With --dry-run it only shows it.

The address must match the stored one exactly, letter case included.

Run it against the container holding your data volume:

  docker compose exec backend ./lyftr-api delete-account you@example.com

For the hosted service see cloudrun/RUNBOOK.md, "When somebody asks for their data".
`

// runDeleteAccount is the operator's way to remove an account, chiefly the unwanted one of
// two that differ only in letter case, so the case-insensitive email index can be created.
//
// The lookup is exact: a destructive command must not resolve by folding case, so a
// near-miss lists the stored spellings and deletes nothing. The confirmation is the address
// typed back, read from stdin and never taken as a flag (the GitHub and Heroku
// type-the-name pattern; Nextcloud's `occ user:delete` and Gitea's `admin user delete` ask
// nothing). There is no --yes: piping the exact address is the unattended path, and the
// address is not a secret.
//
// Returns the process exit code.
func runDeleteAccount(args []string) int {
	email, dryRun, ok := deleteArgs(args)
	if !ok {
		return 2
	}

	if !openSQLite(os.Stdout) {
		return 1
	}
	s := stores.New(db.DB)
	s.Photos.SetDir(filepath.Join(filepath.Dir(config.C.DBPath), "exercise-photos"))
	if config.C.UsesFirebase() {
		s.User.HoldGoneIdentities() // the server removes them at Google within the hour
	}
	u, spellings, err := s.User.GetByExactEmail(email)
	switch {
	case errors.Is(err, stores.ErrNoSuchUser):
		fmt.Fprintf(os.Stderr, "no account found for %s\n", email)
		return 1
	case errors.Is(err, stores.ErrInexactEmail):
		fmt.Fprintf(os.Stderr, "no account is spelled exactly %s; these differ only in letter case:\n", email)
		for _, sp := range spellings {
			fmt.Fprintf(os.Stderr, "  %s\n", sp)
		}
		fmt.Fprintln(os.Stderr, "Nothing was deleted. Run it again with the exact spelling of the one to delete.")
		return 1
	case err != nil:
		fmt.Fprintf(os.Stderr, "lookup failed: %v\n", err)
		return 1
	}

	d, err := s.User.CountData(u.ID)
	if err != nil {
		fmt.Fprintf(os.Stderr, "could not count the account's data: %v\n", err)
		return 1
	}
	fmt.Printf("This deletes %s and its settings, along with:\n", u.Email)
	fmt.Printf("  %-16s %d\n", "workouts", d.Workouts)
	fmt.Printf("  %-16s %d\n", "workout sets", d.Sets)
	fmt.Printf("  %-16s %d\n", "food logs", d.FoodLogs)
	fmt.Printf("  %-16s %d\n", "weight logs", d.WeightLogs)
	fmt.Printf("  %-16s %d\n", "programs", d.Programs)
	fmt.Printf("  %-16s %d\n", "saved foods", d.SavedFoods)
	fmt.Printf("  %-16s %d\n", "own foods", d.OwnFoods)
	fmt.Printf("  %-16s %d\n", "active sessions", d.ActiveSessions)
	fmt.Printf("  %-16s %d\n", "custom exercises", d.CustomExercises)
	fmt.Printf("  %-16s %d\n", "phone changes", d.SyncParcels)
	fmt.Printf("  %-16s %d\n", "Pro documents", d.Kept)
	fmt.Printf("  %-16s %d\n", "phone photos", d.PhonePhotos)
	fmt.Println("This cannot be undone. Catalog exercises are shared and are not affected.")

	if n, err := s.User.Count(); err == nil && n == 1 {
		switch config.C.Registration {
		case config.RegistrationFirstUser:
			fmt.Println("This is the only account. With REGISTRATION=first-user, whoever registers next becomes the owner.")
		case config.RegistrationClosed:
			fmt.Println("This is the only account. With REGISTRATION=closed, nobody will be able to sign in or register.")
		default:
			fmt.Println("This is the only account on this server.")
		}
	}

	if dryRun {
		fmt.Println(nothingDeleted)
		return 0
	}
	if !confirmed(u.Email) {
		return 1
	}

	if err := s.User.Delete(u.ID); err != nil {
		fmt.Fprintf(os.Stderr, "delete failed: %v\n", err)
		return 1
	}
	fmt.Printf("Deleted %s and everything it held.\n", u.Email)
	return 0
}

// openSQLite connects to the database there is and says to w which one that is. Never to a new one: every
// address would be nobody's in it.
func openSQLite(w io.Writer) bool {
	config.Load()
	path := config.C.DBPath
	if full, err := filepath.Abs(path); err == nil {
		path = full
	}
	if _, err := os.Stat(path); err != nil {
		fmt.Fprintf(os.Stderr, "there is no database at %s (DB_PATH)\n", path)
		return false
	}
	db.Connect()
	fmt.Fprintf(w, "Database: %s (SQLite)\n", path)
	return true
}

const nothingDeleted = "This was only a look (--dry-run). Nothing was deleted."

// deleteArgs reads the arguments of delete-account, and prints how it is used where they are wrong.
func deleteArgs(args []string) (email string, dryRun, ok bool) {
	if len(args) > 0 && args[0] == "--dry-run" {
		dryRun, args = true, args[1:]
	}
	if len(args) != 1 || strings.HasPrefix(args[0], "-") || strings.TrimSpace(args[0]) == "" {
		fmt.Fprint(os.Stderr, deleteUsage)
		return "", false, false
	}
	return strings.TrimSpace(args[0]), dryRun, true
}

// confirmed asks for the address to be typed again.
func confirmed(address string) bool {
	fmt.Printf("Type %s to confirm: ", address)
	line, err := bufio.NewReader(os.Stdin).ReadString('\n')
	if err != nil && (!errors.Is(err, io.EOF) || line == "") {
		fmt.Fprintln(os.Stderr, "\nno confirmation on stdin (run with -it for a prompt). Nothing was deleted.")
		return false
	}
	if strings.TrimRight(line, "\r\n") != address {
		fmt.Fprintln(os.Stderr, "\nThat does not match. Nothing was deleted.")
		return false
	}
	return true
}
