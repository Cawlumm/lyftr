package stores

import (
	"strings"
	"time"
	"unicode"

	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/utils"
)

// SettingsError is a settings field that breaks a rule the request tags cannot say.
type SettingsError struct {
	Code   utils.Code
	Params map[string]any
}

func (e *SettingsError) Error() string { return e.Code.Message(e.Params) }

// CheckSettings applies the rules of PUT /settings to a request, trimming the display name as
// it goes: the one place they are, for the handler and the restore. The error is a
// *SettingsError or the validator's own.
func CheckSettings(req *models.UpdateSettingsRequest) error {
	// Trimmed before it is measured, so " Carter " is a 6-character name rather than
	// an 8-character one, and before it is stored, so the greeting never opens with a
	// space. A name of nothing but whitespace trims to "" and so clears the name,
	// which is the same thing an empty field does — there is no third state.
	if req.DisplayName != nil {
		trimmed := strings.TrimSpace(*req.DisplayName)
		// The only characters a name may not contain, and the reasoning is narrow on
		// purpose. Of eight comparable self-hosted apps — Mastodon, Discourse, Gitea, Nextcloud,
		// Immich, GitLab and two fitness trackers — none applies character-level validation to
		// a display name, so emoji, scripts and punctuation are all deliberately
		// allowed: this name is shown to nobody but its owner, and the spoofing that
		// motivates filtering elsewhere needs a second person to deceive.
		//
		// Control characters are the exception, and not for security. TrimSpace has
		// already taken the ones at either end, so what is left is interior: a newline
		// inside a greeting is a layout bug, and a NUL in a text field is never
		// intentional (Django rejects it on every CharField for that reason).
		if strings.ContainsFunc(trimmed, unicode.IsControl) {
			return &SettingsError{Code: utils.CodeDisplayNameControlChars}
		}
		req.DisplayName = &trimmed
	}
	// Enforce the request tags (weight_unit oneof, targets gte=0) like every other
	// controller — binding alone doesn't run them, so without this an invalid unit
	// or a negative target would be persisted unchecked.
	// "" is how goal and experience are cleared, but `omitempty` only skips a nil pointer,
	// so the tags see those two as absent when empty.
	check := *req
	if check.Goal != nil && *check.Goal == "" {
		check.Goal = nil
	}
	if check.Experience != nil && *check.Experience == "" {
		check.Experience = nil
	}
	if err := utils.NewValidator().Struct(check); err != nil {
		return err
	}
	// The taxonomy is the equipment list custom exercises use, so the two cannot drift.
	if req.Equipment != nil && !ValidEquipmentList(*req.Equipment) {
		return &SettingsError{Code: utils.CodeInvalidTaxonomy, Params: map[string]any{"field": "equipment"}}
	}
	// A zone name is only valid if the runtime can load it, so check it here rather
	// than with a struct tag. Storing an unloadable name would be quietly corrosive:
	// every later food query falls back to UTC, so the diary would look subtly wrong
	// with nothing pointing at the cause.
	if req.Timezone != nil {
		// Explicitly reject "", which LoadLocation accepts as UTC. Sending it here means
		// overwriting a correctly detected zone with a value that silently reverts every day
		// boundary to UTC — a 200 OK, a stored value that is neither null nor rejected, and
		// nothing to point at afterwards.
		if *req.Timezone == "" {
			return &SettingsError{Code: utils.CodeTimezoneEmpty}
		}
		if _, err := time.LoadLocation(*req.Timezone); err != nil {
			return &SettingsError{Code: utils.CodeUnknownTimezone, Params: map[string]any{"timezone": *req.Timezone}}
		}
	}
	return nil
}

// ValidEquipmentList holds an onboarding answer to the same slugs a custom exercise may use
// ("body-only" is one, "none" is not), once each, and no more than the taxonomy has.
func ValidEquipmentList(list []string) bool {
	if len(list) > models.MaxOnboardingEquipment {
		return false
	}
	seen := make(map[string]bool, len(list))
	for _, e := range list {
		if !IsCustomEquipment(e) || seen[e] {
			return false
		}
		seen[e] = true
	}
	return true
}
