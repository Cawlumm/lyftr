package controllers

import (
	"log"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

// ServerInfo is a public, unauthenticated endpoint clients use to verify that a
// configured server URL is reachable and is actually a Lyftr backend — the
// "test connection" behind the in-app server selector. It runs under the same
// CORS policy as the rest of the API, so a successful probe honestly predicts
// that authenticated requests from the same origin will be allowed too.
//
// registration_open lets the clients hide the "Create account" affordance instead of
// offering a link that 403s on submit. It is politeness, not enforcement — the check in
// Register is what actually closes the door — and only the boolean is exposed, never the
// mode, so a scanner learns nothing it could not learn by POSTing once.
//
// demo_mode lets the login screen offer a one-tap sign-in rather than asking a stranger to
// type demo@lyftr.local. It is the same flag that decides whether seed.DemoUser runs, so the
// button only ever appears where the account exists. Nothing is disclosed: DEMO_MODE is
// opt-in everywhere, and wherever it is on the credentials are already public.
func (h *Handler) ServerInfo(c *gin.Context) {
	open, err := h.registrationOpen()
	if err != nil {
		log.Printf("server info: could not determine registration state, reporting closed: %v", err)
	}
	info := gin.H{
		"name":                   "lyftr",
		"version":                config.C.Version,
		"registration_open":      open,
		"demo_mode":              config.C.DemoMode,
		"custom_exercises":       true,
		"custom_exercise_photos": true,
		"exercise_history":       true,
		"year_review":            true,
		"data_import":            true,
		"workout_client_id":      true,
		"log_client_id":          true,
		"program_edits":          true,
		"training_progress":      true,
		"usual_food":             true,
		"workout_edits":          true,
		"synced_preferences":     true,
		"best_sets":              true,
		"exercise_yours":         true,
		"workout_summaries":      true,
		"program_rounds":         true,
		"account_restore":        true,
	}
	// Absent, not false, on a server that sets none of them: today's response is unchanged.
	if config.C.Mail.Enabled() {
		info["password_reset"] = true
	}
	if config.C.PhoneSync {
		info["phone_sync"] = true
	}
	if config.C.InviteCode != "" {
		info["invite_required"] = true
	}
	if config.C.ConsentRequired() {
		info["terms_url"] = config.C.TermsURL
		info["privacy_url"] = config.C.PrivacyURL
	}
	utils.OK(c, info)
}
