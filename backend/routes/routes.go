package routes

import (
	"slices"
	"strings"
	"time"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
)

// bodyLimits raises the 1 MB default where a legitimate payload can exceed it: a workout
// or program with many exercises and sets, and the live-session snapshot. Sync has a lower one.
var bodyLimits = map[string]int64{
	"PUT /api/v1/active-session":      4 << 20,
	"POST /api/v1/workouts":           4 << 20,
	"PUT /api/v1/workouts/:id":        4 << 20,
	"POST /api/v1/programs":           4 << 20,
	"PUT /api/v1/programs/:id":        4 << 20,
	"PUT /api/v1/kept":                4 << 20,
	"PUT /api/v1/exercises/:id/photo": 10 << 20,
	"POST /api/v1/import/preview":     controllers.ImportBodyLimit,
	"POST /api/v1/import":             controllers.ImportBodyLimit,
	"POST /api/v1/restore":            controllers.MaxRestoreBytes,
	"POST /api/v1/sync":               controllers.SyncBodyLimit,
	"PUT /api/v1/phone-photos/:id":    stores.MaxPhoneUpload,
}

func Setup(r *gin.Engine, h *controllers.Handler) {
	if err := r.SetTrustedProxies(config.C.TrustedProxies); err != nil {
		panic("routes: trusted proxies: " + err.Error())
	}
	r.Use(middleware.NoStore())
	r.Use(middleware.MaxBody(middleware.DefaultMaxBody, bodyLimits))
	r.Use(cors.New(corsConfig()))

	r.GET("/health", h.Health)
	// The page the link in Google's mail opens.
	if config.C.UsesFirebase() {
		r.GET(controllers.AccountActionPath, h.AccountAction)
		r.GET(controllers.AccountPicturePath, h.AccountPicture)
	}

	api := r.Group("/api/v1")

	// Public: "test connection" probe for the in-app server selector.
	api.GET("/info", h.ServerInfo)

	// Each public auth route has its own per-address bucket: 10 requests at once, then 10 a
	// minute. Separate, so the app's token refreshes never spend a login's budget.
	ipLimit := func() gin.HandlerFunc {
		return middleware.RateLimitIP(middleware.NewLimiter(10, 10, 10000))
	}

	// Auth (public)
	auth := api.Group("/auth")
	{
		auth.POST("/register", ipLimit(), middleware.RateLimitNetwork(middleware.NewLimiter(20, 20, 10000)), h.Register)
		auth.POST("/login", ipLimit(), h.Login)
		// Only on a server that takes Apple or Google. It can make an account, so the limits of register too.
		if len(config.C.SocialProviders()) > 0 {
			auth.POST("/social", ipLimit(), middleware.RateLimitNetwork(middleware.NewLimiter(20, 20, 10000)), h.SocialSignIn)
		}
		auth.POST("/refresh", ipLimit(), h.RefreshToken)
		auth.POST("/logout", ipLimit(), h.Logout)
		// Only on a server that can send the code.
		if config.C.Mail.Enabled() || config.C.UsesFirebase() {
			// Each one may send a mail, so fewer: 10 at once, then 20 an hour.
			auth.POST("/password/forgot", middleware.RateLimitIP(middleware.NewLimiterEvery(3*time.Minute, 10, 10000)), h.ForgotPassword)
			reset := h.ResetPassword
			if config.C.UsesFirebase() {
				reset = h.ResetByLink
			}
			auth.POST("/password/reset", ipLimit(), reset)
			if config.C.UsesFirebase() {
				auth.POST("/password/reset/check", ipLimit(), h.CheckLink)
			}
		}
	}

	// Protected routes
	protected := api.Group("/")
	protected.Use(middleware.Auth(h.TokenVersions()))
	{
		protected.PUT("me/password", h.ChangePassword)
		protected.PUT("me/email", h.ChangeEmail)
		protected.DELETE("me", h.DeleteAccount)
		protected.GET("me/sign-in", h.SignInMethods)
		protected.GET("me/grant", h.MyGrant)
		protected.DELETE("me/sessions", h.SignOutEverywhere)

		// What the account's phones send each other. Off unless PHONE_SYNC is on.
		if config.C.PhoneSync {
			protected.POST("sync", h.Sync)
			// The photos of their own exercises. Only a new one needs PHONE_PHOTOS: turning it off
			// locks nobody out of the photos that are there.
			if config.C.PhonePhotos {
				protected.PUT("phone-photos/:id", h.PutPhonePhoto)
			}
			protected.GET("phone-photos", h.ListPhonePhotos)
			protected.GET("phone-photos/:id", h.GetPhonePhoto)
			protected.DELETE("phone-photos/:id", h.DeletePhonePhoto)
		}

		// Export: streams the whole account, so it outlives the server's write timeout
		protected.GET("export", middleware.NoWriteDeadline(), h.ExportData)
	}

	// Everything below keeps its data on the server, in SQLite. A server for phones only ends here:
	// its handler has no stores for it (controllers.NewPhones).
	if config.C.PhonesOnly {
		return
	}

	// Public: exercise thumbnails load through <img>/<Image>, which cannot send a token.
	api.GET("/media/exercise-thumbs/:id", h.ExerciseThumb)

	{
		// User
		protected.GET("me", h.GetMe)
		protected.GET("settings", h.GetSettings)
		protected.PUT("settings", h.UpdateSettings)

		// Workouts
		protected.GET("workouts", h.ListWorkouts)
		protected.POST("workouts", h.CreateWorkout)
		protected.GET("workouts/summaries", h.ListWorkoutSummaries)
		protected.GET("workouts/:id", h.GetWorkout)
		protected.GET("workouts/:id/summary", h.GetWorkoutSummary)
		protected.PUT("workouts/:id", h.UpdateWorkout)
		// One part of a finished workout at a time (workout_edit.go)
		protected.PATCH("workouts/:id", h.UpdateWorkoutInfo)
		protected.POST("workouts/:id/exercises/:exId/sets", h.AddWorkoutSet)
		protected.PATCH("workouts/:id/sets/:setId", h.UpdateWorkoutSet)
		protected.DELETE("workouts/:id/sets/:setId", h.RemoveWorkoutSet)
		protected.DELETE("workouts/:id", h.DeleteWorkout)

		// Weight
		protected.GET("weight", h.ListWeightLogs)
		protected.POST("weight", h.LogWeight)
		protected.GET("weight/stats", h.GetWeightStats)
		protected.GET("stats/year", h.GetYearReview)
		protected.GET("stats/progress", h.GetTrainingProgress)
		protected.GET("stats/bests", h.GetBests)
		protected.GET("weight/:id", h.GetWeightLog)
		protected.PATCH("weight/:id", h.UpdateWeightLog)
		protected.DELETE("weight/:id", h.DeleteWeightLog)

		// Food — named sub-paths must be registered before food/:id
		protected.GET("food", h.ListFoodLogs)
		protected.POST("food", h.LogFood)
		protected.GET("food/stats", h.GetDailyStats)
		protected.GET("food/history", h.GetFoodHistory)
		protected.GET("food/search", h.SearchFood)
		protected.GET("food/barcode/:code", h.LookupBarcode)
		protected.GET("food/usual", h.GetUsualFood)
		protected.DELETE("food/own/:id", h.DeleteOwnFood)
		protected.GET("food/saved", h.ListSavedFoods)
		protected.POST("food/saved", h.CreateSavedFood)
		protected.DELETE("food/saved/:id", h.DeleteSavedFood)
		protected.GET("food/:id", h.GetFoodLog)
		protected.PATCH("food/:id", h.UpdateFoodLog)
		protected.DELETE("food/:id", h.DeleteFoodLog)

		// Exercises: the catalog is read-only; users create, edit, archive and merge their own
		protected.GET("exercises", h.ListExercises)
		protected.GET("exercises/last-sets", h.GetLastSets)
		protected.GET("exercises/:id", h.GetExercise)
		protected.GET("exercises/:id/prs", h.GetExercisePRs)
		protected.GET("exercises/:id/history", h.GetExerciseHistory)
		protected.GET("exercises/:id/summary", h.GetExerciseSummary)
		protected.GET("exercises/:id/progress", h.GetExerciseProgress)
		protected.GET("exercises/:id/workouts", h.GetExerciseWorkouts)
		protected.POST("exercises", h.CreateExercise)
		protected.PUT("exercises/:id", h.UpdateExercise)
		protected.PUT("exercises/:id/tracking-type", h.SetExerciseTrackingType)
		protected.DELETE("exercises/:id/tracking-type", h.ClearExerciseTrackingType)
		protected.POST("exercises/:id/archive", h.ArchiveExercise)
		protected.POST("exercises/:id/unarchive", h.UnarchiveExercise)
		protected.GET("exercises/:id/usage", h.ExerciseUsage)
		protected.POST("exercises/:id/merge", h.MergeExercise)
		protected.PUT("exercises/:id/photo", h.UploadExercisePhoto)
		protected.DELETE("exercises/:id/photo", h.DeleteExercisePhoto)
		protected.GET("exercises/:id/photo", h.GetExercisePhoto)

		// Import a workout history CSV: preview reads it, import writes it (stateless; both take the file)
		protected.POST("import/preview", middleware.NoWriteDeadline(), h.PreviewImport)
		protected.POST("import", middleware.NoWriteDeadline(), h.ImportWorkouts)

		// Restore an exported account file into the caller's own account
		protected.POST("restore", middleware.NoWriteDeadline(), h.RestoreAccount)

		// Active session
		protected.GET("active-session", h.GetActiveSession)
		protected.PUT("active-session", h.UpsertActiveSession)
		protected.DELETE("active-session", h.DeleteActiveSession)

		// Programs
		// What Pro keeps with the account (kept.go)
		protected.GET("kept", h.ListKept)
		protected.PUT("kept", h.PutKept)

		protected.GET("programs", h.ListPrograms)
		protected.POST("programs", h.CreateProgram)
		protected.POST("programs/starter", h.CreateStarterProgram)
		protected.GET("programs/:id", h.GetProgram)
		protected.GET("programs/:id/rounds", h.GetProgramRounds)
		protected.PUT("programs/:id", h.UpdateProgram)
		protected.DELETE("programs/:id", h.DeleteProgram)
		protected.POST("programs/:id/suggestions/resolve", h.ResolveSuggestions)
		// One part of a program at a time: the rows not named keep their ids (program_edit.go)
		protected.PATCH("programs/:id", h.UpdateProgramInfo)
		protected.PUT("programs/:id/day-order", h.OrderProgramDays)
		protected.POST("programs/:id/days", h.AddProgramDay)
		protected.PATCH("programs/:id/days/:dayId", h.UpdateProgramDay)
		protected.DELETE("programs/:id/days/:dayId", h.RemoveProgramDay)
		protected.POST("programs/:id/days/:dayId/restore", h.RestoreProgramDay)
		protected.PUT("programs/:id/days/:dayId/order", h.OrderProgramExercises)
		protected.POST("programs/:id/days/:dayId/exercises", h.AddProgramExercises)
		protected.PATCH("programs/:id/days/:dayId/exercises/:exId", h.UpdateProgramExercise)
		protected.DELETE("programs/:id/days/:dayId/exercises/:exId", h.RemoveProgramExercise)
		protected.POST("programs/:id/days/:dayId/exercises/:exId/restore", h.RestoreProgramExercise)

		// Admin
		admin := protected.Group("admin", middleware.AdminOnly(h.Admins()))
		admin.POST("sync-exercises", middleware.NoWriteDeadline(), h.RefreshExerciseCache)
		admin.GET("seed-status", h.ExerciseCacheStatus)
	}
}

// corsConfig builds the CORS policy. Auth is Bearer-token based (no cookies), so
// credentials mode is off — which also lets the wildcard origin be valid. In
// development, or when CORS_ORIGIN is unset or "*", any origin is allowed; in
// production CORS_ORIGIN is a comma-separated allow-list of client origins.
func corsConfig() cors.Config {
	cfg := cors.Config{
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Authorization"},
		ExposeHeaders:    []string{"Retry-After"},
		AllowCredentials: false,
	}

	origins := parseOrigins(config.C.CORSOrigin)
	if config.C.Env == "development" || len(origins) == 0 || slices.Contains(origins, "*") {
		cfg.AllowAllOrigins = true
	} else {
		cfg.AllowOrigins = origins
	}
	return cfg
}

func parseOrigins(raw string) []string {
	out := make([]string, 0)
	for _, p := range strings.Split(raw, ",") {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	return out
}
