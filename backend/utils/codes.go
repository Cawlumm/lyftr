package utils

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// Clients key their own wording on Code.ID; the sentence stays for older clients and curl.
// The id, status and English template live here and nowhere else.
type Code struct {
	ID     string
	Status int
	text   string
}

var registry = map[string]Code{}

func define(id string, status int, text string) Code {
	if _, dup := registry[id]; dup {
		panic("utils: duplicate error code " + id)
	}
	c := Code{ID: id, Status: status, text: text}
	registry[id] = c
	return c
}

var placeholder = regexp.MustCompile(`\{\{(\w+)\}\}`)

// Message renders the code's English sentence.
func (c Code) Message(params map[string]any) string {
	return placeholder.ReplaceAllStringFunc(c.text, func(m string) string {
		name := placeholder.FindStringSubmatch(m)[1]
		v, ok := params[name]
		if !ok {
			return m
		}
		switch x := v.(type) {
		case string:
			if name == "field" {
				return label(x)
			}
			return x
		case json.Number:
			digits := uint64(0)
			if i := strings.Index(string(x), "."); i != -1 {
				digits = uint64(len(x) - i - 1)
			}
			f, _ := strconv.ParseFloat(string(x), 64)
			return translator.FmtNumber(f, digits)
		default:
			return fmt.Sprint(x)
		}
	})
}

var (
	CodeValidationFailed           = define("VALIDATION_FAILED", 422, "Some of the details you entered aren't valid.")
	CodeInvalidCredentials         = define("INVALID_CREDENTIALS", 401, "Invalid email or password.")
	CodeEmailTaken                 = define("EMAIL_TAKEN", 409, "That email is already registered.")
	CodeRegistrationClosed         = define("REGISTRATION_CLOSED", 403, "Registration is closed on this server.")
	CodeInviteCodeInvalid          = define("INVITE_CODE_INVALID", 403, "That invite code isn't valid.")
	CodeConsentRequired            = define("CONSENT_REQUIRED", 422, "You need to agree to the Terms and Privacy policy to create an account.")
	CodeResetCodeInvalid           = define("RESET_CODE_INVALID", 400, "That code isn't right or has run out. Check it, or ask for a new one.")
	CodePasswordNotChanged         = define("PASSWORD_NOT_CHANGED", 503, "Your password was not changed. Other devices have been signed out. Try again in a moment.")
	CodePasswordChangeUnsure       = define("PASSWORD_CHANGE_UNSURE", 503, "We couldn't tell whether your password changed. Other devices have been signed out. If the new one doesn't work, use the old one.")
	CodeSignInUnavailable          = define("SIGN_IN_UNAVAILABLE", 503, "Signing in isn't possible right now. Try again in a moment.")
	CodeSocialNotOffered           = define("SOCIAL_NOT_OFFERED", 404, "This server doesn't offer that way to sign in.")
	CodeSocialInvalid              = define("SOCIAL_SIGN_IN_INVALID", 401, "That sign-in didn't work or has run out. Please try again.")
	CodeSocialUnreachable          = define("SOCIAL_PROVIDER_UNREACHABLE", 503, "The sign-in service can't be reached. Try again in a moment.")
	CodeSocialAccountExists        = define("SOCIAL_ACCOUNT_EXISTS", 409, "There is already an account with this email address. To connect the two, enter its password. If you have none, set one by email first.")
	CodeSocialEmailMissing         = define("SOCIAL_EMAIL_MISSING", 422, "No confirmed email address came with that sign-in. Create an account with an email and a password instead.")
	CodeSocialOtherAccount         = define("SOCIAL_OTHER_ACCOUNT", 403, "That sign-in belongs to a different account.")
	CodePasswordTooLong            = define("PASSWORD_TOO_LONG", 400, "Password must be 72 bytes or fewer — accented letters and emoji count for more than one.")
	CodePasswordUnchanged          = define("PASSWORD_UNCHANGED", 400, "Your new password must be different from your current one.")
	CodeWrongCurrentPassword       = define("WRONG_CURRENT_PASSWORD", 401, "Your current password is incorrect.")
	CodeAccountNotFound            = define("ACCOUNT_NOT_FOUND", 401, "That account no longer exists.")
	CodePasswordChangedElsewhere   = define("PASSWORD_CHANGED_ELSEWHERE", 409, "Your password was changed elsewhere. Please try again.")
	CodePasswordChangedSignIn      = define("PASSWORD_CHANGED_SIGN_IN_AGAIN", 401, "Your password changed. Please sign in again.")
	CodeEmailChangedSignIn         = define("EMAIL_CHANGED_SIGN_IN_AGAIN", 401, "Your email changed. Please sign in again.")
	CodeSignInRequired             = define("SIGN_IN_REQUIRED", 401, "You need to sign in to do that.")
	CodeSessionInvalid             = define("SESSION_INVALID", 401, "Your session isn't valid. Please sign in again.")
	CodeSessionExpired             = define("SESSION_EXPIRED", 401, "Your session expired. Please sign in again.")
	CodeWrongTokenType             = define("WRONG_TOKEN_TYPE", 401, "That token can't be used here.")
	CodeAdminRequired              = define("ADMIN_REQUIRED", 403, "Only an administrator can do that.")
	CodeDemoAccountProtected       = define("DEMO_ACCOUNT_PROTECTED", 403, "The demo account can't be changed or deleted.")
	CodeInternalError              = define("INTERNAL_ERROR", 500, "Something went wrong on the server.")
	CodeDatabaseBusy               = define("DATABASE_BUSY", 503, "The database is busy. Try again in a moment.")
	CodeRateLimited                = define("RATE_LIMITED", 429, "Too many requests. Wait a moment and try again.")
	codeRequired                   = define("REQUIRED", 422, "{{field}} is a required field.")
	codeInvalidEmail               = define("INVALID_EMAIL", 422, "{{field}} must be a valid email address.")
	codeTooShort                   = define("TOO_SHORT", 422, "{{field}} must be at least {{min}} characters in length.")
	codeTooLong                    = define("TOO_LONG", 422, "{{field}} must be a maximum of {{max}} characters in length.")
	codeTooManyItems               = define("TOO_MANY_ITEMS", 422, "{{field}} must contain at maximum {{max}} items.")
	codeBelowMinimum               = define("BELOW_MINIMUM", 422, "{{field}} must be {{min}} or greater.")
	codeNotAboveMinimum            = define("NOT_ABOVE_MINIMUM", 422, "{{field}} must be greater than {{min}}.")
	codeAboveMaximum               = define("ABOVE_MAXIMUM", 422, "{{field}} must be {{max}} or less.")
	codeNotAnOption                = define("NOT_AN_OPTION", 422, "{{field}} must be one of: {{options}}.")
	codeTooManyWorkoutSets         = define("TOO_MANY_WORKOUT_SETS", 422, "A workout can't have more than {{max}} sets.")
	codeSupersetNotContiguous      = define("SUPERSET_NOT_CONTIGUOUS", 422, "Exercises in a superset must be next to each other.")
	codeTooManyProgramRows         = define("TOO_MANY_PROGRAM_ROWS", 422, "A program can't have more than {{max}} days, exercises and sets combined.")
	codeInvalidField               = define("INVALID_FIELD", 422, "{{field}} isn't valid.")
	CodeInvalidID                  = define("INVALID_ID", 400, "That id isn't valid.")
	CodeInvalidExerciseID          = define("INVALID_EXERCISE_ID", 400, "That exercise id isn't valid.")
	CodeInvalidProgramID           = define("INVALID_PROGRAM_ID", 400, "That program id isn't valid.")
	CodeInvalidWorkoutID           = define("INVALID_WORKOUT_ID", 400, "That workout id isn't valid.")
	CodeEntryNotFound              = define("ENTRY_NOT_FOUND", 404, "That entry no longer exists.")
	CodeSavedFoodNotFound          = define("SAVED_FOOD_NOT_FOUND", 404, "That saved food no longer exists.")
	CodeExerciseNotFound           = define("EXERCISE_NOT_FOUND", 404, "That exercise no longer exists.")
	CodeProgramNotFound            = define("PROGRAM_NOT_FOUND", 404, "That program no longer exists.")
	CodeWorkoutNotFound            = define("WORKOUT_NOT_FOUND", 404, "That workout no longer exists.")
	CodeExerciseNameTaken          = define("EXERCISE_NAME_TAKEN", 409, "You already have an exercise called {{name}}.")
	CodeExerciseNotCustom          = define("EXERCISE_NOT_CUSTOM", 403, "Only exercises you created can be changed.")
	CodeInvalidTaxonomy            = define("INVALID_TAXONOMY", 422, "{{field}} isn't one of the known values.")
	CodeCustomExerciseLimit        = define("CUSTOM_EXERCISE_LIMIT", 409, "You can have up to {{limit}} custom exercises. Archive one to make room.")
	CodeInstructionsTooMany        = define("INSTRUCTIONS_TOO_MANY", 422, "An exercise can have up to {{max}} steps.")
	CodeInstructionTooLong         = define("INSTRUCTION_TOO_LONG", 422, "Each step must be {{max}} characters or fewer.")
	CodeInstructionControlChars    = define("INSTRUCTION_CONTROL_CHARS", 422, "A step can't contain line breaks or other control characters.")
	CodeInstructionsTextTooLong    = define("INSTRUCTIONS_TEXT_TOO_LONG", 422, "Instructions must be {{max}} characters or fewer.")
	CodeStarterUnavailable         = define("STARTER_UNAVAILABLE", 422, "We couldn't build a starter plan from the exercises available. You can create your own program.")
	CodeInvalidClientID            = define("INVALID_CLIENT_ID", 422, "That request id isn't valid.")
	CodeEntryDeleted               = define("ENTRY_DELETED", 410, "That entry was deleted.")
	CodeWorkoutDeleted             = define("WORKOUT_DELETED", 410, "That workout was deleted.")
	CodeInvalidMergeTarget         = define("INVALID_MERGE_TARGET", 400, "Choose a different exercise to merge into.")
	CodePhotoInvalid               = define("PHOTO_INVALID", 422, "That file isn't a photo Lyftr can read. Use a JPEG, PNG or WebP.")
	CodePhotoTooLarge              = define("PHOTO_TOO_LARGE", 413, "That photo is too large. Use one under 10 MB and 26 megapixels.")
	CodePhotoBusy                  = define("PHOTO_BUSY", 503, "The server is busy with other photos. Try again in a moment.")
	CodeSyncDocumentInvalid        = define("SYNC_DOCUMENT_INVALID", 422, "This server can't read one of the entries this phone sent.")
	CodeSyncDocumentTooLarge       = define("SYNC_DOCUMENT_TOO_LARGE", 413, "One of the entries this phone sent is too large.")
	CodeSyncClockAhead             = define("SYNC_CLOCK_AHEAD", 422, "The date on this phone and the date on the server are more than two days apart. Check the phone's date and time.")
	CodeSyncAccountFull            = define("SYNC_ACCOUNT_FULL", 413, "Your account has no room for more. Everything is still on this phone.")
	CodeSubscriptionRequired       = define("SUBSCRIPTION_REQUIRED", 402, "Your plan has ended.")
	CodeUnknownExercises           = define("UNKNOWN_EXERCISES", 400, "One or more of those exercises no longer exist.")
	CodeImportNoFile               = define("IMPORT_FILE_MISSING", 400, "Choose a file to import.")
	CodeImportUnknownFormat        = define("IMPORT_FORMAT_UNKNOWN", 422, "Lyftr can't read that file. Use a workout history CSV with one row per set, such as a Lyftr export.")
	CodeImportTooLarge             = define("IMPORT_FILE_TOO_LARGE", 413, "That file is too large. Use one under 20 MB.")
	CodeImportTooComplex           = define("IMPORT_FILE_TOO_COMPLEX", 422, "That file has more columns, workouts or exercises than Lyftr can import.")
	CodeImportDateOrderRequired    = define("IMPORT_DATE_ORDER_REQUIRED", 400, "Say whether the dates in that file are day first or month first.")
	CodeImportDateOrderConflict    = define("IMPORT_DATE_ORDER_CONFLICT", 422, "The dates in that file mix day-first and month-first, so Lyftr can't tell which is right.")
	CodeImportEmpty                = define("IMPORT_FILE_EMPTY", 422, "That file has no workouts in it.")
	CodeImportUnitRequired         = define("IMPORT_UNIT_REQUIRED", 400, "Say whether the weights in that file are in kg or lb.")
	CodeImportDistanceUnitRequired = define("IMPORT_DISTANCE_UNIT_REQUIRED", 400, "Say whether the distances in that file are in km or mi.")
	CodeImportOptionsInvalid       = define("IMPORT_OPTIONS_INVALID", 400, "The import choices weren't valid.")
	CodeImportUnmapped             = define("IMPORT_EXERCISES_UNMAPPED", 400, "Some exercises in that file still need a choice.")
	CodeInvalidExportFormat        = define("INVALID_EXPORT_FORMAT", 400, "Format must be json or csv.")
	CodeRestoreDuplicateID         = define("RESTORE_DUPLICATE_ID", 409, "Two different entries in that file have the same id, so one was left out.")
	CodeRestoreNotExport           = define("RESTORE_NOT_EXPORT", 400, "That file isn't a Lyftr export.")
	CodeRestoreTooLarge            = define("RESTORE_TOO_LARGE", 413, "That backup is too large to restore. The limit is 20 MB.")
	CodeRestoreCatalogNotReady     = define("RESTORE_CATALOG_NOT_READY", 503, "The server is still loading its exercise list. Try again shortly.")
	CodeInvalidDate                = define("INVALID_DATE", 400, "Date must be in YYYY-MM-DD format.")
	CodeInvalidLoggedOn            = define("INVALID_LOGGED_ON", 400, "Logged on must be in YYYY-MM-DD format.")
	CodeInvalidFromDate            = define("INVALID_FROM_DATE", 400, "From must be in YYYY-MM-DD format.")
	CodeInvalidToDate              = define("INVALID_TO_DATE", 400, "To must be in YYYY-MM-DD format.")
	CodeFoodNameTooLong            = define("FOOD_NAME_TOO_LONG", 400, "Name must be {{max}} characters or fewer.")
	CodeFoodBrandTooLong           = define("FOOD_BRAND_TOO_LONG", 400, "Brand must be {{max}} characters or fewer.")
	CodeServingSizeTooLong         = define("SERVING_SIZE_TOO_LONG", 400, "Serving size must be {{max}} characters or fewer.")
	CodeBarcodeTooLong             = define("BARCODE_TOO_LONG", 400, "Barcode must be {{max}} characters or fewer.")
	CodeImageURLTooLong            = define("IMAGE_URL_TOO_LONG", 400, "Image URL must be {{max}} characters or fewer.")
	CodeSearchTermRequired         = define("SEARCH_TERM_REQUIRED", 400, "A search term is required.")
	CodeInvalidBarcode             = define("INVALID_BARCODE", 400, "That barcode isn't valid.")
	CodeProductNotFound            = define("PRODUCT_NOT_FOUND", 404, "No product matched that barcode.")
	CodeFoodDatabaseTimeout        = define("FOOD_DATABASE_TIMEOUT", 503, "The food database didn't respond in time. Try again.")
	CodeFoodDatabaseUnreachable    = define("FOOD_DATABASE_UNREACHABLE", 503, "Couldn't reach the food database.")
	CodeFoodSearchUnavailable      = define("FOOD_SEARCH_UNAVAILABLE", 503, "Food search is temporarily unavailable.")
	CodeBarcodeLookupUnavailable   = define("BARCODE_LOOKUP_UNAVAILABLE", 503, "Barcode lookup is temporarily unavailable.")
	CodeNoExerciseCatalog          = define("NO_EXERCISE_CATALOG", 400, "This server has no exercise catalog configured.")
	CodeCatalogUnreachable         = define("EXERCISE_CATALOG_UNREACHABLE", 503, "Couldn't reach the exercise catalog.")
	CodeExerciseSyncRunning        = define("EXERCISE_SYNC_RUNNING", 409, "An exercise sync is already running. Try again when it finishes.")
	CodeExerciseCatalogShrank      = define("EXERCISE_CATALOG_SHRANK", 409, "The exercise catalog lists far fewer exercises than this server holds, so none were removed. If that is right, a server operator can confirm it with confirm_removals=true.")
	CodeDisplayNameControlChars    = define("DISPLAY_NAME_CONTROL_CHARS", 400, "A name can't contain line breaks or other control characters.")
	CodeTimezoneEmpty              = define("TIMEZONE_EMPTY", 400, "Timezone can't be empty.")
	CodeUnknownTimezone            = define("UNKNOWN_TIMEZONE", 400, "Unknown timezone: {{timezone}}.")
	codeNotANumber                 = define("NOT_A_NUMBER", 400, "{{field}} must be a number.")
	codeNotText                    = define("NOT_TEXT", 400, "{{field}} must be text.")
	codeNotTrueOrFalse             = define("NOT_TRUE_OR_FALSE", 400, "{{field}} must be true or false.")
	codeNotAList                   = define("NOT_A_LIST", 400, "{{field}} must be a list.")
	codeNotAnObject                = define("NOT_AN_OBJECT", 400, "{{field}} must be an object.")
	codeBodyWrongType              = define("BODY_WRONG_TYPE", 400, "The request body had a field of the wrong type.")
	codeBodyNotJSON                = define("BODY_NOT_JSON", 400, "The request body wasn't valid JSON.")
	codeBodyEmpty                  = define("BODY_EMPTY", 400, "The request body was empty.")
	codeBodyUnreadable             = define("BODY_UNREADABLE", 400, "The request couldn't be read.")
	codeBodyTooLarge               = define("BODY_TOO_LARGE", 413, "The request is too large.")
	codeInvalidFields              = define("INVALID_FIELDS", 400, "Some of the details you entered aren't valid.")
)

// Raised by the validator for a whole request, and by the handlers that find the same thing only
// once they see what is stored.
var (
	CodeTooManyProgramRows    = codeTooManyProgramRows
	CodeSupersetNotContiguous = codeSupersetNotContiguous
	CodeRequired              = codeRequired
	CodeTooManyWorkoutSets    = codeTooManyWorkoutSets
)
