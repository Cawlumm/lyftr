package oedb

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
)

// builtInJSON is the list the phone app carries too. apps/app/scripts/build-exercises.mjs writes
// both files; TestBuiltIn_IsTheAppsList holds them to each other.
//
//go:embed exercises.json
var builtInJSON []byte

// BuiltInSource is what a catalog pass from the built-in list records as its source.
const BuiltInSource = "built-in"

// FormerNames are the catalog's names for exercises the built-in list calls something else, by
// slug. A database from before exercises had ids knows its rows by these.
var FormerNames = map[string]string{
	"bosu-ball-cable-crunch-with-side-bends": "Bosu Ball Cable Crunch With Side Bends",
	"stairmaster":                            "Stairmaster",
	"prowler-sprint":                         "Prowler Sprint",
	"battling-ropes":                         "Battling Ropes",
}

// BuiltIn is the exercise list inside the binary: names in English and Spanish, muscles, gear and
// kind. No steps and no pictures, whose rights are not settled.
type BuiltIn struct{}

// Load is Snapshot.Load for the built-in list. It asks nothing of the network.
func (BuiltIn) Load(_ context.Context, accept func(Manifest) error) (*LoadedSnapshot, error) {
	sum := sha256.Sum256(builtInJSON)
	out := &LoadedSnapshot{
		URL:     BuiltInSource,
		Source:  BuiltInSource + ":" + hex.EncodeToString(sum[:]),
		Locales: []string{"en", "es"},
		BuiltIn: true,
	}
	if accept != nil {
		if err := accept(Manifest{Source: out.Source, BuiltIn: true}); errors.Is(err, ErrSnapshotUnchanged) {
			out.Unchanged = true
			return out, nil
		} else if err != nil {
			return nil, err
		}
	}
	var doc struct {
		Exercises []struct {
			Exercise
			NameEN string `json:"name"`
			NameES string `json:"name_es"`
			Hidden bool   `json:"hidden"`
		} `json:"exercises"`
	}
	if err := json.Unmarshal(builtInJSON, &doc); err != nil {
		return nil, fmt.Errorf("built-in exercises: %w", err)
	}
	out.Exercises = map[string][]Exercise{}
	for _, d := range doc.Exercises {
		if d.Hidden {
			out.Hidden = append(out.Hidden, d.ID)
			continue
		}
		e := d.Exercise
		e.NamesOnly = true
		e.Translation = Translation{Name: d.NameEN, NameLocale: "en"}
		out.Exercises["en"] = append(out.Exercises["en"], e)
		e.Translation = Translation{Name: d.NameES, NameLocale: "es"}
		out.Exercises["es"] = append(out.Exercises["es"], e)
	}
	if err := checkIDs(out.Exercises); err != nil {
		return nil, err
	}
	return out, nil
}
