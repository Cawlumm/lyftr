package oedb

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"os"
	"strings"
	"testing"
)

// One list, two places it has to lie: the Docker build sees only backend/, the phone's only apps/app.
func TestBuiltIn_IsTheAppsList(t *testing.T) {
	app, err := os.ReadFile("../../apps/app/assets/exercises.json")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(app, builtInJSON) {
		t.Fatal("backend/oedb/exercises.json is not apps/app/assets/exercises.json; run node apps/app/scripts/build-exercises.mjs")
	}
}

// The ids, slugs and names every server holds from the published catalog.
func TestBuiltIn_IsTheCatalogServersHold(t *testing.T) {
	got, err := BuiltIn{}.Load(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	en, es := got.Exercises["en"], got.Exercises["es"]
	if len(en) < 873 || len(es) != len(en) {
		t.Fatalf("%d in English, %d in Spanish", len(en), len(es))
	}
	names := map[string]string{}
	for i, e := range en {
		names[e.Slug] = e.Name()
		if !e.NamesOnly || len(e.Steps()) > 0 || len(e.Images) > 0 {
			t.Errorf("%s carries more than names", e.Slug)
		}
		if es[i].ID != e.ID || es[i].Name() == "" || es[i].Translation.NameLocale != "es" {
			t.Errorf("%s: Spanish entry %+v", e.Slug, es[i])
		}
	}
	f, err := os.Open("../stores/testdata/oedb_catalog.tsv")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	renamed := 0
	for sc := bufio.NewScanner(f); sc.Scan(); {
		row := strings.Split(sc.Text(), "\t")
		slug, was := row[0], row[3]
		switch name, ok := names[slug]; {
		case !ok:
			t.Errorf("%s is not in the built-in list", slug)
		case name != was:
			renamed++
			if FormerNames[slug] != was {
				t.Errorf("%s was %q and is %q: FormerNames has to say so", slug, was, name)
			}
		}
	}
	if renamed != len(FormerNames) {
		t.Errorf("%d renamed, FormerNames has %d", renamed, len(FormerNames))
	}
}

func TestBuiltIn_Unchanged(t *testing.T) {
	var seen Manifest
	got, err := BuiltIn{}.Load(context.Background(), func(m Manifest) error { seen = m; return ErrSnapshotUnchanged })
	if err != nil || !got.Unchanged || got.Exercises != nil || !seen.BuiltIn || !strings.HasPrefix(seen.Source, BuiltInSource+":") {
		t.Errorf("got %+v, %v after %+v", got, err, seen)
	}
	if _, err := (BuiltIn{}).Load(context.Background(), func(Manifest) error { return errors.New("no") }); err == nil {
		t.Error("a refused list loaded")
	}
}
