package models

import (
	"encoding/json"
	"regexp"
	"time"
)

// ClientIDPattern is a client-made id: a lowercase UUID.
var ClientIDPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type User struct {
	ID       int64  `json:"id" db:"id"`
	Email    string `json:"email" db:"email"`
	Password string `json:"-" db:"password_hash"`
	// TokenVersion is a server-side detail; like the hash it must never reach a client.
	TokenVersion int `json:"-" db:"token_version"`
	// ConsentAt is when the person agreed to the terms, nil where none were asked. For the export.
	ConsentAt *time.Time `json:"-" db:"consent_at"`
	// IsAdmin gates the /admin routes. Computed by the store so the demo account is never
	// reported as one whatever its row says.
	IsAdmin   bool      `json:"is_admin" db:"is_admin"`
	CreatedAt time.Time `json:"created_at" db:"created_at"`
	UpdatedAt time.Time `json:"updated_at" db:"updated_at"`
}

type UserSettings struct {
	UserID        int64  `json:"user_id" db:"user_id"`
	WeightUnit    string `json:"weight_unit" db:"weight_unit"` // "lbs" or "kg"
	CalorieTarget int    `json:"calorie_target" db:"calorie_target"`
	ProteinTarget int    `json:"protein_target" db:"protein_target"`
	CarbTarget    int    `json:"carb_target" db:"carb_target"`
	FatTarget     int    `json:"fat_target" db:"fat_target"`
	// TargetsChosen says a person saved a target, whatever the number. False is an account still
	// on what it was handed. Set by the server only.
	TargetsChosen bool `json:"targets_chosen" db:"targets_chosen"`
	// IANA zone name (e.g. "America/New_York"). The server buckets day-scoped data
	// — food diary, daily macros, nutrition history — against this, so a client
	// asking for "2026-08-07" gets that user's local day rather than the UTC day.
	// "UTC" is the default and keeps the pre-existing behaviour for anyone who
	// never sets one.
	Timezone string `json:"timezone" db:"timezone"`
	// What to call this person on screen (#170). Empty means they never set one and
	// the clients fall back to the local part of their email, which is what every
	// screen did before this existed.
	DisplayName string `json:"display_name" db:"display_name"`
	// First-run answers. OnboardedAt is when the person finished (or skipped out of) the
	// flow, written by the server only, and nil until then: the clients gate on it.
	// Goal and Experience are "" until answered, DaysPerWeek is 0 for unset, and Equipment
	// is never null.
	OnboardedAt *string  `json:"onboarded_at" db:"onboarded_at"`
	Goal        string   `json:"goal" db:"goal"`
	DaysPerWeek int      `json:"days_per_week" db:"days_per_week"`
	Experience  string   `json:"experience" db:"experience"`
	Equipment   []string `json:"equipment" db:"-"`
	// The plates the person owns, per unit. Their numbers are what is stamped on the plates, in
	// that unit, not loads: they are never converted.
	PlatesLbs PlateSet `json:"plates_lbs" db:"-"`
	PlatesKg  PlateSet `json:"plates_kg" db:"-"`
	// FoodHidden takes food off every screen; nothing is deleted.
	FoodHidden bool `json:"food_hidden"`
	// WeightHidden takes weight off every screen; nothing is deleted.
	WeightHidden bool `json:"weight_hidden"`
	// LessMotion calms the workout screen.
	LessMotion bool `json:"less_motion"`
}

// PlateSet is a bar and the plate sizes there are to put on it, largest first.
type PlateSet struct {
	Bar   float64   `json:"bar" validate:"gte=0,lte=200"`
	Sizes []float64 `json:"sizes" validate:"max=20,dive,gt=0,lte=200"`
}

// MaxOnboardingEquipment bounds the equipment list: the taxonomy holds a dozen slugs and the
// list must be unique, so anything longer is not an answer. The `max` in
// StarterProgramRequest's tag must match it.
const MaxOnboardingEquipment = 12

// MaxDisplayNameLen bounds a self-chosen label that nothing indexes or joins on, so
// its only job is to keep a pasted novel out of the greeting. Sixty is where the
// comparable self-hosted apps land (Nextcloud and workout-tracker both cap at 64).
//
// The `max` in UpdateSettingsRequest's validate tag must match this number — a struct
// tag cannot reference a constant — which is what TestUpdateSettings_rejectsOverlong-
// DisplayName exists to keep true.
const MaxDisplayNameLen = 60

// DefaultUserSettings is the single source of truth for a brand-new user's
// settings — returned when no row exists yet and used as the base a partial
// update merges onto. Must stay in sync with the user_settings column defaults.
func DefaultUserSettings(uid int64) UserSettings {
	return UserSettings{
		UserID:        uid,
		WeightUnit:    "lbs",
		CalorieTarget: 2000,
		ProteinTarget: 150,
		CarbTarget:    250,
		FatTarget:     65,
		Timezone:      "UTC",
		DisplayName:   "",
		Equipment:     []string{},
		PlatesLbs:     PlateSet{Bar: 45, Sizes: []float64{45, 35, 25, 10, 5, 2.5}},
		PlatesKg:      PlateSet{Bar: 20, Sizes: []float64{25, 20, 15, 10, 5, 2.5, 1.25}},
	}
}

type Exercise struct {
	ID int64 `json:"id" db:"id"`
	// UID is the id that means the same everywhere: the catalogue's own, or a custom
	// exercise's. Absent on a catalogue row the catalogue no longer knows by id.
	UID  string `json:"uid,omitempty"`
	Name string `json:"name" db:"name"`
	// CatalogName is the English name where Name is a translation of it.
	CatalogName      string   `json:"catalog_name,omitempty" db:"-"`
	MuscleGroup      string   `json:"muscle_group" db:"muscle_group"`
	SecondaryMuscles []string `json:"secondary_muscles" db:"-"` // decoded from JSON column
	Category         string   `json:"category" db:"category"`   // a slug from stores/taxonomy.go, e.g. "strength", "cardio", "stretching"
	Equipment        string   `json:"equipment" db:"equipment"`
	Description      string   `json:"description" db:"description"`
	Instructions     []string `json:"instructions" db:"-"` // never null; decoded from the JSON column
	ImageURL         string   `json:"image_url,omitempty" db:"image_url"`
	// ImageURLEnd is the catalog's picture of the movement's end. Sent only where a large picture
	// can be shown or a workout can start from the answer; custom exercises have none.
	ImageURLEnd  string `json:"image_url_end,omitempty" db:"image_url_end"`
	VideoURL     string `json:"video_url,omitempty" db:"video_url"`
	IsCustom     bool   `json:"is_custom"`
	Archived     bool   `json:"archived"`
	MergedIntoID *int64 `json:"merged_into_id,omitempty"`
	PhotoID      string `json:"photo_id,omitempty"`
	// TrackingType is what a set of this exercise asks for, as the caller sees it: their override
	// on a catalog row if they set one, else the row's own. Old clients ignore it.
	TrackingType           string `json:"tracking_type"`
	TrackingTypeOverridden bool   `json:"tracking_type_overridden,omitempty"`
}

// CreateExerciseRequest is the body of POST and PUT /exercises: PUT replaces every field.
type CreateExerciseRequest struct {
	Name             string   `json:"name" validate:"required,max=100"`
	MuscleGroup      string   `json:"muscle_group" validate:"required"`
	Equipment        string   `json:"equipment"`
	Category         string   `json:"category"`
	SecondaryMuscles []string `json:"secondary_muscles" validate:"max=10"`
	// TrackingType is optional: a create without it takes the category's default, a PUT without
	// it keeps what is stored (an older app editing a name must not reset it).
	TrackingType string `json:"tracking_type"`
	Description  string `json:"description" validate:"max=2000"`
	// Instructions wins over Description when non-nil, even empty (an explicit clear).
	// Nil means an older app that sends only Description.
	Instructions []string `json:"instructions"`
	// ClientID makes a create idempotent (POST only, ignored by PUT): a canonical lowercase UUID the
	// client picked, so a retry after a lost response finds the row it already made.
	ClientID string `json:"client_id,omitempty"`
}

// MergeExerciseRequest is the body of POST /exercises/:id/merge.
// SetTrackingTypeRequest is the body of PUT /exercises/:id/tracking-type.
// KeptRequest is what PUT /kept takes (stores.KeptDocument, read unbound so that the store checks it).
type KeptRequest struct {
	Documents []json.RawMessage `json:"documents"`
}

type SetTrackingTypeRequest struct {
	TrackingType string `json:"tracking_type"`
}

type MergeExerciseRequest struct {
	IntoID int64 `json:"into_id"`
}

type ExerciseUsage struct {
	Workouts    int `json:"workouts"`
	ProgramDays int `json:"program_days"`
	// With ?into=: program days that list both, which a merge combines into one block.
	SharedProgramDays int `json:"shared_program_days"`
}

type MergeResult struct {
	MovedWorkouts    int `json:"moved_workouts"`
	MovedProgramDays int `json:"moved_program_days"`
	// Program days that listed both exercises and now list the kept one once, sets combined.
	CombinedProgramDays int      `json:"combined_program_days"`
	Into                Exercise `json:"into"`
}

type Workout struct {
	ID        int64     `json:"id" db:"id"`
	UserID    int64     `json:"user_id" db:"user_id"`
	Name      string    `json:"name" db:"name"`
	Notes     string    `json:"notes,omitempty" db:"notes"`
	Duration  int       `json:"duration" db:"duration"` // seconds
	StartedAt time.Time `json:"started_at" db:"started_at"`
	// TZOffsetMinutes is the user's UTC offset when the workout started, e.g. -240
	// for New York in summer. StartedAt plus this offset gives the local day and the
	// local clock time, permanently — a workout is a real moment, so unlike the
	// diary it keeps the instant and records where it happened rather than flattening
	// to a date. Nil for rows older than the column whose zone could not be resolved.
	TZOffsetMinutes *int              `json:"tz_offset_minutes,omitempty" db:"tz_offset_minutes"`
	CreatedAt       time.Time         `json:"created_at" db:"created_at"`
	Exercises       []WorkoutExercise `json:"exercises,omitempty"`
	// Progression is set in-memory on the create response when finishing this
	// workout auto-progressed routine targets (issue #40). Never persisted.
	Progression *ProgressionResult `json:"progression,omitempty"`
}

// ProgressionResult summarizes staged auto-progression for the finish toast: which
// routine, how many per-set targets got a pending suggestion, and whether any was an
// all-time PR (drives the 🏆 toast). Transient (issue #40).
type ProgressionResult struct {
	ProgramID   int64  `json:"program_id"`
	ProgramName string `json:"program_name"`
	Count       int    `json:"count"`
	IsPR        bool   `json:"is_pr"`
}

// ResolveSuggestionsReq accepts or dismisses staged routine suggestions (#40) by
// program_set id. Accepted ids copy suggested_* → target_*; both clear the suggestion.
// max=500 bounds each list well above any plausible routine's set count — the store
// loops one UPDATE per id inside a single transaction, so an unbounded list could hold
// SQLite's writer lock for an extended period.
type ResolveSuggestionsReq struct {
	Accept  []int64 `json:"accept" validate:"max=500"`
	Dismiss []int64 `json:"dismiss" validate:"max=500"`
}

type WorkoutExercise struct {
	ID          int64  `json:"id" db:"id"`
	WorkoutID   int64  `json:"workout_id" db:"workout_id"`
	ExerciseID  int64  `json:"exercise_id" db:"exercise_id"`
	OrderIndex  int    `json:"order_index" db:"order_index"`
	Notes       string `json:"notes,omitempty" db:"notes"`
	RestSeconds int    `json:"rest_seconds" db:"rest_seconds"`
	// SupersetGroup is a label scoped to one workout; null when not in a superset.
	SupersetGroup *int     `json:"superset_group" db:"superset_group"`
	Exercise      Exercise `json:"exercise,omitempty"`
	Sets          []Set    `json:"sets,omitempty"`
}

type Set struct {
	ID                int64   `json:"id" db:"id"`
	WorkoutExerciseID int64   `json:"workout_exercise_id" db:"workout_exercise_id"`
	SetNumber         int     `json:"set_number" db:"set_number"`
	Reps              int     `json:"reps,omitempty" db:"reps"`
	Weight            float64 `json:"weight,omitempty" db:"weight"`     // always lbs; the unit is a display convention
	Duration          int     `json:"duration,omitempty" db:"duration"` // seconds, for timed sets
	Distance          float64 `json:"distance,omitempty" db:"distance"` // meters
	RPE               float64 `json:"rpe,omitempty" db:"rpe"`
	IsWarmup          bool    `json:"is_warmup" db:"is_warmup"`
	// ClientID is the id the app sent when it added this set on its own.
	ClientID string `json:"client_id,omitempty" db:"client_id"`
}

type WeightLog struct {
	ID       int64     `json:"id" db:"id"`
	UserID   int64     `json:"user_id" db:"user_id"`
	Weight   float64   `json:"weight" db:"weight"` // weight in pounds (lbs)
	Notes    string    `json:"notes,omitempty" db:"notes"`
	LoggedAt time.Time `json:"logged_at" db:"logged_at"`
	// LoggedOn is the calendar day this weigh-in belongs to (see FoodLog.LoggedOn).
	// It is also what "one entry per day" is enforced against.
	LoggedOn  string    `json:"logged_on" db:"logged_on"`
	CreatedAt time.Time `json:"created_at" db:"created_at"`
	// ClientID is the id the saving client made, when it sent one.
	ClientID string `json:"client_id,omitempty" db:"client_id"`
}

type FoodLog struct {
	ID          int64   `json:"id" db:"id"`
	UserID      int64   `json:"user_id" db:"user_id"`
	Name        string  `json:"name" db:"name"`
	Brand       string  `json:"brand" db:"brand"`
	Meal        string  `json:"meal" db:"meal"` // "breakfast", "lunch", "dinner", "snacks"
	Calories    float64 `json:"calories" db:"calories"`
	Protein     float64 `json:"protein" db:"protein"`
	Carbs       float64 `json:"carbs" db:"carbs"`
	Fat         float64 `json:"fat" db:"fat"`
	Fiber       float64 `json:"fiber" db:"fiber"`
	Servings    float64 `json:"servings" db:"servings"`
	ServingSize string  `json:"serving_size" db:"serving_size"`
	// The serving as a number, so editing an entry can still offer entry by weight.
	// 0 for entries written before this column, which read back as servings-only.
	ServingQuantity float64   `json:"serving_quantity" db:"serving_quantity"`
	ServingUnit     string    `json:"serving_unit" db:"serving_unit"`
	Barcode         string    `json:"barcode,omitempty" db:"barcode"`
	ImageURL        string    `json:"image_url,omitempty" db:"image_url"`
	LoggedAt        time.Time `json:"logged_at" db:"logged_at"`
	// LoggedOn is the calendar day this entry belongs to, YYYY-MM-DD, in the user's
	// zone at the moment they logged it. It is the day the diary groups by — stored,
	// never re-derived, so it survives the user changing zones. LoggedAt remains the
	// instant, for time-of-day display and ordering within a day.
	LoggedOn  string    `json:"logged_on" db:"logged_on"`
	CreatedAt time.Time `json:"created_at" db:"created_at"`
	// ClientID is the id the saving client made, when it sent one.
	ClientID string `json:"client_id,omitempty" db:"client_id"`
}

type SavedFood struct {
	ID          int64   `json:"id" db:"id"`
	UserID      int64   `json:"user_id,omitempty" db:"user_id"`
	Name        string  `json:"name" db:"name"`
	Brand       string  `json:"brand" db:"brand"`
	Calories    float64 `json:"calories" db:"calories"`
	Protein     float64 `json:"protein" db:"protein"`
	Carbs       float64 `json:"carbs" db:"carbs"`
	Fat         float64 `json:"fat" db:"fat"`
	Fiber       float64 `json:"fiber" db:"fiber"`
	ServingSize string  `json:"serving_size" db:"serving_size"`
	// ServingQuantity/ServingUnit express the same serving as a number the client can
	// do arithmetic with — see FoodSearchResult. Stored so a food starred before this
	// existed, or one OpenFoodFacts has no quantity for, reads back as 0 and falls
	// back to servings rather than pretending to a weight.
	ServingQuantity float64   `json:"serving_quantity" db:"serving_quantity"`
	ServingUnit     string    `json:"serving_unit" db:"serving_unit"`
	Barcode         string    `json:"barcode,omitempty" db:"barcode"`
	CreatedAt       time.Time `json:"created_at" db:"created_at"`
}

type FoodSearchResult struct {
	Name        string  `json:"name"`
	Brand       string  `json:"brand,omitempty"`
	Calories    float64 `json:"calories"`
	Protein     float64 `json:"protein"`
	Carbs       float64 `json:"carbs"`
	Fat         float64 `json:"fat"`
	Fiber       float64 `json:"fiber"`
	ServingSize string  `json:"serving_size"`
	// ServingSize is OpenFoodFacts free text and unparseable in practice — real values
	// include "1/4 cup 7 g", "227 g (227 g)" and "200 m (100 ml)". ServingQuantity is
	// the same serving as a number, so a client can offer "15 g" instead of "0.15
	// servings"; ServingUnit is "g" or "ml". Zero means OpenFoodFacts has no quantity
	// for this product (it happens: openfoodfacts-server#7768) and the client should
	// stay on servings rather than invent a weight.
	ServingQuantity float64 `json:"serving_quantity,omitempty"`
	ServingUnit     string  `json:"serving_unit,omitempty"`
	// The product this came from, when it is an OpenFoodFacts row. Search results carry
	// it so selecting one can re-read the product in full — the search index answers
	// with per-100g figures only, and no serving at all.
	Barcode  string `json:"barcode,omitempty"`
	ImageURL string `json:"image_url,omitempty"`
	Source   string `json:"source"` // "off" | "saved"
	// NoNumbers marks a product nobody entered any nutrition for, whose zeros mean nothing.
	NoNumbers bool `json:"no_numbers,omitempty"`
}

type FoodHistoryPoint struct {
	Date     string  `json:"date"`
	Calories float64 `json:"calories"`
	Protein  float64 `json:"protein"`
	Carbs    float64 `json:"carbs"`
	Fat      float64 `json:"fat"`
	Fiber    float64 `json:"fiber"`
}

// Request/Response types

type RegisterRequest struct {
	Email    string `json:"email" validate:"required,email"`
	Password string `json:"password" validate:"required,min=8"`
	// Read only when the server is configured for them; otherwise ignored.
	InviteCode string `json:"invite_code"`
	Consent    bool   `json:"consent"`
}

// ForgotPasswordRequest asks for a code by mail.
type ForgotPasswordRequest struct {
	Email string `json:"email" validate:"required,email"`
	// Lang is the language of the mail, where the server can choose it (ACCOUNT_LOGIN=firebase).
	Lang string `json:"lang" validate:"max=35"`
}

// LinkResetRequest is ResetPasswordRequest with ACCOUNT_LOGIN=firebase: the code of the link in Google's
// mail says whose password it is.
type LinkCheckRequest struct {
	Code string `json:"code" validate:"required,max=2048"`
}

type LinkResetRequest struct {
	Code        string `json:"code" validate:"required,max=2048"`
	NewPassword string `json:"new_password" validate:"required,min=8"`
}

type ResetPasswordRequest struct {
	Email       string `json:"email" validate:"required,email"`
	Code        string `json:"code" validate:"required,max=20"`
	NewPassword string `json:"new_password" validate:"required,min=8"`
}

type LoginRequest struct {
	Email    string `json:"email" validate:"required,email"`
	Password string `json:"password" validate:"required"`
}

// SocialProof is a sign-in with Apple or Google as the app got it. The app gave the provider the SHA-256 of
// the nonce, in small hex, and gives this server the nonce itself.
type SocialProof struct {
	Provider string `json:"provider" validate:"required,oneof=apple google"`
	IDToken  string `json:"id_token" validate:"required,max=8192"`
	Nonce    string `json:"nonce" validate:"required,min=32,max=200"`
	// AuthorizationCode is Apple's, and only read when the account is deleted.
	AuthorizationCode string `json:"authorization_code" validate:"max=2048"`
}

// Code is AuthorizationCode, "" without a sign-in.
func (p *SocialProof) Code() string {
	if p == nil {
		return ""
	}
	return p.AuthorizationCode
}

// SocialSignInRequest signs in with a provider. Password is for joining it to the account that has the
// address already; the others are read as in RegisterRequest, for a new account.
type SocialSignInRequest struct {
	SocialProof
	Password   string `json:"password"`
	InviteCode string `json:"invite_code"`
	Consent    bool   `json:"consent"`
}

type SocialSignInResponse struct {
	AuthResponse
	Created bool `json:"created"`
}

type AuthResponse struct {
	Token        string `json:"token"`
	RefreshToken string `json:"refresh_token"`
	User         User   `json:"user"`
	Grant
}

// Grant is what a hosted service says about an account with each session. A server of one's own says
// nothing, and nothing means no limit.
type Grant struct {
	// FreeLimits is what the person may do before Pro. Absent: no limits.
	FreeLimits *FreeLimits `json:"free_limits,omitempty"`
	// ShopID is the account's name at the payment company (accounts.Store.ShopID).
	ShopID string `json:"shop_id,omitempty"`
}

// FreeLimits are the limits without Pro where it is sold. An absent one is no limit.
type FreeLimits struct {
	// Programs and Exercises are those of their own.
	Programs  *int `json:"programs,omitempty"`
	Exercises *int `json:"exercises,omitempty"`
	ScansADay *int `json:"scans_a_day,omitempty"`
	// ChartMonths is how far back the charts go.
	ChartMonths *int `json:"chart_months,omitempty"`
	// Suggestions is how many suggested weights can be taken, ever; ChangedWeeks the same for weeks changed.
	Suggestions  *int `json:"suggestions,omitempty"`
	ChangedWeeks *int `json:"changed_weeks,omitempty"`
	// MuscleMap is the longest stretch of the muscle map: week or month.
	MuscleMap string `json:"muscle_map,omitempty"`
}

// TokenPair is a session without its user: a refresh, and a new password.
type TokenPair struct {
	Token        string `json:"token"`
	RefreshToken string `json:"refresh_token"`
	Grant
}

type RefreshRequest struct {
	RefreshToken string `json:"refresh_token" validate:"required"`
}

// ChangePasswordRequest re-authenticates the caller before the change. A valid access
// token is not enough on its own: it is exactly what an attacker holding a hijacked
// session already has, and letting that alone rewrite the password would turn session
// theft into permanent account takeover. min=8 mirrors RegisterRequest so the two
// cannot drift into a weaker password being settable than is registerable.
type ChangePasswordRequest struct {
	CurrentPassword string       `json:"current_password" validate:"required_without=Social"`
	NewPassword     string       `json:"new_password" validate:"required,min=8"`
	Social          *SocialProof `json:"social"`
}

// ChangeEmailRequest re-authenticates the caller for the same reason as
// ChangePasswordRequest: a hijacked access token alone must not be able to take the
// account. The email tag must stay identical to RegisterRequest's, so an address that
// cannot be registered cannot be moved to either.
type ChangeEmailRequest struct {
	Email           string       `json:"email" validate:"required,email"`
	CurrentPassword string       `json:"current_password" validate:"required_without=Social"`
	Social          *SocialProof `json:"social"`
}

// DeleteAccountRequest re-authenticates the caller before the one action that cannot be
// undone, for the same reason as ChangePasswordRequest: an access token alone (a stolen or
// left-open session) must not be enough to destroy the account and everything in it.
type DeleteAccountRequest struct {
	CurrentPassword string       `json:"current_password" validate:"required_without=Social"`
	Social          *SocialProof `json:"social"`
}

// MaxWorkoutSets bounds the TOTAL number of sets across every exercise in a
// CreateWorkoutRequest (sum of len(Exercises[i].Sets), not each list's own max=500
// below independently) — enforced by the struct-level validation registered in
// controllers/workouts.go's init(). Exercises/Sets each also carry their own
// max=500 as a belt-and-suspenders per-list cap, but that alone doesn't bound their
// product (500 exercises x 500 sets = 250,000 rows), which is what actually matters
// since issue #40's CreateWorkoutWithProgression processes the whole request inside
// one transaction holding the process's single SQLite connection
// (db.DB.SetMaxOpenConns(1)) — see the total-sets check for why this constant, not
// the per-list tags, is the real bound on that transaction's worst-case duration.
const MaxWorkoutSets = 500

// LbsPerKg is the one kg/lb factor of the backend (import multiplies, export divides). It
// equals the app's (packages/shared/src/utils/weight.ts), so a round trip is exact.
const LbsPerKg = 2.20462

// Bounds on one set, held in the validate tags of CreateSetReq (a test keeps tag and constant
// equal) and by the importer, which does not go through the validator.
const (
	MaxSetDurationSeconds = 86400
	MaxSetDistanceMeters  = 1000000
	// MaxRPE is the top of the 1-10 scale; 0 means unset. Held in CreateSetReq's tag and by the importer.
	MaxRPE = 10
)

type CreateWorkoutRequest struct {
	Name      string    `json:"name" validate:"required"`
	Notes     string    `json:"notes"`
	Duration  int       `json:"duration"`
	StartedAt time.Time `json:"started_at"`
	// TZOffsetMinutes is the client's UTC offset when the workout started, e.g. -240.
	// Optional: nil from clients older than the stored-offset change, in which case
	// the server derives it from the account zone at StartedAt.
	TZOffsetMinutes *int `json:"tz_offset_minutes"`
	// ClientID is a lowercase UUID the client made when the workout started. Saving the same
	// one twice answers the first workout, so a retry after a lost response cannot duplicate
	// it. Only POST reads it; PUT ignores it.
	ClientID string `json:"client_id,omitempty"`
	// ProgramID is set when the workout was started from a routine — it enables
	// per-set auto-progression of that routine's targets (issue #40). nil for
	// freestyle/quick workouts, which never progress a routine.
	ProgramID *int64 `json:"program_id"`
	// ProgramDayID is WHICH day of that routine's cycle the workout was started
	// under (the client's day picker knows) — drives the day-accurate due-day
	// tracker (ProgramStore.currentDayIndex). nil when not from a routine, or from
	// an older client that predates day tracking.
	ProgramDayID *int64 `json:"program_day_id"`
	// CoveredDayIDs is every day the workout stands for when it was made of several, its own the
	// last (stores/covered_days.go). Only POST reads it.
	CoveredDayIDs []int64 `json:"covered_day_ids,omitempty" validate:"max=100"`
	// Exercises/Sets each cap at max=500 as an outer sanity bound, but that bounds
	// each dimension independently, not their product — see MaxWorkoutSets above for
	// the cap that actually matters.
	Exercises []CreateWorkoutExerciseReq `json:"exercises" validate:"max=500,dive"`
	// LegacySupersets is set by the handler, never decoded, when no exercise in an update
	// carries superset_group: a client predating supersets. Update then keeps the stored
	// labels (carrySupersetGroups) instead of reading the absent field as "unlink".
	LegacySupersets bool `json:"-"`
}

type CreateWorkoutExerciseReq struct {
	ExerciseID  int64  `json:"exercise_id" validate:"required"`
	OrderIndex  int    `json:"order_index"`
	Notes       string `json:"notes"`
	RestSeconds int    `json:"rest_seconds"`
	// Omitted by clients predating supersets: a create stores NULL, an update keeps
	// what was stored (CreateWorkoutRequest.LegacySupersets).
	SupersetGroup *int           `json:"superset_group" validate:"omitempty,gte=1,lte=999"`
	Sets          []CreateSetReq `json:"sets" validate:"max=500,dive"`
}

type CreateSetReq struct {
	SetNumber int     `json:"set_number"`
	Reps      int     `json:"reps"`
	Weight    float64 `json:"weight"`
	Duration  int     `json:"duration" validate:"gte=0,lte=86400"`   // seconds
	Distance  float64 `json:"distance" validate:"gte=0,lte=1000000"` // meters
	RPE       float64 `json:"rpe" validate:"gte=0,lte=10"`
	IsWarmup  bool    `json:"is_warmup"`
	// ProgramSetID links this logged set back to the routine set it came from, so
	// auto-progression (issue #40) can bump exactly that target. nil for sets not
	// sourced from a routine (freestyle, or ad-hoc sets added mid-workout).
	ProgramSetID *int64 `json:"program_set_id"`
}

type LogWeightRequest struct {
	Weight   float64   `json:"weight" validate:"required,gt=0,lte=2000"`
	Notes    string    `json:"notes"`
	LoggedAt time.Time `json:"logged_at"`
	// LoggedOn is the calendar day this weigh-in belongs to, YYYY-MM-DD. Optional —
	// see LogFoodRequest.LoggedOn.
	LoggedOn string `json:"logged_on"`
	// ClientID: see LogFoodRequest.ClientID.
	ClientID string `json:"client_id,omitempty"`
}

// MaxServings bounds a single diary entry. Without a ceiling a fat-fingered amount logs
// an arbitrary number of calories against the day: typing 999999 into the amount field
// read 7,999,992 kcal, and the server stored whatever arrived.
//
// Servings is the right thing to bound rather than the amount the client collects,
// because it is what is stored and what every macro is multiplied by — an absurd weight
// is only absurd once divided by the serving it is measured in. It is also the only
// number both sides can check and mean the same by, which is why there is one ceiling
// here and not a second one on the amount.
//
// A hundred of them is ten kilos of a food held per 100 g — OpenNutriTracker's
// "unrealistically high" threshold, reached without a second rule.
//
// The literal in LogFoodRequest's tag below has to match: struct tags cannot interpolate
// a constant. TestLogFood_rejectsMoreThanMaxServings pins the two together.
const MaxServings = 100

type LogFoodRequest struct {
	Name        string  `json:"name" validate:"required"`
	Brand       string  `json:"brand"`
	Meal        string  `json:"meal" validate:"required,oneof=breakfast lunch dinner snacks"`
	Calories    float64 `json:"calories" validate:"gte=0"`
	Protein     float64 `json:"protein" validate:"gte=0"`
	Carbs       float64 `json:"carbs" validate:"gte=0"`
	Fat         float64 `json:"fat" validate:"gte=0"`
	Fiber       float64 `json:"fiber" validate:"gte=0"`
	Servings    float64 `json:"servings" validate:"gte=0,lte=100"`
	ServingSize string  `json:"serving_size"`
	// The serving as a number plus its unit, carried so an edit can go on offering
	// entry by weight. Optional: clients older than this send neither.
	ServingQuantity float64   `json:"serving_quantity" validate:"gte=0"`
	ServingUnit     string    `json:"serving_unit" validate:"omitempty,oneof=g ml"`
	Barcode         string    `json:"barcode"`
	ImageURL        string    `json:"image_url"`
	LoggedAt        time.Time `json:"logged_at"`
	// LoggedOn is the calendar day the client files this under, YYYY-MM-DD. Optional:
	// omitted by clients older than the stored-day change, in which case the server
	// derives it from the account zone (see Handler.resolveDay).
	LoggedOn string `json:"logged_on"`
	// TZOffsetMinutes is the device's UTC offset at LoggedAt, which gives the entry its local
	// time of day. Omitted by older clients: the server derives it from the account zone.
	TZOffsetMinutes *int `json:"tz_offset_minutes" validate:"omitempty,gte=-1080,lte=1080"`
	// Own marks a food written by hand: it is kept in the user's own foods without a star.
	Own bool `json:"own"`
	// ClientID makes a create idempotent (POST only, ignored by PATCH/PUT): a lowercase UUID the
	// client made when the user tapped save.
	ClientID string `json:"client_id,omitempty"`
}

type SaveFoodRequest struct {
	Name        string  `json:"name" validate:"required"`
	Brand       string  `json:"brand"`
	Calories    float64 `json:"calories" validate:"gte=0"`
	Protein     float64 `json:"protein" validate:"gte=0"`
	Carbs       float64 `json:"carbs" validate:"gte=0"`
	Fat         float64 `json:"fat" validate:"gte=0"`
	Fiber       float64 `json:"fiber" validate:"gte=0"`
	ServingSize string  `json:"serving_size"`
	// See LogFoodRequest: the numeric serving, kept on the favourite so logging it
	// later can still offer weight.
	ServingQuantity float64 `json:"serving_quantity" validate:"gte=0"`
	ServingUnit     string  `json:"serving_unit" validate:"omitempty,oneof=g ml"`
	Barcode         string  `json:"barcode"`
}

// UpdateSettingsRequest is a PATCH: every field is a pointer so a nil (absent
// from the JSON) is distinguishable from an intentional 0. Only non-nil fields
// are applied — a partial update never zeroes the fields it omits (#37).
type UpdateSettingsRequest struct {
	WeightUnit    *string `json:"weight_unit" validate:"omitempty,oneof=lbs kg"`
	CalorieTarget *int    `json:"calorie_target" validate:"omitempty,gte=0"`
	ProteinTarget *int    `json:"protein_target" validate:"omitempty,gte=0"`
	CarbTarget    *int    `json:"carb_target" validate:"omitempty,gte=0"`
	FatTarget     *int    `json:"fat_target" validate:"omitempty,gte=0"`
	// Validated by loading it, not by a pattern: the only definition of a usable
	// zone is one the runtime can resolve (see controllers.ParseLocation).
	Timezone *string `json:"timezone"`
	// An explicit "" clears the name, which is why this one is not `required` and
	// why `omitempty` is load-bearing: it skips the length check for the empty
	// string, so clearing is always allowed however long the old name was. 60 is
	// MaxDisplayNameLen — a tag cannot reference the constant, so the two are
	// checked against each other by TestUpdateSettings_rejectsOverlongDisplayName.
	DisplayName *string `json:"display_name" validate:"omitempty,max=60"`
	// Onboarding answers. An explicit "" / 0 / [] clears one; absent leaves it. Equipment
	// slugs are checked (known, unique, at most MaxOnboardingEquipment) in the controller.
	Goal        *string   `json:"goal" validate:"omitempty,oneof=build_muscle get_stronger lose_weight stay_consistent"`
	Experience  *string   `json:"experience" validate:"omitempty,oneof=new some experienced"`
	DaysPerWeek *int      `json:"days_per_week" validate:"omitempty,gte=0,lte=7"`
	Equipment   *[]string `json:"equipment"`
	// Each is replaced whole when sent, and left alone when not.
	PlatesLbs    *PlateSet `json:"plates_lbs"`
	PlatesKg     *PlateSet `json:"plates_kg"`
	FoodHidden   *bool     `json:"food_hidden"`
	WeightHidden *bool     `json:"weight_hidden"`
	LessMotion   *bool     `json:"less_motion"`
	// true stamps onboarded_at with the server's clock; false or absent changes nothing.
	// There is no way to send a time, or to un-finish.
	OnboardingDone *bool `json:"onboarding_done"`
}

// StarterProgramRequest is the body of POST /programs/starter: the onboarding answers a starter
// plan is built from, and the id that makes a retry find the plan the first request made.
type StarterProgramRequest struct {
	ClientID    string   `json:"client_id" validate:"required"`
	Goal        string   `json:"goal" validate:"omitempty,oneof=build_muscle get_stronger lose_weight stay_consistent"`
	DaysPerWeek int      `json:"days_per_week" validate:"gte=2,lte=6"`
	Experience  string   `json:"experience" validate:"omitempty,oneof=new some experienced"`
	Equipment   []string `json:"equipment" validate:"max=12"`
}

type Program struct {
	ID        int64        `json:"id"`
	UID       string       `json:"uid,omitempty"`
	UserID    int64        `json:"user_id,omitempty"`
	Name      string       `json:"name"`
	Notes     string       `json:"notes"`
	CreatedAt time.Time    `json:"created_at"`
	Days      []ProgramDay `json:"days"`
	// Starter marks a starter plan, which does not count against the limit on routines.
	Starter bool `json:"starter,omitempty"`
	// CurrentDayIndex is which entry of Days is due today — computed, never
	// persisted, from WHICH day the most recent program workout was logged against
	// (workouts.program_day_id): the next workout day after it in cycle order,
	// wrapping past rest days (rest days are never "due") — see
	// ProgramStore.currentDayIndex. Advancing only on an actual logged workout
	// means there's no calendar-week alignment (a 6-day cycle repeats every 6 days
	// regardless of which weekday it lands on). Always a workout day's index when
	// the program has any; 0 for a program with no days (or only rest days).
	CurrentDayIndex int `json:"current_day_index"`
	// DoneDayIDs are the days already trained in the current round, computed beside
	// CurrentDayIndex by ProgramStore.roundProgress, which holds the definition.
	DoneDayIDs []int64 `json:"done_day_ids"`
}

// ProgramDay is one slot in a program's repeating cycle: either a workout day (its
// own ordered Exercises/Sets) or a rest day (Exercises always empty). Days repeat in
// OrderIndex order once the sequence is exhausted — see Program.CurrentDayIndex.
type ProgramDay struct {
	// UID means this row on every phone of the account.
	UID        string            `json:"uid,omitempty"`
	ID         int64             `json:"id,omitempty"`
	ProgramID  int64             `json:"program_id,omitempty"`
	OrderIndex int               `json:"order_index"`
	IsRestDay  bool              `json:"is_rest_day"`
	Name       string            `json:"name"`
	Exercises  []ProgramExercise `json:"exercises"`
	// ClientID names a day added on its own, so the app can match a retried add to its row.
	ClientID string `json:"client_id,omitempty"`
}

type ProgramExercise struct {
	UID          string `json:"uid,omitempty"`
	ID           int64  `json:"id,omitempty"`
	ProgramDayID int64  `json:"program_day_id,omitempty"`
	ExerciseID   int64  `json:"exercise_id"`
	OrderIndex   int    `json:"order_index,omitempty"`
	Notes        string `json:"notes"`
	RestSeconds  int    `json:"rest_seconds"`
	// SupersetGroup is a label scoped to one program day; null when not in a superset.
	SupersetGroup *int         `json:"superset_group"`
	Exercise      Exercise     `json:"exercise"`
	Sets          []ProgramSet `json:"sets"`
	// ClientID: see ProgramDay.ClientID.
	ClientID string `json:"client_id,omitempty"`
}

type ProgramSet struct {
	UID               string  `json:"uid,omitempty"`
	ID                int64   `json:"id,omitempty"`
	ProgramExerciseID int64   `json:"program_exercise_id,omitempty"`
	SetNumber         int     `json:"set_number"`
	TargetReps        int     `json:"target_reps"`
	TargetWeight      float64 `json:"target_weight"`
	TargetDuration    int     `json:"target_duration"` // seconds
	TargetDistance    float64 `json:"target_distance"` // meters
	// Pending auto-progression suggestion (#40) — nil when none. The user approves
	// it on the routine, which copies suggested_* into target_*. SuggestedIsPR marks
	// the set as also an all-time best (drives the 🏆 flair).
	SuggestedWeight *float64 `json:"suggested_weight,omitempty"`
	SuggestedReps   *int     `json:"suggested_reps,omitempty"`
	SuggestedIsPR   bool     `json:"suggested_is_pr,omitempty"`
}

// MaxProgramRows bounds the TOTAL number of rows (days + exercises + sets combined)
// a CreateProgramRequest can insert in one transaction — enforced by the
// struct-level validation registered in controllers/programs.go's init(). Days/
// Exercises/Sets each also carry their own max=500 per-list cap below as a
// belt-and-suspenders bound, but a program nests three levels (Days x Exercises x
// Sets), so those alone don't bound the product (500 x 500 x 500 rows) — see
// MaxWorkoutSets above for the two-level version of this same reasoning.
// insertProgramDays (program.go) issues one tx.Exec per row inside a single
// transaction holding the process's only SQLite connection (db.DB.SetMaxOpenConns(1)).
const MaxProgramRows = 2000

type CreateProgramRequest struct {
	Name  string                `json:"name" validate:"required"`
	Notes string                `json:"notes"`
	Days  []CreateProgramDayReq `json:"days" validate:"max=500,dive"`
	// DayIDsKnown marks a client that round-trips day ids (CreateProgramDayReq.ID)
	// on update. Update falls back to positional day matching for id-less requests
	// (clients predating the id round-trip), but request content alone can't
	// distinguish such a client from a modern one that deleted every existing day
	// and added only new ones — zero ids either way. Without this flag that edit
	// would positionally re-attribute the deleted days' workout history to the
	// brand-new days (see ProgramStore.Update). Ignored on create.
	DayIDsKnown bool `json:"day_ids_known"`
	// LegacySupersets is set by the handler, never decoded, when no exercise in an update
	// carries superset_group: a client predating supersets. Update then keeps each kept day's
	// stored labels (carrySupersetGroups) instead of reading the absent field as "unlink".
	LegacySupersets bool `json:"-"`
}

// CreateProgramDayReq is one Day in a program's cycle. Exercises is ignored (and
// should be empty) when IsRestDay is true.
type CreateProgramDayReq struct {
	// ID ties this request day back to an existing program_days row on update (0 =
	// new day). Position alone can't distinguish "renamed day 0" from "deleted day
	// 0", so without it any reorder or mid-list removal would silently re-attribute
	// the program's workout history (workouts.program_day_id) to the wrong days —
	// see ProgramStore.Update. Ignored on create.
	ID        int64                      `json:"id"`
	IsRestDay bool                       `json:"is_rest_day"`
	Name      string                     `json:"name"`
	Exercises []CreateProgramExerciseReq `json:"exercises" validate:"max=500,dive"`
}

type CreateProgramExerciseReq struct {
	ExerciseID  int64  `json:"exercise_id" validate:"required"`
	Notes       string `json:"notes"`
	RestSeconds int    `json:"rest_seconds"`
	// Omitted by clients predating supersets: a create stores NULL, an update keeps
	// what was stored (CreateProgramRequest.LegacySupersets).
	SupersetGroup *int                  `json:"superset_group" validate:"omitempty,gte=1,lte=999"`
	Sets          []CreateProgramSetReq `json:"sets" validate:"max=500,dive"`
}

type CreateProgramSetReq struct {
	SetNumber    int     `json:"set_number"`
	TargetReps   int     `json:"target_reps"`
	TargetWeight float64 `json:"target_weight"`
	// Cardio and timed sets: seconds and meters. Omitted by older clients, which read as 0.
	TargetDuration int     `json:"target_duration" validate:"gte=0,lte=86400"`
	TargetDistance float64 `json:"target_distance" validate:"gte=0,lte=1000000"`
}

type DailyStats struct {
	Date          string  `json:"date"`
	TotalCalories float64 `json:"total_calories"`
	TotalProtein  float64 `json:"total_protein"`
	TotalCarbs    float64 `json:"total_carbs"`
	TotalFat      float64 `json:"total_fat"`
	TotalFiber    float64 `json:"total_fiber"`
	WorkoutCount  int     `json:"workout_count"`
}

// ActiveSessionRequest is the body of PUT /active-session.
type ActiveSessionRequest struct {
	Data string `json:"data" binding:"required"`
}

// ExerciseCacheStatus is what GET /admin/seed-status reports. The last pass's times and
// failure are kept in the database, so they survive a restart; NextAttemptAt and Syncing
// are this process's own.
type ExerciseCacheStatus struct {
	Count         int        `json:"count"`
	Syncing       bool       `json:"syncing"`
	LastSyncedAt  *time.Time `json:"last_synced_at"`
	LastAttemptAt *time.Time `json:"last_attempt_at"`
	NextAttemptAt *time.Time `json:"next_attempt_at"`
	LastFailed    bool       `json:"last_failed"`
	LastFailure   *string    `json:"last_failure"`
	// CatalogSource is where the last clean pass read the catalog from: "built-in", or
	// "snapshot:<base URL>". CatalogGeneratedAt is when that copy was generated, when it
	// said. Both are null until a clean pass has recorded them.
	CatalogSource      *string    `json:"catalog_source"`
	CatalogGeneratedAt *time.Time `json:"catalog_generated_at"`
	// CatalogManifestSource is the API base the snapshot behind CatalogGeneratedAt was
	// built from, so a stamp is only compared with a manifest of the same catalog.
	CatalogManifestSource *string `json:"-"`
}
