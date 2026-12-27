# shellcheck shell=bash
# shellcheck disable=SC2034 # used by the scripts that read this file
# Shared by setup.sh and deploy.sh. Names of things inside the project; the project itself is never
# written down here (see RUNBOOK.md).

SERVICE=phones
SECRET=phones-jwt-secret
APPLE_SECRET=phones-apple-key
MAIL_SECRET=phones-mail-password
REPOSITORY=phones

die() { printf 'error: %s\n' "$*" >&2; exit 1; }
need() { local n; for n in "$@"; do [[ -n ${!n:-} ]] || die "$n is not set (RUNBOOK.md, 'What must be set')"; done; }
dry() { [[ ${DRY_RUN:-} == 1 ]]; }

# run prints a command that changes something, and runs it unless DRY_RUN=1.
run() {
  printf '+'; printf ' %q' "$@"; printf '\n'
  dry || "$@"
}

# there is true when a command that only looks succeeds. A dry run looks at nothing and lists everything.
there() { ! dry && "$@" >/dev/null 2>&1; }

# says is true when a command that only looks prints something.
says() { local out; ! dry && out=$("$@" 2>/dev/null) && [[ -n $out ]]; }

accounts() {
  RUN_AS=$SERVICE-run@$PROJECT.iam.gserviceaccount.com
  DEPLOY_AS=$SERVICE-deploy@$PROJECT.iam.gserviceaccount.com
}
