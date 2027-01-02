// Package deploytest runs the scripts of cloudrun/ with a gcloud and a curl that are not Google's.
package deploytest

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

const root = "../.."

func needs(t *testing.T, tools ...string) {
	t.Helper()
	if _, err := os.Stat(filepath.Join(root, "cloudrun")); err != nil {
		t.Skip("NOT TESTED: no cloudrun/ beside the backend")
	}
	for _, tool := range tools {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skip("NOT TESTED: no " + tool)
		}
	}
}

// script runs one of the scripts with only what env names, fakes first in the PATH.
func script(t *testing.T, fakes map[string]string, env []string, args ...string) (string, error) {
	t.Helper()
	bin := t.TempDir()
	for name, body := range fakes {
		if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/usr/bin/env bash\n"+body), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	cmd := exec.Command("bash", args...)
	cmd.Dir = root
	cmd.Env = append([]string{"PATH=" + bin + ":" + os.Getenv("PATH")}, env...)
	out, err := cmd.CombinedOutput()
	return string(out), err
}

var deploy = []string{"cloudrun/deploy.sh", "host/image@sha256:abc", "v1"}

func with(more ...string) []string {
	return append([]string{"PROJECT=the-project", "REGION=the-region"}, more...)
}

// The logs of the workflow are public and GitHub blots out a secret only as it is written, which %q does
// not do. So no value of a setting is printed.
func TestDeployPrintsNoValues(t *testing.T) {
	needs(t, "bash")
	values := []string{"the-mail-user", "Lyftr <no-reply@mail.example.com>", "no-reply@mail.example.com", "mail.example.com",
		"smtp.example.com", "first.apps.example.com", "second.apps.example.com", "com.example.app", "TEAM123456", "KEY1234567",
		"https://phones.example.com"}
	for _, login := range []string{"own", "firebase"} {
		env := with("DRY_RUN=1", "ACCOUNT_LOGIN="+login, "SMTP_HOST=smtp.example.com", "SMTP_USER=the-mail-user",
			"SMTP_FROM=Lyftr <no-reply@mail.example.com>", "APPLE_CLIENT_IDS=com.example.app,com.example.web",
			"APPLE_TEAM_ID=TEAM123456", "APPLE_KEY_ID=KEY1234567", "PUBLIC_URL=https://phones.example.com")
		if login == "own" {
			env = append(env, "GOOGLE_CLIENT_IDS=first.apps.example.com,second.apps.example.com")
		}
		out, err := script(t, nil, env, deploy...)
		if err != nil {
			t.Fatal(err, out)
		}
		printed := strings.ReplaceAll(out, `\`, "") // however it is escaped
		for _, v := range values {
			if strings.Contains(printed, strings.ReplaceAll(v, `\`, "")) {
				t.Error(login, "prints", v)
			}
		}
		for _, name := range []string{"SMTP_FROM", "APPLE_CLIENT_IDS", "JWT_SECRET"} {
			if !strings.Contains(out, name) {
				t.Error(login, "does not name", name)
			}
		}
	}
}

// The workflow masks what a mail may show of the sender's secret: the bare address and its domain.
func TestWorkflowMasksTheSender(t *testing.T) {
	needs(t, "bash")
	b, err := os.ReadFile(filepath.Join(root, ".github/workflows/deploy-phones.yml"))
	if err != nil {
		t.Fatal(err)
	}
	_, step, found := strings.Cut(string(b), "- name: Blot out the sender of the mail\n        run: |\n")
	if !found {
		t.Fatal("no such step")
	}
	step, _, _ = strings.Cut(step, "\n\n")
	for _, from := range []string{"Lyftr <no-reply@mail.example.com>", "no-reply@mail.example.com"} {
		out, err := script(t, nil, []string{"SMTP_FROM=" + from}, "-euo", "pipefail", "-c", step)
		if err != nil || out != "::add-mask::no-reply@mail.example.com\n::add-mask::mail.example.com\n" {
			t.Fatal(from, err, out)
		}
	}
	if out, err := script(t, nil, []string{"SMTP_FROM="}, "-euo", "pipefail", "-c", step); err != nil || out != "" {
		t.Fatal(err, out)
	}
}

// running is a gcloud whose service runs a version with these settings.
func running(env string) map[string]string {
	return map[string]string{"gcloud": `case "$*" in
  "run services describe"*format=json*) echo '{"status":{"traffic":[{"percent":100,"revisionName":"phones-1"},{"tag":"next","url":"https://next.example.com"}]}}' ;;
  "run services describe"*) echo https://phones.example.com ;;
  "run revisions describe phones-1"*) echo '{"spec":{"containers":[{"env":[` + env + `]}]}}' ;;
  *) echo "gcloud $*" >>"$DEPLOYED" ;;
esac
`}
}

// answering is a curl that answers smoke.sh as a server does.
const answering = `case "$*" in *"-D -"*) printf 'Cache-Control: no-store\r\n' ;;
  *api/v1/info*) printf '{"data":{"version":"v1","phone_sync":true}}\n200' ;;
  *api/v1/workouts*) printf '{}\n404' ;; *api/v1/*) printf '{}\n401' ;; *) printf '{}\n200' ;; esac
`

const (
	ownVersion      = `{"name":"PHONES_ONLY","value":"true"}`
	firebaseVersion = `{"name":"PHONES_ONLY","value":"true"},{"name":"ACCOUNT_LOGIN","value":"firebase"}`
)

// Who keeps the passwords is never changed by leaving something out, and only on purpose.
func TestDeployDoesNotSwitchTheLogin(t *testing.T) {
	needs(t, "bash", "jq")
	for _, c := range []struct {
		name, running, login, swap string
		deploys                    bool
		says                       string
	}{
		{"not said", firebaseVersion, "", "", false, "PHONES_ACCOUNT_LOGIN"},
		{"another word", firebaseVersion, "google", "", false, "own or firebase"},
		{"firebase to own", firebaseVersion, "own", "", false, "switch_account_login"},
		{"own to firebase", ownVersion, "firebase", "false", false, "switch_account_login"},
		{"on purpose", ownVersion, "firebase", "true", true, ""},
		{"the same", firebaseVersion, "firebase", "", true, ""},
		{"own stays own", ownVersion, "own", "", true, ""},
		{"the first deploy, over the example page", "", "firebase", "", true, ""},
	} {
		log := filepath.Join(t.TempDir(), "deployed")
		fakes := running(c.running)
		// smoke.sh asks the server.
		fakes["curl"] = answering
		out, _ := script(t, fakes, with("DEPLOYED="+log, "ACCOUNT_LOGIN="+c.login, "ACCOUNT_LOGIN_SWITCH="+c.swap), deploy...)
		// After a switch, the version to go back to has the other mode, which the command alone does not say.
		if switched := c.deploys && c.running != "" && c.name == "on purpose"; switched != strings.Contains(out, "That version has ACCOUNT_LOGIN=own and this one firebase") {
			t.Error(c.name, "going back:", out)
		}
		b, _ := os.ReadFile(log)
		if did := strings.Contains(string(b), "gcloud run deploy"); did != c.deploys || !strings.Contains(out, c.says) {
			t.Error(c.name, "deployed:", did, out)
		}
	}
}

// Step 3 of check-firebase.sh reads the settings of the project that sign-in depends on.
func TestCheckFirebaseReadsTheSettings(t *testing.T) {
	needs(t, "bash", "jq", "curl")
	gcloud := `echo 0123456789012345678901234567890123456789012345678901234567890123`
	curl := `out= url=
while [ $# -gt 0 ]; do case $1 in -o) out=$2; shift ;; https://*) url=$1 ;; esac; shift; done
case $url in
  */admin/v2/*) printf '%s' "$SETTINGS" >"$out" ;;
  *accounts:sendOobCode) echo '{"oobLink":"https://x.example.com/account/action?oobCode=abc"}' >"$out" ;;
  *accounts:lookup) echo '{"users":[{"passwordUpdatedAt":1}]}' >"$out" ;;
  *) echo '{"localId":"u1"}' >"$out" ;;
esac
printf 200
`
	const off = `"client":{"permissions":{"disabledUserSignup":true}}`
	const duplicates, private = `"signIn":{"allowDuplicateEmails":true}`, `"emailPrivacyConfig":{"enableImprovedEmailPrivacy":true}`
	for _, c := range []struct {
		name, settings string
		good           bool
	}{
		{"as it should be", off + "," + duplicates + "," + private, true},
		{"one account for one address", off + "," + private, false},
		{"tells which addresses exist", off + "," + duplicates, false},
	} {
		out, err := script(t, map[string]string{"gcloud": gcloud, "curl": curl},
			[]string{"PROJECT=the-project", "SERVER_ACCOUNT=a@example.com", "GOOGLE_AUDIENCE=none", "APPLE_BUNDLE_ID=none", "OWN_MAIL=1", "SETTINGS={" + c.settings + "}"},
			"cloudrun/check-firebase.sh")
		if (err == nil) != c.good {
			t.Error(c.name, err, out)
		}
	}
}

// Apple's sign-in is refused ("audience does not match") unless the provider's client id is the app's
// bundle id: the list of bundle ids alone is not enough.
func TestCheckFirebaseReadsAppleSignIn(t *testing.T) {
	needs(t, "bash", "jq", "curl")
	gcloud := `echo 0123456789012345678901234567890123456789012345678901234567890123`
	curl := `out= url= status=200
while [ $# -gt 0 ]; do case $1 in -o) out=$2; shift ;; https://*) url=$1 ;; esac; shift; done
case $url in
  */defaultSupportedIdpConfigs/apple.com) printf '%s' "$APPLE" >"$out"; [ -n "$APPLE" ] || status=404 ;;
  */admin/v2/*) echo '{"client":{"permissions":{"disabledUserSignup":true}},"signIn":{"allowDuplicateEmails":true},"emailPrivacyConfig":{"enableImprovedEmailPrivacy":true}}' >"$out" ;;
  *accounts:sendOobCode) echo '{"oobLink":"https://x.example.com/account/action?oobCode=abc"}' >"$out" ;;
  *accounts:lookup) echo '{"users":[{"passwordUpdatedAt":1}]}' >"$out" ;;
  *) echo '{"localId":"u1"}' >"$out" ;;
esac
printf $status
`
	const ids = `"appleSignInConfig":{"bundleIds":["com.example.app"]}`
	for _, c := range []struct {
		name, bundle, apple string
		good                bool
	}{
		{"client id is the bundle id", "com.example.app", `{"enabled":true,"clientId":"com.example.app",` + ids + `}`, true},
		{"bundle ids alone", "com.example.app", `{"enabled":true,` + ids + `}`, false},
		{"another client id", "com.example.app", `{"enabled":true,"clientId":"com.example.web",` + ids + `}`, false},
		{"switched off", "com.example.app", `{"clientId":"com.example.app",` + ids + `}`, false},
		{"never set up", "com.example.app", "", false},
		{"not offered", "none", "", true},
	} {
		out, err := script(t, map[string]string{"gcloud": gcloud, "curl": curl},
			[]string{"PROJECT=the-project", "SERVER_ACCOUNT=a@example.com", "GOOGLE_AUDIENCE=none", "APPLE_BUNDLE_ID=" + c.bundle, "OWN_MAIL=1", "APPLE=" + c.apple},
			"cloudrun/check-firebase.sh")
		if (err == nil) != c.good {
			t.Error(c.name, err, out)
		}
		if strings.Contains(out, "the-project") {
			t.Error(c.name, "names the project", out)
		}
	}
}

const code = "Invite_code-0123456789"

// deployed runs deploy.sh for real over a server that runs with these settings, and gives back what gcloud
// was asked to do and what was printed.
func deployed(t *testing.T, version string, env ...string) (asked, printed string) {
	t.Helper()
	log := filepath.Join(t.TempDir(), "deployed")
	fakes := running(version)
	fakes["curl"] = answering
	printed, _ = script(t, fakes, append(with("DEPLOYED="+log, "ACCOUNT_LOGIN=own", "REGISTRATION=open"), env...), deploy...)
	b, _ := os.ReadFile(log)
	return string(b), printed
}

func TestDeployCarriesTheInviteCode(t *testing.T) {
	needs(t, "bash", "jq")
	asked, printed := deployed(t, ownVersion, "INVITE_CODE="+code)
	if !strings.Contains(asked, "|INVITE_CODE="+code) || strings.Contains(asked, "REALLY_OPEN") {
		t.Error("asked:", asked)
	}
	if strings.Contains(printed, code) || !strings.Contains(printed, "INVITE_CODE") {
		t.Error("printed:", printed)
	}
	// A dry run too, as it would be in a public log.
	out, err := script(t, nil, with("DRY_RUN=1", "ACCOUNT_LOGIN=own", "INVITE_CODE="+code), deploy...)
	if err != nil || strings.Contains(out, code) {
		t.Error(err, out)
	}
	// What the server would refuse, or what would break the list of settings, is refused without showing it.
	for _, bad := range []string{"too-short", "has a space 0123456789", "has|a|bar|0123456789"} {
		asked, printed := deployed(t, ownVersion, "INVITE_CODE="+bad)
		if asked != "" || !strings.Contains(printed, "INVITE_CODE") || strings.Contains(printed, bad) {
			t.Error(bad, "asked:", asked, "printed:", printed)
		}
	}
}

// A secret that went missing does not let everybody in.
func TestDeployKeepsTheInviteCode(t *testing.T) {
	needs(t, "bash", "jq")
	invited := ownVersion + `,{"name":"INVITE_CODE","value":"` + code + `"}`
	for _, c := range []struct {
		name    string
		env     []string
		deploys bool
	}{
		{"the code is gone", nil, false},
		{"anybody may, on purpose", []string{"REALLY_OPEN=1", "OPEN_WITHOUT_TERMS=1"}, true},
		// Also while nobody can: registration is opened again with one variable.
		{"nobody makes an account", []string{"REGISTRATION=closed"}, false},
	} {
		asked, printed := deployed(t, invited, c.env...)
		if strings.Contains(asked, "gcloud run deploy") != c.deploys || strings.Contains(printed, code) ||
			(!c.deploys && !strings.Contains(printed, "PHONES_INVITE_CODE")) {
			t.Error(c.name, asked, printed)
		}
	}
}

func TestDeployBehindHosting(t *testing.T) {
	needs(t, "bash", "jq")
	for _, c := range []struct {
		set   string
		trust bool
	}{{"", false}, {"0", false}, {"1", true}} {
		asked, printed := deployed(t, ownVersion, "INVITE_CODE="+code, "BEHIND_HOSTING="+c.set)
		if !strings.Contains(asked, "TRUSTED_PROXIES=169.254.0.0/16") || strings.Contains(asked, ",142.250.0.0/15,") != c.trust {
			t.Error(c.set, asked, printed)
		}
	}
}

// service is a gcloud with a service of two versions: phones-1 has the traffic, phones-2 an address only.
func service(first, second, policy string) map[string]string {
	env := func(more string) string { return `{"spec":{"containers":[{"env":[` + more + `]}]}}` }
	return map[string]string{"gcloud": `case "$*" in
  "run services describe"*) echo '{"status":{"traffic":[{"percent":100,"revisionName":"phones-1"},{"tag":"next","revisionName":"phones-2"}]}}' ;;
  "run revisions describe phones-1"*) echo '` + env(first) + `' ;;
  "run revisions describe phones-2"*) echo '` + env(second) + `' ;;
  "run services get-iam-policy"*) echo '` + policy + `' ;;
  *) echo "gcloud $*" >>"$DONE" ;;
esac
`}
}

func setup(t *testing.T, fakes map[string]string, step ...string) (did, printed string, err error) {
	t.Helper()
	log := filepath.Join(t.TempDir(), "done")
	printed, err = script(t, fakes, with("DONE="+log), append([]string{"cloudrun/setup.sh"}, step...)...)
	b, _ := os.ReadFile(log)
	return string(b), printed, err
}

func TestOpenAsksForTheInviteCodeOrThatItIsMeant(t *testing.T) {
	needs(t, "bash", "jq")
	const (
		invited = ownVersion + `,{"name":"INVITE_CODE","value":"` + code + `"}`
		meant   = ownVersion + `,{"name":"REALLY_OPEN","value":"1"}`
		example = `{"name":"OTHER","value":"x"}`
	)
	for _, c := range []struct {
		name, first, second string
		opens               bool
	}{
		{"invite code", invited, invited, true},
		{"meant", meant, meant, true},
		{"neither", ownVersion, invited, false},
		{"the version beside it has neither", invited, ownVersion, false},
		{"not our server", example, invited, false},
	} {
		did, printed, err := setup(t, service(c.first, c.second, `{}`), "open")
		opened := strings.Contains(did, "add-iam-policy-binding") && strings.Contains(did, "--member=allUsers")
		if opened != c.opens || (err == nil) != c.opens || strings.Contains(printed, code) {
			t.Error(c.name, err, did, printed)
		}
	}
}

func TestClose(t *testing.T) {
	needs(t, "bash", "jq")
	const open = `{"bindings":[{"role":"roles/run.invoker","members":["serviceAccount:a@example.com","allUsers"]}]}`
	const private = `{"bindings":[{"role":"roles/run.invoker","members":["serviceAccount:a@example.com"]}]}`
	did, printed, err := setup(t, service("", "", open), "close")
	if err != nil || strings.Count(did, "remove-iam-policy-binding") != 1 || !strings.Contains(did, "--member=allUsers") {
		t.Error(err, did, printed)
	}
	if did, printed, err = setup(t, service("", "", private), "close"); err != nil || did != "" || !strings.Contains(printed, "private already") {
		t.Error(err, did, printed)
	}
	// A look that fails is not taken for a private service.
	broken := map[string]string{"gcloud": `exit 1`}
	if _, printed, err = setup(t, broken, "close"); err == nil || strings.Contains(printed, "private already") {
		t.Error(err, printed)
	}
}

// The configuration of Hosting is the one rewrite, and no request of a dry run is sent.
func TestHosting(t *testing.T) {
	needs(t, "bash", "jq")
	released := func(config string) map[string]string {
		return map[string]string{"gcloud": `echo a-token`, "curl": `echo '{"releases":[
  {"releaseTime":"2026-01-01T00:00:00Z","type":"DEPLOY","version":{"name":"sites/s/versions/old","config":{}}},
  {"releaseTime":"2026-02-01T00:00:00Z","type":"DEPLOY","version":{"name":"sites/s/versions/new","config":` + config + `}}]}'
`}
	}
	const ours = `{"rewrites":[{"glob":"**","run":{"serviceId":"phones","region":"the-region"}}]}`
	for _, c := range []struct {
		config string
		good   bool
	}{{ours, true}, {`{"rewrites":[{"glob":"**","path":"/index.html"}]}`, false}} {
		out, err := script(t, released(c.config), with(), "cloudrun/hosting.sh", "check")
		if (err == nil) != c.good {
			t.Error(c.config, err, out)
		}
	}
	// The newest is the last by its time, so the one before is the old one.
	if out, err := script(t, released(ours), with(), "cloudrun/hosting.sh", "back"); err != nil || !strings.Contains(out, "versionName=sites/s/versions/old") {
		t.Error(err, out)
	}
	none := map[string]string{"gcloud": `exit 1`, "curl": `exit 1`}
	for _, step := range []string{"set", "check", "back", "off"} {
		if out, err := script(t, none, with("DRY_RUN=1", "SITE=the-site"), "cloudrun/hosting.sh", step); err != nil || !strings.Contains(out, "sites/the-site/") {
			t.Error(step, err, out)
		}
	}
}

// By hand against a server that asks for an invite code, the account is made with it, and the code is on no
// command line.
func TestSmokeMakesAnAccountWithTheInviteCode(t *testing.T) {
	needs(t, "bash", "jq")
	log := filepath.Join(t.TempDir(), "sent")
	fakes := map[string]string{"curl": `body=; case "$*" in *--data-binary*) body=$(cat) ;; esac
case "$*" in *"-D -"*) printf 'Cache-Control: no-store\r\n' ;;
  *api/v1/info*) printf '{"data":{"version":"v1","phone_sync":true,"invite_required":true}}\n200' ;;
  *auth/register*) echo "$*" >>"$SENT.args"; echo "$body" >>"$SENT"; printf '{"data":{"token":"t"}}\n201' ;;
  *api/v1/me*) printf '{}\n200' ;;
  *auth/login*) if [ -e "$SENT" ] && [ ! -e "$SENT.in" ]; then : >"$SENT.in"; printf '{"data":{"token":"t"}}\n200'; else printf '{}\n401'; fi ;;
  *api/v1/workouts*) printf '{}\n404' ;; *api/v1/*) printf '{}\n401' ;; *) printf '{}\n200' ;; esac
`}
	smoke := []string{"cloudrun/smoke.sh", "https://phones.example.com", "v1"}
	out, err := script(t, fakes, []string{"SENT=" + log, "SMOKE_ACCOUNT=1", "INVITE_CODE=" + code}, smoke...)
	sent, _ := os.ReadFile(log)
	args, _ := os.ReadFile(log + ".args")
	if err != nil || !strings.Contains(string(sent), code) || strings.Contains(string(args), code) || strings.Contains(out, code) {
		t.Fatal(err, out, string(sent), string(args))
	}
	if out, err := script(t, fakes, []string{"SENT=" + log, "SMOKE_ACCOUNT=1"}, smoke...); err == nil || !strings.Contains(out, "INVITE_CODE") {
		t.Fatal(err, out)
	}
}

// The hosted server has a daily number for what costs money, also where nobody set one.
func TestDeploySetsTheDailyLimits(t *testing.T) {
	needs(t, "bash", "jq")
	for _, c := range []struct {
		env, want []string
	}{
		{nil, []string{"|SIGNUP_DAILY_LIMIT=200|", "|SIGNUP_NETWORK_DAILY_LIMIT=20|", "|SYNC_READ_DAILY_LIMIT=6000|", "|EXPORT_DAILY_LIMIT=6|"}},
		{[]string{"SIGNUP_DAILY_LIMIT=7", "SIGNUP_NETWORK_DAILY_LIMIT=0"}, []string{"|SIGNUP_DAILY_LIMIT=7|", "|SIGNUP_NETWORK_DAILY_LIMIT=0|"}},
	} {
		asked, printed := deployed(t, ownVersion, append(c.env, "INVITE_CODE="+code)...)
		for _, w := range c.want {
			if !strings.Contains(asked, w) {
				t.Error(w, "not in", asked, printed)
			}
		}
	}
}

// Photos are off until somebody says so, and a word that cannot be read deploys nothing.
func TestDeployTurnsPhotosOnOnlyWhereItSaysSo(t *testing.T) {
	needs(t, "bash", "jq")
	for _, c := range []struct {
		env, want []string
		deploys   bool
	}{
		{nil, nil, true},
		{[]string{"PHOTOS=0", "PHOTO_UPLOAD_DAILY_LIMIT=9"}, nil, true},
		{[]string{"PHOTOS=1"}, []string{"|PHONE_PHOTOS=true|", "|PHOTO_UPLOAD_DAILY_LIMIT=60 "}, true},
		{[]string{"PHOTOS=true", "PHOTO_UPLOAD_DAILY_LIMIT=9"}, []string{"|PHOTO_UPLOAD_DAILY_LIMIT=9 "}, true},
		{[]string{"PHOTOS=yes"}, nil, false},
	} {
		asked, printed := deployed(t, ownVersion, append(c.env, "INVITE_CODE="+code)...)
		if strings.Contains(asked, "gcloud run deploy") != c.deploys || (c.want == nil && strings.Contains(asked, "PHOTO")) {
			t.Error(c.env, asked, printed)
		}
		for _, w := range c.want {
			if !strings.Contains(asked, w) {
				t.Error(w, "not in", asked, printed)
			}
		}
	}
}

// Open to anybody and nothing to agree to is not a thing to get by leaving two settings out.
func TestDeployAsksForTermsWhereAnybodyMayRegister(t *testing.T) {
	needs(t, "bash", "jq")
	terms := []string{"TERMS_URL=https://example.com/terms", "PRIVACY_URL=https://example.com/privacy"}
	for _, c := range []struct {
		name    string
		env     []string
		deploys bool
	}{
		{"open, no terms", nil, false},
		{"open, half", terms[:1], false},
		{"open, with both", terms, true},
		{"only who is invited", []string{"INVITE_CODE=" + code}, true},
		{"meant", []string{"OPEN_WITHOUT_TERMS=1"}, true},
		{"closed", []string{"REGISTRATION=closed"}, true},
	} {
		asked, printed := deployed(t, ownVersion, c.env...)
		if strings.Contains(asked, "gcloud run deploy") != c.deploys || (!c.deploys && !strings.Contains(printed, "TERMS_URL")) {
			t.Error(c.name, asked, printed)
		}
	}
}

// Going back is a way to open the server to everybody: the version before may have no invite code.
func TestGoingBack(t *testing.T) {
	needs(t, "bash", "jq")
	const (
		invited = ownVersion + `,{"name":"INVITE_CODE","value":"` + code + `"}`
		public  = `{"bindings":[{"role":"roles/run.invoker","members":["allUsers"]}]}`
		private = `{"bindings":[]}`
	)
	for _, c := range []struct {
		name, target, policy string
		goes                 bool
	}{
		{"public, to a version with a code", invited, public, true},
		{"public, to one anybody may join", ownVersion, public, false},
		{"public, to one nobody may join", ownVersion + `,{"name":"REGISTRATION","value":"closed"}`, public, true},
		{"public, to the example page", `{"name":"OTHER","value":"x"}`, public, false},
		{"private", ownVersion, private, true},
	} {
		did, printed, err := setup(t, service(invited, c.target, c.policy), "back", "phones-2")
		went := strings.Contains(did, "update-traffic") && strings.Contains(did, "--to-revisions=phones-2=100")
		if went != c.goes || (err == nil) != c.goes || strings.Contains(printed, code) {
			t.Error(c.name, err, did, printed)
		}
	}
	// A look that fails does not count as private.
	if did, printed, err := setup(t, map[string]string{"gcloud": `case "$*" in *update-traffic*) echo "$*" >>"$DONE" ;; *) exit 1 ;; esac`}, "back", "phones-1"); err == nil || did != "" {
		t.Error(err, did, printed)
	}
	// The deploy says to go back that way.
	_, printed := deployed(t, ownVersion, "INVITE_CODE="+code)
	if !strings.Contains(printed, "setup.sh back phones-1") || strings.Contains(printed, "--to-revisions") {
		t.Error(printed)
	}
}

func TestCheckSaysAnOpenServerAnybodyMayJoinIsWrong(t *testing.T) {
	needs(t, "bash", "jq")
	const (
		invited = ownVersion + `,{"name":"INVITE_CODE","value":"` + code + `"}`
		public  = `{"bindings":[{"role":"roles/run.invoker","members":["allUsers"]}]}`
		private = `{"bindings":[]}`
	)
	for _, c := range []struct {
		name, first, second, policy string
		wrong                       string
	}{
		{"invite code", invited, invited, public, ""},
		{"the one with the traffic", ownVersion, invited, public, "WRONG: phones-1"},
		{"the one beside it", invited, ownVersion, public, "WRONG: phones-2"},
		{"private", ownVersion, ownVersion, private, ""},
	} {
		fakes := service(c.first, c.second, c.policy)
		fakes["curl"] = `printf 403`
		_, printed, _ := setup(t, fakes, "check")
		if said := strings.Contains(printed, "WRONG: phones-"); said != (c.wrong != "") || !strings.Contains(printed, c.wrong) || strings.Contains(printed, code) {
			t.Error(c.name, printed)
		}
	}
}

// Pro is sold only where it was said, and one switch turns it off again.
func TestDeployCarriesTheShop(t *testing.T) {
	needs(t, "bash", "jq")
	const project, key = "proj_abc123", "REVENUECAT_SECRET_KEY=phones-revenuecat-key:latest"
	all := []string{"SHOP=1", "ROUTINE_LIMIT_FROM=2030-01-31", "REVENUECAT_PROJECT_ID=" + project}
	for _, c := range []struct {
		name      string
		env       []string
		want, not []string
		says      string
	}{
		{"nothing said", nil, nil, []string{"SHOP", "ROUTINE_LIMIT_FROM", "REVENUECAT"}, ""},
		{"all of it", all, []string{"|SHOP=true|", "|ROUTINE_LIMIT_FROM=2030-01-31|", "|REVENUECAT_PROJECT_ID=" + project, key}, nil, ""},
		{"a moment", []string{"SHOP=true", "ROUTINE_LIMIT_FROM=2030-01-31T08:00:00+02:00"}, []string{"|ROUTINE_LIMIT_FROM=2030-01-31T08:00:00+02:00"}, []string{"REVENUECAT"}, "WARNING: SHOP without REVENUECAT_PROJECT_ID"},
		{"other free limits", []string{"SHOP=1", "FREE_SCANS_A_DAY=5", "FREE_CHART_MONTHS=none", "FREE_MUSCLE_MAP=month"}, []string{"|FREE_SCANS_A_DAY=5", "|FREE_CHART_MONTHS=none", "|FREE_MUSCLE_MAP=month"}, []string{"FREE_PROGRAMS"}, ""},
		{"limits without the shop", []string{"SHOP=0", "FREE_SCANS_A_DAY=5"}, nil, []string{"FREE_"}, "FREE_SCANS_A_DAY is left out"},
		// Accounts that are deleted later still have a customer there.
		{"switched off by the one switch", append(all[1:], "SHOP=0"), []string{"|REVENUECAT_PROJECT_ID=" + project, key}, []string{"SHOP=", "ROUTINE_LIMIT_FROM"}, "ROUTINE_LIMIT_FROM is left out"},
	} {
		asked, printed := deployed(t, ownVersion, append(c.env, "INVITE_CODE="+code)...)
		if !strings.Contains(asked, "gcloud run deploy") || !strings.Contains(printed, c.says) || strings.Contains(printed, project) {
			t.Error(c.name, asked, printed)
		}
		for _, w := range c.want {
			if !strings.Contains(asked, w) {
				t.Error(c.name, "asked without", w, asked)
			}
		}
		for _, n := range c.not {
			if strings.Contains(asked, n) {
				t.Error(c.name, "asked with", n, asked)
			}
		}
	}
	for _, bad := range [][]string{{"SHOP=yes please"}, {"SHOP=1", "ROUTINE_LIMIT_FROM=31.01.2030"}, {"SHOP=1", "ROUTINE_LIMIT_FROM=2030-01-31|REALLY_OPEN=1"},
		{"SHOP=1", "FREE_PROGRAMS=0"}, {"SHOP=1", "FREE_PROGRAMS=3|REALLY_OPEN=1"}, {"SHOP=1", "FREE_MUSCLE_MAP=3"}} {
		if asked, printed := deployed(t, ownVersion, append(bad, "INVITE_CODE="+code)...); asked != "" || !strings.Contains(printed, "PHONES_") {
			t.Error(bad, asked, printed)
		}
	}
}

// The scripts make the place for a key and never ask for the key or see it.
func TestSetupMakesTheEmptySecrets(t *testing.T) {
	needs(t, "bash", "jq")
	for step, name := range map[string]string{"mail": "phones-smtp-password", "shop": "phones-revenuecat-key"} {
		fakes := map[string]string{"gcloud": `case "$*" in "secrets describe"*) exit 1 ;; *) echo "gcloud $*" >>"$DONE" ;; esac
`}
		did, printed, err := setup(t, fakes, step)
		if err != nil || !strings.Contains(did, "gcloud secrets create "+name+" ") || strings.Contains(did, "versions add") || strings.Contains(did, "data-file") ||
			!strings.Contains(did, "add-iam-policy-binding "+name+" --project=the-project --member=serviceAccount:phones-run@the-project.iam.gserviceaccount.com --role=roles/secretmanager.secretAccessor") {
			t.Error(step, err, did, printed)
		}
	}
}

// The payment company's key is typed into Google's secrets by a person; the workflow does not know it.
func TestWorkflowNamesTheShopAndNotItsKey(t *testing.T) {
	b, err := os.ReadFile(filepath.Join(root, ".github/workflows/deploy-phones.yml"))
	if err != nil {
		t.Skip("NOT TESTED: no workflow beside the backend")
	}
	for _, line := range []string{"SHOP: ${{ vars.PHONES_SHOP }}", "ROUTINE_LIMIT_FROM: ${{ vars.PHONES_ROUTINE_LIMIT_FROM }}",
		"FREE_PROGRAMS: ${{ vars.PHONES_FREE_PROGRAMS }}", "FREE_EXERCISES: ${{ vars.PHONES_FREE_EXERCISES }}", "FREE_SCANS_A_DAY: ${{ vars.PHONES_FREE_SCANS_A_DAY }}",
		"FREE_CHART_MONTHS: ${{ vars.PHONES_FREE_CHART_MONTHS }}", "FREE_SUGGESTIONS: ${{ vars.PHONES_FREE_SUGGESTIONS }}",
		"FREE_CHANGED_WEEKS: ${{ vars.PHONES_FREE_CHANGED_WEEKS }}", "FREE_MUSCLE_MAP: ${{ vars.PHONES_FREE_MUSCLE_MAP }}",
		"REVENUECAT_PROJECT_ID: ${{ secrets.PHONES_REVENUECAT_PROJECT_ID }}"} {
		if !strings.Contains(string(b), " "+line+"\n") {
			t.Error("no line", line)
		}
	}
	if strings.Contains(string(b), "REVENUECAT_SECRET_KEY") {
		t.Error("the workflow names the key")
	}
}
