package config

import (
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/Cawlumm/lyftr-backend/firebaseauth"
	"github.com/Cawlumm/lyftr-backend/mail"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/oedb"
	"github.com/Cawlumm/lyftr-backend/social"
	"github.com/joho/godotenv"
)

type Config struct {
	Port       string
	DBType     string // only SQLite exists; see DBTypeWarning
	DBPath     string // sqlite only
	DBHost     string // read, never used
	DBPort     string
	DBName     string
	DBUser     string
	DBPassword string
	JWTSecret  string
	JWTExpiry  string
	CORSOrigin string
	Env        string
	Version    string

	// TrustedProxies are the network hops allowed to supply forwarded client-IP
	// headers, resolved from TRUSTED_PROXIES by ResolveTrustedProxies. Empty means trust
	// none; never add a client/LAN range to it.
	TrustedProxies []string

	// Registration is who may create an account: RegistrationOpen, RegistrationClosed,
	// or RegistrationFirstUser (open only while the users table is empty).
	Registration string
	// OEDBCatalogURLs are the static snapshot bases the catalog pass reads, in order; empty
	// means the list inside the binary, unless CatalogOff. See ResolveCatalogURLs.
	OEDBCatalogURLs []string
	CatalogOff      bool

	// DemoMode seeds the demo account and its 8 weeks of sample data. Off outside
	// development: the credentials are published in the README, so an instance that
	// seeds them has a known-password account whatever Registration says.
	DemoMode bool

	// InviteCode, when set, is required at registration. Unset means no gate.
	InviteCode string
	// TermsURL and PrivacyURL, both set or both empty. Set means registration asks for
	// consent and records when it was given.
	TermsURL   string
	PrivacyURL string

	// PhoneSync lets the phones of one account keep each other in step through this server
	// (POST /api/v1/sync). Off by default.
	PhoneSync bool
	// PhonePhotos lets them also keep the photos of their own exercises there (phone-photos). Only with
	// PhoneSync. Off by default; turning it off again stops new photos only.
	PhonePhotos bool
	// PhotoUploadDailyLimit is how many photos one account may put there in a day, counted in the
	// database. Unset is 60, and 0 is no limit.
	PhotoUploadDailyLimit int
	// PhonesOnly leaves of the API what a phone with its own data needs, accounts and sync, and nothing
	// else. It turns PhoneSync on. Off by default.
	PhonesOnly bool
	// FirestoreProject is the Google project whose Firestore holds the accounts, instead of SQLite. Only
	// with PhonesOnly, and only in a program built with the tag firestore. Unset means SQLite.
	FirestoreProject string
	// FirestoreDatabase is the database in it, which has another name after a restore.
	FirestoreDatabase string

	// AccountLogin is who keeps the passwords: LoginOwn, this server, or LoginFirebase, Google's Firebase
	// Authentication. Only the second has the two fields after it.
	AccountLogin string
	Firebase     firebaseauth.Config
	// FirebaseProviders is which of Apple and Google people can sign in with through Firebase.
	FirebaseProviders []string

	// Social is whether people can sign in with Apple or Google. Off by default.
	Social social.Config

	// Mail is the operator's mail server, for sending a code to somebody who lost their password. Unset
	// means none, and the reset-password command is the way back in.
	Mail mail.Config
	// MailDailyLimit is how many messages may leave in a day.
	MailDailyLimit int
	// What one day may cost, counted in the database. Each is off at 0, which unset is: SIGNUP_DAILY_LIMIT new
	// accounts in all, SIGNUP_NETWORK_DAILY_LIMIT from one network (middleware.Network), and for one account
	// SYNC_READ_DAILY_LIMIT parcels read for its phones and EXPORT_DAILY_LIMIT exports.
	SignupDailyLimit, SignupNetworkDailyLimit, SyncReadDailyLimit, ExportDailyLimit int
	// PublicURL is where people reach this server, for the link that it mails itself (ACCOUNT_LOGIN=firebase
	// with a mail server). No path and no slash at the end.
	PublicURL string

	// Shop is set on a hosted service that sells Pro: its sessions come with the account's shop_id. Only
	// with PhonesOnly. Off by default, and always on a server of one's own.
	Shop bool
	// RoutineLimitFrom is the launch date: accounts made from then on have a limit on their own programs and
	// exercises. Zero, which unset is, means no account has one. Only with Shop.
	RoutineLimitFrom time.Time
	// Free is what is free without Pro, sent to the apps, which know no numbers of their own. Empty without Shop.
	Free models.FreeLimits
	// RevenueCatProject and RevenueCatKey, both set or both empty, are what deletes the customer of a
	// deleted account at the payment company. Without them that stays noted.
	RevenueCatProject, RevenueCatKey string
}

// MinInviteCodeLength is the shortest INVITE_CODE accepted: a guessable code is worse than none.
const MinInviteCodeLength = 16

// ValidateAccessOptions checks INVITE_CODE, TERMS_URL and PRIVACY_URL as a set. Unset is
// always valid (no gate, no consent step); anything half-configured is an error, never a
// quiet fallback to open.
func ValidateAccessOptions(invite, terms, privacy string) error {
	if invite != "" && len(invite) < MinInviteCodeLength {
		return fmt.Errorf("INVITE_CODE must be at least %d characters (or unset it for no invite gate)", MinInviteCodeLength)
	}
	if (terms == "") != (privacy == "") {
		return fmt.Errorf("TERMS_URL and PRIVACY_URL must be set together")
	}
	for name, v := range map[string]string{"TERMS_URL": terms, "PRIVACY_URL": privacy} {
		if v == "" {
			continue
		}
		if strings.IndexFunc(v, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) >= 0 {
			return fmt.Errorf("%s must not contain spaces or control characters, got %q", name, v)
		}
		u, err := url.Parse(v)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return fmt.Errorf("%s must be an http(s) URL, got %q", name, v)
		}
	}
	return nil
}

const (
	RegistrationOpen      = "open"
	RegistrationClosed    = "closed"
	RegistrationFirstUser = "first-user"
)

var registrationModes = []string{RegistrationOpen, RegistrationClosed, RegistrationFirstUser}

// DemoEmail is the seeded demo account. Its password is published in the README, so it
// lives here, below both the seed and the database layer that must keep it out of the
// admin role.
const DemoEmail = "demo@lyftr.local"

// IsDemoEmail reports whether an address is the demo account's, however it is capitalised.
func IsDemoEmail(email string) bool { return strings.EqualFold(email, DemoEmail) }

var C *Config

// buildVersion is set at build time via:
//
//	-ldflags "-X github.com/Cawlumm/lyftr-backend/config.buildVersion=$VERSION"
//
// where the Dockerfiles pass the git tag as the VERSION build-arg. It falls back
// to "dev" for local/untagged builds. If you rename this var or the package, also
// update backend/build.sh (the shared ldflags) and the version-smoke CI job, or the
// injection will silently no-op and ship "dev".
var buildVersion = "dev"

// Version returns the build-time version. Unlike C.Version it needs no Load(),
// so the --version flag can report it without touching env or the database.
func Version() string { return buildVersion }

func Load() {
	_ = godotenv.Load()

	env := getEnv("ENV", "development")

	C = &Config{
		Port:       getEnv("PORT", "3000"),
		DBType:     getEnv("DB_TYPE", "sqlite"),
		DBPath:     getEnv("DB_PATH", "./data/lyftr.db"),
		DBHost:     getEnv("DB_HOST", "localhost"),
		DBPort:     getEnv("DB_PORT", "5432"),
		DBName:     getEnv("DB_NAME", "lyftr"),
		DBUser:     getEnv("DB_USER", "postgres"),
		DBPassword: getEnv("DB_PASSWORD", ""),
		JWTSecret:  getEnv("JWT_SECRET", "change-me-in-production-min-32-chars!!"),
		JWTExpiry:  getEnv("JWT_EXPIRY", "3600"),
		CORSOrigin: getEnv("CORS_ORIGIN", "http://localhost:5173"),
		Env:        env,
		Version:    buildVersion,

		Registration: getEnv("REGISTRATION", RegistrationOpen),
		// Opt-in everywhere, including development. This used to default to
		// `env == "development"`, and ENV itself defaults to "development" — so running
		// the binary without setting either seeded demo@lyftr.local with a password
		// published in the docs. Every real deployment already names this explicitly
		// (compose sets DEMO_MODE=${DEMO_MODE:-false}, fly.toml sets it true), and the
		// configuration docs already stated the default was false, so this makes the
		// code agree with what was published rather than changing the contract.
		//
		// It also decides the one-tap demo button on the login screen, via demo_mode on
		// /api/v1/info: the button follows the account because it reads the same flag.
		DemoMode: getEnvBool("DEMO_MODE", false),

		InviteCode: strings.TrimSpace(os.Getenv("INVITE_CODE")),
		TermsURL:   strings.TrimSpace(os.Getenv("TERMS_URL")),
		PrivacyURL: strings.TrimSpace(os.Getenv("PRIVACY_URL")),
	}

	if w := DBTypeWarning(C.DBType, C.DBPath); w != "" {
		log.Print(w)
	}

	C.TrustedProxies = ResolveTrustedProxies(os.Getenv("TRUSTED_PROXIES"))
	if C.Env == "production" && strings.TrimSpace(os.Getenv("TRUSTED_PROXIES")) == "" {
		log.Print(UnsetTrustedProxiesNotice)
	}

	if os.Getenv("OEDB_BASE_URL") != "" {
		log.Print(IgnoredBaseURLNotice)
	}
	urls, off, err := ResolveCatalogURLs(os.Getenv("OEDB_CATALOG_URLS"))
	if err != nil {
		log.Fatalf("OEDB_CATALOG_URLS: %v", err)
	}
	C.OEDBCatalogURLs, C.CatalogOff = urls, off

	if err := CheckJWTSecret(C.Env, C.JWTSecret); err != nil {
		log.Fatal(err)
	}
	if w := JWTSecretWarning(C.Env, C.JWTSecret); w != "" {
		log.Print(w)
	}

	// Refuse to start on a typo rather than falling back to open. REGISTRATION=frst-user
	// silently meaning "anyone may sign up" is the one failure mode that leaves someone
	// believing their instance is locked down when it is not.
	if !ValidRegistration(C.Registration) {
		log.Fatalf("REGISTRATION must be one of %v, got %q", registrationModes, C.Registration)
	}

	if err := ValidateAccessOptions(C.InviteCode, C.TermsURL, C.PrivacyURL); err != nil {
		log.Fatal(err)
	}

	if C.PhoneSync, err = parseSwitch(os.Getenv("PHONE_SYNC")); err != nil {
		log.Fatalf("PHONE_SYNC: %v", err)
	}

	if C.PhonesOnly, err = parseSwitch(os.Getenv("PHONES_ONLY")); err != nil {
		log.Fatalf("PHONES_ONLY: %v", err)
	}
	C.FirestoreProject, C.FirestoreDatabase = os.Getenv("FIRESTORE_PROJECT"), getEnv("FIRESTORE_DATABASE", "(default)")
	if C.FirestoreProject != "" {
		if err := checkFirestore(C.PhonesOnly, os.Getenv("TRUSTED_PROXIES")); err != nil {
			log.Fatal(err)
		}
	}
	if C.PhonesOnly {
		C.PhoneSync = true
		if err := checkPhonesOnly(C); err != nil {
			log.Fatal(err)
		}
	}

	if C.PhonePhotos, C.PhotoUploadDailyLimit, err = readPhotos(C.PhoneSync, os.Getenv); err != nil {
		log.Fatal(err)
	}

	if C.Social, err = social.Read(os.Getenv); err != nil {
		log.Fatal(err)
	}

	if C.Mail, C.MailDailyLimit, err = readMail(os.Getenv); err != nil {
		log.Fatal(err)
	}

	for _, l := range []struct {
		name string
		to   *int
	}{{"SIGNUP_DAILY_LIMIT", &C.SignupDailyLimit}, {"SIGNUP_NETWORK_DAILY_LIMIT", &C.SignupNetworkDailyLimit}, {"SYNC_READ_DAILY_LIMIT", &C.SyncReadDailyLimit}, {"EXPORT_DAILY_LIMIT", &C.ExportDailyLimit}} {
		if *l.to, err = readDaily(os.Getenv(l.name)); err != nil {
			log.Fatalf("%s: %v", l.name, err)
		}
	}

	if err := readLogin(C, os.Getenv); err != nil {
		log.Fatal(err)
	}

	if err := readShop(C, os.Getenv); err != nil {
		log.Fatal(err)
	}

	if C.Registration == RegistrationFirstUser && C.DemoMode {
		log.Printf("WARNING: REGISTRATION=first-user with DEMO_MODE=true — the seeded demo " +
			"account already occupies the users table, so registration will never open. " +
			"Set DEMO_MODE=false to claim the first account yourself.")
	}
}

// IgnoredBaseURLNotice is logged once at startup when OEDB_BASE_URL is still set.
const IgnoredBaseURLNotice = "OEDB_BASE_URL is ignored: the hosted open-exercise-db API is retired and Lyftr brings its own exercise list. Use OEDB_CATALOG_URLS to point at a copy of the catalog of your own."

// ResolveCatalogURLs decides where the catalog pass reads its snapshot. An explicit
// comma-separated list wins, `off` disables, and unset means the built-in list, as does a list
// with nothing in it but the retired addresses older examples named. A malformed entry is an
// error, never a quiet fallback.
func ResolveCatalogURLs(raw string) (urls []string, off bool, err error) {
	raw = strings.TrimSpace(raw)
	if strings.EqualFold(raw, "off") {
		return nil, true, nil
	}
	for _, u := range strings.Split(raw, ",") {
		u = strings.TrimSpace(u)
		if u == "" {
			continue
		}
		if !strings.HasPrefix(u, "http://") && !strings.HasPrefix(u, "https://") {
			return nil, false, fmt.Errorf("%q is not an http(s) URL", u)
		}
		if u = strings.TrimRight(u, "/"); slices.Contains(oedb.RetiredSnapshotURLs, u) {
			continue
		}
		urls = append(urls, u)
	}
	return urls, false, nil
}

// MinJWTSecretBytes is the shortest signing key accepted in production: HS256 wants at
// least the hash's 256 bits, and anything shorter is brute-forceable offline from one
// captured token.
const MinJWTSecretBytes = 32

// exampleJWTSecrets are every value the repository publishes for JWT_SECRET: the code's
// fallback, backend/.env.example and the root .env.example. A signing key that anyone can
// read in the README lets them mint a token for any account, so production refuses them.
var exampleJWTSecrets = []string{
	"change-me-in-production-min-32-chars!!",
	"change-me-to-a-random-32-plus-character-string",
}

// CheckJWTSecret refuses, in production only, a signing key that is published or short.
// Development keeps its fallback so `go run .` works without setup.
func CheckJWTSecret(env, secret string) error {
	if env != "production" {
		return nil
	}
	if secret == "" || slices.Contains(exampleJWTSecrets, secret) {
		return fmt.Errorf("JWT_SECRET must be set to a private random value in production (the example value is public); generate one with: openssl rand -hex 32")
	}
	return nil
}

// JWTSecretWarning flags, in production only, a signing key that works but is short.
// A warning rather than a refusal: refusing would take a running instance down on the
// upgrade that added the check, and a random secret of any reasonable length is not
// brute-forceable; length is a proxy for "typed by a person".
func JWTSecretWarning(env, secret string) string {
	if env != "production" || secret == "" || slices.Contains(exampleJWTSecrets, secret) || len(secret) >= MinJWTSecretBytes {
		return ""
	}
	return fmt.Sprintf("WARNING: JWT_SECRET is %d bytes; use at least %d random bytes (openssl rand -hex 32)", len(secret), MinJWTSecretBytes)
}

// DBTypeWarning flags a DB_TYPE that asks for something other than SQLite. A warning rather than
// a refusal: such a server has been keeping its data in SQLite all along, and must go on starting.
func DBTypeWarning(dbType, dbPath string) string {
	if strings.EqualFold(dbType, "sqlite") {
		return ""
	}
	return fmt.Sprintf("WARNING: DB_TYPE=%q is not supported. Lyftr stores its data in SQLite only, in %s. Remove DB_TYPE or set it to sqlite.", dbType, dbPath)
}

// ConsentRequired reports whether registration asks for consent to the terms.
func (c *Config) ConsentRequired() bool { return c.TermsURL != "" && c.PrivacyURL != "" }

func ValidRegistration(mode string) bool {
	return slices.Contains(registrationModes, mode)
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// DefaultTrustedProxies is what an unset TRUSTED_PROXIES means: loopback and private ranges,
// where a Docker-network nginx or a same-host proxy connects from. Installs that predate the
// setting rely on it, so unset must not become "trust nothing" (every user would then share
// the proxy's address as their rate-limit key).
var DefaultTrustedProxies = []string{
	"127.0.0.0/8", "::1/128",
	"10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16",
	"fc00::/7",
}

const UnsetTrustedProxiesNotice = "TRUSTED_PROXIES not set; trusting loopback and private ranges. Set it to your proxy's address."

// ResolveTrustedProxies turns the raw TRUSTED_PROXIES value into the list gin is given:
// unset is DefaultTrustedProxies, "none" trusts no forwarded header, anything else is
// exactly that list (validated when the router is built).
func ResolveTrustedProxies(raw string) []string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return slices.Clone(DefaultTrustedProxies)
	}
	if strings.EqualFold(raw, "none") {
		return nil
	}
	return splitList(raw)
}

// getEnvList reads a comma-separated env var, trimming whitespace and dropping empty
// entries. An unset TRUSTED_PROXIES intentionally becomes nil: Gin otherwise trusts all
// forwarded-IP sources by default, which lets a direct client choose c.ClientIP().
func getEnvList(key string) []string { return splitList(os.Getenv(key)) }

func splitList(raw string) []string {
	var out []string
	for _, raw := range strings.Split(raw, ",") {
		if value := strings.TrimSpace(raw); value != "" {
			out = append(out, value)
		}
	}
	return out
}

// readDaily reads a number a day. Unset and 0 are no limit; anything else that is not a number above 0
// is an error, so that a typo does not leave the server without one.
func readDaily(raw string) (int, error) {
	if raw = strings.TrimSpace(raw); raw == "" {
		return 0, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 0 {
		return 0, fmt.Errorf("%q is not a number a day", raw)
	}
	return n, nil
}

// readPhotos reads PHONE_PHOTOS and PHOTO_UPLOAD_DAILY_LIMIT.
func readPhotos(phoneSync bool, env func(string) string) (on bool, daily int, err error) {
	if on, err = parseSwitch(env("PHONE_PHOTOS")); err != nil {
		return false, 0, fmt.Errorf("PHONE_PHOTOS: %w", err)
	}
	if on && !phoneSync {
		return false, 0, errors.New("PHONE_PHOTOS needs PHONE_SYNC: a photo belongs to an exercise the phones sync")
	}
	raw := env("PHOTO_UPLOAD_DAILY_LIMIT")
	if strings.TrimSpace(raw) == "" {
		raw = "60"
	}
	if daily, err = readDaily(raw); err != nil {
		return false, 0, fmt.Errorf("PHOTO_UPLOAD_DAILY_LIMIT: %w", err)
	}
	return on, daily, nil
}

// readMail reads the SMTP settings. Anything half set is an error, never quietly no mail.
func readMail(env func(string) string) (mail.Config, int, error) {
	get := func(key, fallback string) string {
		if v := strings.TrimSpace(env(key)); v != "" {
			return v
		}
		return fallback
	}
	port := get("SMTP_PORT", "587")
	security := string(mail.StartTLS)
	if port == "465" { // where TLS starts with the connection
		security = string(mail.TLS)
	}
	c := mail.Config{
		Host: get("SMTP_HOST", ""), Port: port, User: get("SMTP_USER", ""), Password: env("SMTP_PASSWORD"),
		From: get("SMTP_FROM", ""), Security: mail.Security(strings.ToLower(get("SMTP_SECURITY", security))),
	}
	limit, err := strconv.Atoi(get("MAIL_DAILY_LIMIT", "200"))
	if err != nil || limit < 1 {
		return c, 0, fmt.Errorf("MAIL_DAILY_LIMIT must be a number above 0")
	}
	return c, limit, c.Validate()
}

// freeSettings are the free limits: each setting, and what it is where the setting is absent.
var freeSettings = []struct {
	name, unset string
	of          func(*models.FreeLimits) **int
}{
	{"FREE_PROGRAMS", "3", func(l *models.FreeLimits) **int { return &l.Programs }},
	{"FREE_EXERCISES", "7", func(l *models.FreeLimits) **int { return &l.Exercises }},
	{"FREE_SCANS_A_DAY", "3", func(l *models.FreeLimits) **int { return &l.ScansADay }},
	{"FREE_CHART_MONTHS", "3", func(l *models.FreeLimits) **int { return &l.ChartMonths }},
	{"FREE_SUGGESTIONS", "3", func(l *models.FreeLimits) **int { return &l.Suggestions }},
	{"FREE_CHANGED_WEEKS", "2", func(l *models.FreeLimits) **int { return &l.ChangedWeeks }},
}

// freeMuscleMap is the setting for how far back the muscle map goes: week, month or none.
const freeMuscleMap = "FREE_MUSCLE_MAP"

// noLimit as a setting takes one limit away.
const noLimit = "none"

// readFree reads the free limits. Without a shop there are none, and naming one is an error.
func readFree(shop bool, get func(string) string) (l models.FreeLimits, err error) {
	for _, s := range freeSettings {
		said := get(s.name)
		if !shop {
			if said != "" {
				return l, fmt.Errorf("%s needs SHOP: nobody may be limited who cannot buy Pro", s.name)
			}
			continue
		}
		if said == "" {
			said = s.unset
		}
		if said == noLimit {
			continue
		}
		n, err := strconv.Atoi(said)
		if err != nil || n < 1 || n > 1000 {
			return l, fmt.Errorf("%s must be a number from 1 to 1000, or none for no limit, got %q", s.name, said)
		}
		*s.of(&l) = &n
	}
	switch said := get(freeMuscleMap); {
	case !shop && said != "":
		return l, fmt.Errorf("%s needs SHOP: nobody may be limited who cannot buy Pro", freeMuscleMap)
	case !shop || said == noLimit:
	case said == "":
		l.MuscleMap = "week"
	case said == "week" || said == "month":
		l.MuscleMap = said
	default:
		return l, fmt.Errorf("%s must be week, month or none, got %q", freeMuscleMap, said)
	}
	return l, nil
}

// readShop reads SHOP, ROUTINE_LIMIT_FROM, the free limits and the two of RevenueCat, after PHONES_ONLY. A date is a day,
// which begins at midnight UTC, or a moment (RFC 3339). Anything half set is an error, never a quiet no.
func readShop(c *Config, env func(string) string) error {
	get := func(key string) string { return strings.TrimSpace(env(key)) }
	var err error
	if c.Shop, err = parseSwitch(env("SHOP")); err != nil {
		return fmt.Errorf("SHOP: %w", err)
	}
	if c.Shop && !c.PhonesOnly {
		return errors.New("SHOP is for a hosted service: it needs PHONES_ONLY. A server of one's own sells nothing")
	}
	c.RoutineLimitFrom = time.Time{}
	if from := get("ROUTINE_LIMIT_FROM"); from != "" {
		if !c.Shop {
			return errors.New("ROUTINE_LIMIT_FROM needs SHOP: nobody may be limited who cannot buy Pro")
		}
		at, err := time.Parse(time.DateOnly, from)
		if err != nil {
			if at, err = time.Parse(time.RFC3339, from); err != nil {
				return fmt.Errorf("ROUTINE_LIMIT_FROM must be a date such as 2030-01-31, got %q", from)
			}
		}
		c.RoutineLimitFrom = at
	}
	if c.Free, err = readFree(c.Shop, get); err != nil {
		return err
	}
	c.RevenueCatProject, c.RevenueCatKey = get("REVENUECAT_PROJECT_ID"), get("REVENUECAT_SECRET_KEY")
	if (c.RevenueCatProject == "") != (c.RevenueCatKey == "") {
		return errors.New("REVENUECAT_PROJECT_ID and REVENUECAT_SECRET_KEY must be set together")
	}
	if c.Shop && c.RevenueCatKey == "" {
		log.Print("WARNING: SHOP is on without REVENUECAT_SECRET_KEY: the payment customers of deleted accounts are only noted, not deleted")
	}
	return nil
}

const (
	LoginOwn      = "own"
	LoginFirebase = "firebase"
)

// UsesFirebase reports whether Google keeps the passwords.
func (c *Config) UsesFirebase() bool { return c.AccountLogin == LoginFirebase }

// SocialProviders are those people can sign in with: in own mode the ones this server checks itself.
func (c *Config) SocialProviders() []string {
	if c.UsesFirebase() {
		return append([]string{}, c.FirebaseProviders...)
	}
	return c.Social.Providers()
}

// readLogin reads ACCOUNT_LOGIN and what goes with firebase, after the settings it refuses beside it.
func readLogin(c *Config, env func(string) string) error {
	get := func(key string) string { return strings.TrimSpace(env(key)) }
	switch c.AccountLogin = get("ACCOUNT_LOGIN"); c.AccountLogin {
	case "":
		c.AccountLogin = LoginOwn
		return nil
	case LoginOwn:
		return nil
	case LoginFirebase:
	default:
		return fmt.Errorf("ACCOUNT_LOGIN must be own or firebase, got %q", c.AccountLogin)
	}
	c.Firebase = firebaseauth.Config{Project: get("FIREBASE_PROJECT"), APIKey: get("FIREBASE_API_KEY"), Emulator: get("FIREBASE_AUTH_EMULATOR_HOST")}
	c.FirebaseProviders = splitList(env("FIREBASE_PROVIDERS"))
	slices.Sort(c.FirebaseProviders)
	c.FirebaseProviders = slices.Compact(c.FirebaseProviders)
	if c.Firebase.Project == "" {
		return errors.New("ACCOUNT_LOGIN=firebase needs FIREBASE_PROJECT")
	}
	// The emulator takes anybody for the owner of the project.
	if c.Firebase.Emulator != "" && c.Env == "production" {
		return errors.New("FIREBASE_AUTH_EMULATOR_HOST is for tests, not for ENV=production")
	}
	for _, p := range c.FirebaseProviders {
		if p != social.Apple && p != social.Google {
			return fmt.Errorf("FIREBASE_PROVIDERS takes apple and google, got %q", p)
		}
	}
	switch {
	// With a mail server the link is ours to mail, and it needs the address of this one.
	case get("SMTP_HOST") != "" && get("PUBLIC_URL") == "":
		return errors.New("ACCOUNT_LOGIN=firebase with SMTP_HOST needs PUBLIC_URL, the address people reach this server at")
	case get("SMTP_HOST") == "" && get("PUBLIC_URL") != "":
		return errors.New("PUBLIC_URL goes with SMTP_HOST: without a mail server Google mails its own link")
	case len(c.Social.GoogleClients) > 0:
		return errors.New("ACCOUNT_LOGIN=firebase: Google sign-in is set up in Firebase (FIREBASE_PROVIDERS=google), unset GOOGLE_CLIENT_IDS")
	case c.Registration == RegistrationFirstUser:
		return errors.New("ACCOUNT_LOGIN=firebase needs REGISTRATION open or closed, not first-user")
	case c.DemoMode:
		return errors.New("ACCOUNT_LOGIN=firebase and DEMO_MODE cannot both be on: Google does not know the demo account")
	// Without Apple's key an account could be deleted and Apple not told.
	case slices.Contains(c.FirebaseProviders, social.Apple) && c.Social.AppleKey == nil:
		return errors.New("FIREBASE_PROVIDERS=apple needs APPLE_CLIENT_IDS, APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY")
	}
	if raw := get("PUBLIC_URL"); raw != "" {
		u, err := url.Parse(strings.TrimSuffix(raw, "/"))
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.User != nil {
			return errors.New("PUBLIC_URL must be an address such as https://example.com, with nothing after the host")
		}
		if u.Scheme != "https" && c.Env == "production" {
			return errors.New("PUBLIC_URL must be https: the link holds the code that sets a password")
		}
		c.PublicURL = u.Scheme + "://" + u.Host
	}
	return nil
}

// checkPhonesOnly refuses what a server for phones only does not have.
func checkPhonesOnly(c *Config) error {
	if c.DemoMode {
		return fmt.Errorf("PHONES_ONLY and DEMO_MODE cannot both be on: the demo account has its workouts on the server")
	}
	if c.Registration == RegistrationFirstUser {
		return fmt.Errorf("PHONES_ONLY needs REGISTRATION open or closed, not first-user")
	}
	return nil
}

// checkFirestore refuses what a server on Google must not leave out.
func checkFirestore(phonesOnly bool, proxies string) error {
	if !phonesOnly {
		return errors.New("FIRESTORE_PROJECT needs PHONES_ONLY=true: everything else is kept in SQLite")
	}
	// Google's own front is in none of the ranges that are trusted when nothing is set. Every caller would
	// have its address, and all people would share one limit.
	if strings.TrimSpace(proxies) == "" {
		return errors.New("FIRESTORE_PROJECT needs TRUSTED_PROXIES: the addresses of whatever stands in front (Cloud Run: 169.254.0.0/16)")
	}
	return nil
}

// parseSwitch reads a setting that is off when unset. A value it cannot read is an error, so that a
// typo does not leave a feature silently off.
func parseSwitch(raw string) (bool, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return false, nil
	}
	v, err := strconv.ParseBool(raw)
	if err != nil {
		return false, fmt.Errorf("must be true or false, got %q", raw)
	}
	return v, nil
}

// getEnvBool reads a boolean env var via strconv.ParseBool — the same spellings the
// rest of Go accepts. Unset or unparseable falls back rather than reading as false, so
// a typo cannot quietly turn a setting off.
func getEnvBool(key string, fallback bool) bool {
	v, err := strconv.ParseBool(strings.TrimSpace(os.Getenv(key)))
	if err != nil {
		return fallback
	}
	return v
}
