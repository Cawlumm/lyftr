# shellcheck shell=bash
# shellcheck disable=SC2034 # used by the scripts that read this file
# Shared by setup.sh and deploy.sh. Names of things inside the project; the project itself is never
# written down here (see RUNBOOK.md).

SERVICE=phones
SECRET=phones-jwt-secret
APPLE_SECRET=phones-apple-key
MAIL_SECRET=phones-smtp-password
REPOSITORY=phones
AUTH_ROLE=phonesAuth
FIREBASE_SECRET=phones-firebase-key

die() { printf 'error: %s\n' "$*" >&2; exit 1; }
need() { local n; for n in "$@"; do [[ -n ${!n:-} ]] || die "$n is not set (RUNBOOK.md, 'What must be set')"; done; }
dry() { [[ ${DRY_RUN:-} == 1 ]]; }

# run prints a command that changes something, and runs it unless DRY_RUN=1. Of the settings it prints the
# names only: the deploy workflow's log is public, and GitHub blots out a secret only as it is written,
# which a value quoted for the shell, or one of a list, is not.
run() {
  printf '+'
  local arg
  for arg in "$@"; do
    case $arg in
      --set-env-vars=^\|^*) printf ' --set-env-vars=%s' "$(names '|' "${arg#*^|^}")" ;;
      --set-env-vars=* | --set-secrets=*) printf ' %s=%s' "${arg%%=*}" "$(names , "${arg#*=}")" ;;
      *) printf ' %q' "$arg" ;;
    esac
  done
  printf '\n'
  dry || "$@"
}

# names SEPARATOR LIST: the names of a list of NAME=value, with commas.
names() {
  local all pair out=
  IFS=$1 read -ra all <<<"$2"
  for pair in "${all[@]}"; do out+=${out:+,}${pair%%=*}; done
  printf '%s' "$out"
}

# there is true when a command that only looks succeeds. A dry run looks at nothing and lists everything.
there() { ! dry && "$@" >/dev/null 2>&1; }

# says is true when a command that only looks prints something.
says() { local out; ! dry && out=$("$@" 2>/dev/null) && [[ -n $out ]]; }

accounts() {
  RUN_AS=$SERVICE-run@$PROJECT.iam.gserviceaccount.com
  DEPLOY_AS=$SERVICE-deploy@$PROJECT.iam.gserviceaccount.com
}
