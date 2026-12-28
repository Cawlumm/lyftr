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
		fakes["curl"] = `case "$*" in *api/v1/info*) printf '{"data":{"version":"v1","phone_sync":true}}\n200' ;;
  *auth/register*) printf '{}\n403' ;; *api/v1/workouts*) printf '{}\n404' ;; *api/v1/*) printf '{}\n401' ;; *) printf '{}\n200' ;; esac
`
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
			[]string{"PROJECT=the-project", "SERVER_ACCOUNT=a@example.com", "GOOGLE_AUDIENCE=none", "OWN_MAIL=1", "SETTINGS={" + c.settings + "}"},
			"cloudrun/check-firebase.sh")
		if (err == nil) != c.good {
			t.Error(c.name, err, out)
		}
	}
}
