// Package oedb is the exercise catalog: Lyftr's own list, inside the binary (BuiltIn), or an
// operator's static copy of one in open-exercise-db's format (Snapshot), a manifest and
// content-addressed files per language. It is named after the project the list began as.
//
// A catalog pass imports either into the local exercises table (stores.ExerciseStore.Materialize).
// Nothing queries a catalog live; search, filtering and ordering are answered from that table.
package oedb

import (
	"net/url"
	"strings"

	"github.com/Cawlumm/lyftr-backend/models"
)

// Image is one rendition of an exercise image. Lyftr uses the URLs of the first two, the start
// and end of the movement, and ignores variants for now.
type Image struct {
	ID          string `json:"id"`
	URL         string `json:"url"`
	Width       int    `json:"width"`
	Height      int    `json:"height"`
	ContentType string `json:"content_type"`
	License     string `json:"license"`
}

// Translation is the locale-resolved text for an exercise. oedb keeps name and
// instructions here rather than on the exercise because they vary by locale
// while the taxonomy does not.
//
// Each field reports the locale it was actually served in, because a locale that
// was asked for may be answered per field in English.
type Translation struct {
	Name                      string   `json:"name"`
	Aliases                   []string `json:"aliases"`
	Instructions              []string `json:"instructions"`
	NameLocale                string   `json:"name_locale"`
	NameMachineOrigin         bool     `json:"name_machine_origin"`
	InstructionsLocale        string   `json:"instructions_locale"`
	InstructionsMachineOrigin bool     `json:"instructions_machine_origin"`
}

// Exercise is one oedb catalog row, trimmed to the fields Lyftr reads.
type Exercise struct {
	ID               string      `json:"id"`
	Slug             string      `json:"slug"`
	SourceID         string      `json:"source_id"`
	MuscleGroup      string      `json:"muscle_group"`
	SecondaryMuscles []string    `json:"secondary_muscles"`
	Category         string      `json:"category"`
	Equipment        string      `json:"equipment"`
	Mechanic         string      `json:"mechanic"`
	Force            string      `json:"force"`
	Level            string      `json:"level"`
	Images           []Image     `json:"images"`
	Translation      Translation `json:"translation"`
	// NamesOnly marks an entry of Lyftr's own list (BuiltIn): it has no steps and no pictures to
	// give, so an import leaves those a server already holds as they are.
	NamesOnly bool `json:"-"`
}

// Name is the display name, which lives on the translation.
func (e Exercise) Name() string { return e.Translation.Name }

// Description renders the instruction steps as the single numbered block
// Lyftr's description column holds.
//
// The numbering is not decoration: every exercise seeded before oedb was stored
// in exactly this shape by seed.buildInstructions, and the UI renders the column
// as preformatted text. Joining with blank lines instead would make the same
// exercise look different depending on whether its row predates the migration.
func (e Exercise) Description() string {
	return models.StepsToText(e.Steps())
}

// Steps is the instruction list as stored: trimmed, empty steps dropped, never nil.
func (e Exercise) Steps() []string { return models.CleanSteps(e.Translation.Instructions) }

// ImageURL returns an absolute URL for the first image, the start of the movement, or ""
// when there is none.
func (e Exercise) ImageURL(baseURL string) string { return e.imageAt(0, baseURL) }

// ImageEndURL is ImageURL for the second image, the end of the movement.
func (e Exercise) ImageEndURL(baseURL string) string { return e.imageAt(1, baseURL) }

// imageAt: an absolute http(s) URL is kept as published; a relative one (a mirror may publish
// those) is resolved against baseURL, the snapshot base it was read from: "images/x.jpg" lands
// beside the manifest, and a root-relative "/v1/images/x.jpg" on the base's host.
func (e Exercise) imageAt(i int, baseURL string) string {
	if len(e.Images) <= i {
		return ""
	}
	u := e.Images[i].URL
	if u == "" || strings.HasPrefix(u, "http://") || strings.HasPrefix(u, "https://") {
		return u
	}
	base, err := url.Parse(strings.TrimRight(baseURL, "/") + "/")
	if err != nil {
		return u
	}
	ref, err := url.Parse(u)
	if err != nil {
		return u
	}
	return base.ResolveReference(ref).String()
}
