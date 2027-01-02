package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/stores"
)

const exportUsage = `usage: lyftr-api export --email <address> [--format json|csv] [--out <file>]

Writes one account's data, the same file the app's Settings > Import & export gives.

  --format json   the whole account (default)
  --format csv    workouts only, one row per set
  --out <file>    write here instead of standard output; an existing file is not overwritten

Run it against the container holding your data volume:

  docker compose exec backend ./lyftr-api export --email you@example.com --format json > lyftr.json

For the hosted service see cloudrun/RUNBOOK.md, "When somebody asks for their data".
`

// runExport is the operator's way to take one account's data out without its password,
// through the same store code the HTTP route uses. Returns the process exit code.
func runExport(args []string) int {
	email, format, out, ok := exportArgs(args)
	if !ok {
		return 2
	}

	if !openSQLite(os.Stderr) {
		return 1
	}
	s := stores.New(db.DB)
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
		return 1
	case err != nil:
		fmt.Fprintf(os.Stderr, "lookup failed: %v\n", err)
		return 1
	}
	return writeExport(out, func(w io.Writer) error {
		if format == "csv" {
			return s.Export.WriteWorkoutsCSV(w, u.ID)
		}
		meta := stores.ExportMeta{AppVersion: config.Version(), Now: time.Now()}
		if err := meta.About(context.Background(), s.Accounts, u.ID); err != nil {
			return err
		}
		return s.Export.WriteJSON(w, u.ID, meta)
	})
}

// exportArgs reads the arguments of export, and prints how it is used where they are wrong.
func exportArgs(args []string) (email, format, out string, ok bool) {
	fs := flag.NewFlagSet("export", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	fs.StringVar(&email, "email", "", "")
	fs.StringVar(&format, "format", "json", "")
	fs.StringVar(&out, "out", "", "")
	if err := fs.Parse(args); err != nil || fs.NArg() != 0 || email == "" || (format != "json" && format != "csv") {
		fmt.Fprint(os.Stderr, exportUsage)
		return "", "", "", false
	}
	return email, format, out, true
}

// writeExport has write fill the file out, "" for standard output, and returns the exit code.
func writeExport(out string, write func(io.Writer) error) int {
	var w io.Writer = os.Stdout
	var file *os.File
	if out != "" {
		f, err := os.OpenFile(out, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
		if err != nil {
			if errors.Is(err, os.ErrExist) {
				fmt.Fprintf(os.Stderr, "%s already exists; choose another name\n", out)
			} else {
				fmt.Fprintf(os.Stderr, "could not create %s: %v\n", out, err)
			}
			return 1
		}
		file = f
		w = f
	}

	err := write(w)
	if file != nil {
		if cerr := file.Close(); err == nil {
			err = cerr
		}
	}
	if err != nil {
		// A half-written file would pass for a whole export.
		if file != nil {
			_ = os.Remove(out)
		}
		fmt.Fprintf(os.Stderr, "export failed: %v\n", err)
		return 1
	}
	if out != "" {
		fmt.Fprintf(os.Stderr, "wrote %s\n", out)
	}
	return 0
}
