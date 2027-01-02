package config

import (
	"bytes"
	"log"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/oedb"
)

func TestGetEnvBool(t *testing.T) {
	cases := []struct {
		raw      string
		fallback bool
		want     bool
	}{
		// The spellings strconv.ParseBool takes, which is the point of using it.
		{"true", false, true},
		{"TRUE", false, true},
		{"True", false, true},
		{"1", false, true},
		{" true ", false, true},
		{"false", true, false},
		{"FALSE", true, false},
		{"0", true, false},
		// Unset falls back to whatever the caller passed.
		{"", true, true},
		{"", false, false},
		// Unparseable falls back rather than reading as false: DEMO_MODE=ture should
		// not silently turn seeding off on a demo instance that asked for it.
		{"maybe", true, true},
		{"maybe", false, false},
		{"yes", false, false},
		{"on", true, true},
	}

	for _, tc := range cases {
		t.Setenv("LYFTR_TEST_BOOL", tc.raw)
		if got := getEnvBool("LYFTR_TEST_BOOL", tc.fallback); got != tc.want {
			t.Errorf("getEnvBool(%q, %v) = %v, want %v", tc.raw, tc.fallback, got, tc.want)
		}
	}
}

// The demo account's password is published in the documentation, so the only safe
// default is off. It used to key off `env == "development"`, and ENV itself defaults to
// "development" — meaning anyone running the binary without setting either variable
// seeded that account on their own instance. This pins the default so it cannot drift
// back: nothing set means no demo account, and therefore no demo button either, since
// both read this one flag.
func TestDemoModeDefaultsOff(t *testing.T) {
	t.Setenv("DEMO_MODE", "")
	t.Setenv("ENV", "")
	Load()
	if C.DemoMode {
		t.Error("DemoMode with nothing set = true, want false")
	}

	t.Setenv("ENV", "development")
	Load()
	if C.DemoMode {
		t.Error("DemoMode under ENV=development = true, want false — development is not consent")
	}

	t.Setenv("DEMO_MODE", "true")
	Load()
	if !C.DemoMode {
		t.Error("DemoMode with DEMO_MODE=true = false, want true")
	}
}

func TestGetEnvList(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want []string
	}{
		{"unset disables forwarded trust", "", nil},
		{"single proxy", "127.0.0.1", []string{"127.0.0.1"}},
		{"cidrs and whitespace", " 127.0.0.0/8, ::1/128 ", []string{"127.0.0.0/8", "::1/128"}},
		{"empty entries dropped", ", 172.18.0.3 , ,", []string{"172.18.0.3"}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("LYFTR_TEST_LIST", tc.raw)
			if got := getEnvList("LYFTR_TEST_LIST"); !reflect.DeepEqual(got, tc.want) {
				t.Errorf("getEnvList(%q) = %#v, want %#v", tc.raw, got, tc.want)
			}
		})
	}
}

// Load refuses to start on an unknown mode rather than falling back to open, so this
// is the check that decides between "locked down" and "wide open with a typo".
func TestValidRegistration(t *testing.T) {
	for _, mode := range []string{RegistrationOpen, RegistrationClosed, RegistrationFirstUser} {
		if !ValidRegistration(mode) {
			t.Errorf("ValidRegistration(%q) = false, want true", mode)
		}
	}
	for _, mode := range []string{"", "frst-user", "Open", "first user", "disabled", "true"} {
		if ValidRegistration(mode) {
			t.Errorf("ValidRegistration(%q) = true, want false", mode)
		}
	}
}

func TestResolveCatalogURLs(t *testing.T) {
	cases := []struct {
		name, raw string
		want      []string
		off       bool
		wantErr   bool
	}{
		{"nothing set is the built-in list", "", nil, false, false},
		{"spaces only is nothing set", "  ", nil, false, false},
		{"off", "off", nil, true, false},
		{"OFF with spaces", " OFF ", nil, true, false},
		{"explicit list, slashes trimmed", "http://a/v1/, https://b/v1", []string{"http://a/v1", "https://b/v1"}, false, false},
		{"the retired addresses are the built-in list", strings.Join(oedb.RetiredSnapshotURLs, ",") + "/", nil, false, false},
		{"a mirror beside a retired address", oedb.RetiredSnapshotURLs[0] + ",http://a/v1", []string{"http://a/v1"}, false, false},
		{"junk entry", "a/v1", nil, false, true},
	}
	for _, tc := range cases {
		got, off, err := ResolveCatalogURLs(tc.raw)
		if (err != nil) != tc.wantErr || off != tc.off || !slices.Equal(got, tc.want) {
			t.Errorf("%s: got %v, off %v, %v; want %v, off %v (err %v)", tc.name, got, off, err, tc.want, tc.off, tc.wantErr)
		}
	}
}

// The hosted API is retired: a leftover OEDB_BASE_URL must neither redirect the catalog nor
// switch the built-in list off (it used to do both), and the operator is told once.
func TestLoad_IgnoresOEDBBaseURL(t *testing.T) {
	t.Setenv("OEDB_CATALOG_URLS", "")
	t.Setenv("OEDB_BASE_URL", "http://oedb-stub:8090")
	var buf bytes.Buffer
	log.SetOutput(&buf)
	defer log.SetOutput(os.Stderr)
	Load()
	if len(C.OEDBCatalogURLs) != 0 || C.CatalogOff {
		t.Errorf("OEDBCatalogURLs = %v, CatalogOff = %v, want the built-in list", C.OEDBCatalogURLs, C.CatalogOff)
	}
	if got := strings.Count(buf.String(), IgnoredBaseURLNotice); got != 1 {
		t.Errorf("ignored-env notice logged %d times, want once: %q", got, buf.String())
	}

	buf.Reset()
	t.Setenv("OEDB_BASE_URL", "")
	Load()
	if strings.Contains(buf.String(), "OEDB_BASE_URL") {
		t.Errorf("notice logged with OEDB_BASE_URL unset: %q", buf.String())
	}
}

func TestCheckJWTSecret(t *testing.T) {
	good := "0123456789abcdef0123456789abcdef"
	cases := []struct {
		name, env, secret string
		wantErr           bool
	}{
		{"production random", "production", good, false},
		{"production exactly 32 bytes", "production", "abcdefghijklmnopqrstuvwxyz012345", false},
		{"production empty", "production", "", true},
		{"production code fallback", "production", "change-me-in-production-min-32-chars!!", true},
		{"production root .env.example", "production", "change-me-to-a-random-32-plus-character-string", true},
		{"production short only warns", "production", "short-secret", false},
		{"production 31 bytes only warns", "production", "abcdefghijklmnopqrstuvwxyz01234", false},
		{"development fallback", "development", "change-me-in-production-min-32-chars!!", false},
		{"development short", "development", "x", false},
	}
	for _, tc := range cases {
		if err := CheckJWTSecret(tc.env, tc.secret); (err != nil) != tc.wantErr {
			t.Errorf("%s: err = %v, wantErr %v", tc.name, err, tc.wantErr)
		}
	}
}

func TestJWTSecretWarning(t *testing.T) {
	if JWTSecretWarning("production", "short-secret") == "" {
		t.Error("no warning for a short production secret")
	}
	for _, tc := range []struct{ env, secret string }{
		{"production", "0123456789abcdef0123456789abcdef"},
		{"production", ""},
		{"development", "x"},
	} {
		if w := JWTSecretWarning(tc.env, tc.secret); w != "" {
			t.Errorf("JWTSecretWarning(%q, %d bytes) = %q, want none", tc.env, len(tc.secret), w)
		}
	}
}

func TestDBTypeWarning(t *testing.T) {
	if w := DBTypeWarning("postgres", "./data/lyftr.db"); !strings.Contains(w, `"postgres"`) || !strings.Contains(w, "./data/lyftr.db") {
		t.Errorf("DBTypeWarning(postgres) = %q, want one naming the value and the SQLite file", w)
	}
	for _, v := range []string{"sqlite", "SQLite"} {
		if w := DBTypeWarning(v, "x.db"); w != "" {
			t.Errorf("DBTypeWarning(%q) = %q, want none", v, w)
		}
	}
}

func TestValidateAccessOptions(t *testing.T) {
	const code = "0123456789abcdef"
	cases := []struct {
		name                   string
		invite, terms, privacy string
		wantErr                string
	}{
		{"nothing set", "", "", "", ""},
		{"invite of exactly 16", code, "", "", ""},
		{"invite one short", code[:15], "", "", "INVITE_CODE"},
		{"both urls", "", "https://a.example/terms", "http://a.example/privacy", ""},
		{"terms alone", "", "https://a.example/terms", "", "together"},
		{"privacy alone", "", "", "https://a.example/privacy", "together"},
		{"not http", "", "ftp://a.example/t", "https://a.example/p", "TERMS_URL"},
		{"no host", "", "https://a.example/t", "https://", "PRIVACY_URL"},
		{"space in the URL", "", "https://a.example/my terms", "https://a.example/p", "spaces"},
		{"tab in the URL", "", "https://a.example/t", "https://a.example/p\tx", "spaces"},
		{"plain text", "", "terms", "privacy", "http(s)"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := ValidateAccessOptions(tc.invite, tc.terms, tc.privacy)
			switch {
			case tc.wantErr == "" && err != nil:
				t.Fatalf("unexpected error: %v", err)
			case tc.wantErr != "" && (err == nil || !strings.Contains(err.Error(), tc.wantErr)):
				t.Fatalf("err = %v, want it to mention %q", err, tc.wantErr)
			}
		})
	}
}

func TestConsentRequiredNeedsBothURLs(t *testing.T) {
	if (&Config{}).ConsentRequired() {
		t.Error("an empty config asks for consent")
	}
	if !(&Config{TermsURL: "https://a.example/t", PrivacyURL: "https://a.example/p"}).ConsentRequired() {
		t.Error("a config with both URLs does not ask for consent")
	}
}

func TestResolveTrustedProxies(t *testing.T) {
	if got := ResolveTrustedProxies("  "); !reflect.DeepEqual(got, DefaultTrustedProxies) {
		t.Errorf("unset = %v, want the legacy default %v", got, DefaultTrustedProxies)
	}
	if got := ResolveTrustedProxies("none"); len(got) != 0 {
		t.Errorf("none = %v, want no proxies", got)
	}
	if got := ResolveTrustedProxies(" NONE "); len(got) != 0 {
		t.Errorf("NONE = %v, want no proxies", got)
	}
	if got := ResolveTrustedProxies("172.28.0.10, 127.0.0.1"); !reflect.DeepEqual(got, []string{"172.28.0.10", "127.0.0.1"}) {
		t.Errorf("explicit list = %v", got)
	}
}

func TestUnsetTrustedProxiesWarnsOnlyInProduction(t *testing.T) {
	run := func(env, proxies string) string {
		t.Setenv("ENV", env)
		t.Setenv("TRUSTED_PROXIES", proxies)
		t.Setenv("JWT_SECRET", strings.Repeat("s", 40))
		var buf bytes.Buffer
		log.SetOutput(&buf)
		defer log.SetOutput(os.Stderr)
		Load()
		return buf.String()
	}
	if out := run("production", ""); !strings.Contains(out, UnsetTrustedProxiesNotice) {
		t.Errorf("production with TRUSTED_PROXIES unset did not warn: %q", out)
	}
	if out := run("production", "none"); strings.Contains(out, UnsetTrustedProxiesNotice) {
		t.Error("warned although TRUSTED_PROXIES is set")
	}
	if out := run("development", ""); strings.Contains(out, UnsetTrustedProxiesNotice) {
		t.Error("warned in development")
	}
}

func TestPhonesOnlyRefusesWhatItDoesNotHave(t *testing.T) {
	for name, c := range map[string]struct {
		c  Config
		ok bool
	}{
		"open":       {Config{Registration: RegistrationOpen}, true},
		"closed":     {Config{Registration: RegistrationClosed}, true},
		"first user": {Config{Registration: RegistrationFirstUser}, false},
		"demo":       {Config{Registration: RegistrationOpen, DemoMode: true}, false},
	} {
		if err := checkPhonesOnly(&c.c); (err == nil) != c.ok {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestFirestoreNeedsToKnowWhatStandsInFront(t *testing.T) {
	for _, c := range []struct {
		phones  bool
		proxies string
		ok      bool
	}{{true, "169.254.0.0/16", true}, {true, "none", true}, {true, " ", false}, {false, "169.254.0.0/16", false}} {
		if err := checkFirestore(c.phones, c.proxies); (err == nil) != c.ok {
			t.Errorf("%+v: %v", c, err)
		}
	}
}

func TestReadDaily(t *testing.T) {
	for raw, want := range map[string]int{"": 0, "0": 0, " 200 ": 200} {
		if n, err := readDaily(raw); n != want || err != nil {
			t.Error(raw, n, err)
		}
	}
	for _, raw := range []string{"-1", "many", "1.5"} {
		if _, err := readDaily(raw); err == nil {
			t.Error("taken:", raw)
		}
	}
}

func TestReadPhotos(t *testing.T) {
	read := func(sync bool, on, daily string) (bool, int, error) {
		return readPhotos(sync, func(k string) string {
			return map[string]string{"PHONE_PHOTOS": on, "PHOTO_UPLOAD_DAILY_LIMIT": daily}[k]
		})
	}
	if on, daily, err := read(false, "", ""); on || daily != 60 || err != nil {
		t.Fatal(on, daily, err)
	}
	if on, daily, err := read(true, "true", "0"); !on || daily != 0 || err != nil {
		t.Fatal(on, daily, err)
	}
	for _, c := range [][3]string{{"", "true", ""}, {"sync", "yse", ""}, {"sync", "", "-1"}, {"sync", "", "many"}} {
		if _, _, err := read(c[0] != "", c[1], c[2]); err == nil {
			t.Errorf("%v was taken", c)
		}
	}
}
