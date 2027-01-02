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
		"name":              "lyftr",
		"version":           config.C.Version,
		"registration_open": open,
		"demo_mode":         config.C.DemoMode,
		"social":            config.C.SocialProviders(),
	}
	// What the routes that keep their data on the server can do. A server for phones only has none.
	if !config.C.PhonesOnly {
		for _, can := range []string{
			"custom_exercises",
			"custom_exercise_photos",
			"exercise_history",
			"year_review",
			"data_import",
			"workout_client_id",
			"log_client_id",
			"program_edits",
			"training_progress",
			"usual_food",
			"workout_edits",
			"synced_preferences",
			"best_sets",
			"exercise_yours",
			"workout_summaries",
			"program_rounds",
			"account_restore",
			"kept_documents",
		} {
			info[can] = true
		}
	}
	// Absent, not false, on a server that sets none of them: today's response is unchanged.
	// "link": the mail holds a link to a page of this server, and the app takes no code.
	switch {
	case config.C.UsesFirebase():
		info["password_reset"] = "link"
	case config.C.Mail.Enabled():
		info["password_reset"] = true
	}
	if config.C.PhoneSync {
		info["phone_sync"] = true
	}
	// Absent while off, as the rest: then the app sends no photo.
	if config.C.PhonePhotos {
		info["phone_photos"] = true
	}
	// Said both ways where Pro can be sold at all: an app that hears nothing keeps the last word it had.
	if config.C.PhonesOnly {
		info["shop_closed"] = !config.C.Shop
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
