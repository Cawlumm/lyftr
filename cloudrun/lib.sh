# shellcheck shell=bash
# shellcheck disable=SC2034 # used by the scripts that read this file
# Shared by setup.sh and deploy.sh. Names of things inside the project; the project itself is never
# written down here (see RUNBOOK.md).

SERVICE=phones
SECRET=phones-jwt-secret
APPLE_SECRET=phones-apple-key
MAIL_SECRET=phones-smtp-password
SHOP_SECRET=phones-revenuecat-key
REPOSITORY=phones
AUTH_ROLE=phonesAuth
FIREBASE_SECRET=phones-firebase-key

die() { printf 'error: %s\n' "$*" >&2; exit 1; }
need() { local n; for n in "$@"; do [[ -n ${!n:-} ]] || die "$n is not set (RUNBOOK.md, 'What must be set')"; done; }
dry() { [[ ${DRY_RUN:-} == 1 ]]; }

# said_yes is true for a setting that is switched on, as a person or a box of the workflow writes it.
said_yes() { [[ $1 == 1 || $1 == true ]]; }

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

# serving reads a service as gcloud describes it in JSON and prints the revision that has the traffic.
serving() { jq -r '[.status.traffic[]? | select((.percent // 0) > 0) | .revisionName] | first // empty'; }

# settings_of prints what a revision was started with, as one JSON object. It holds the invite code, so it
# is for a variable or a pipe and never for the screen.
settings_of() { # REVISION
  gcloud run revisions describe "$1" --region="$REGION" --project="$PROJECT" --format=json |
    jq -c '[.spec.containers[0].env[]? | {(.name): (.value // "")}] | add // {}'
}

# public_members prints who may ask the service that is nobody in particular. Nothing: it is private.
public_members() {
  local policy
  policy=$(gcloud run services get-iam-policy "$SERVICE" --region="$REGION" --project="$PROJECT" --format=json) || return
  jq -r '.bindings[]? | select(.role == "roles/run.invoker") | .members[] | select(. == "allUsers" or . == "allAuthenticatedUsers")' <<<"$policy"
}

# reachable prints the revisions that can be asked: the one with the traffic and any with an address of its own.
reachable() {
  local service
  service=$(gcloud run services describe "$SERVICE" --region="$REGION" --project="$PROJECT" --format=json) || return
  jq -r '[.status.traffic[]? | select((.percent // 0) > 0 or .tag) | .revisionName] | unique[]' <<<"$service"
}

# unfit prints why everybody may not reach a revision, and nothing when they may: it must be our server and
# have an invite code, say REALLY_OPEN, or let nobody register. What counts is what it was started with, not what the GitHub
# environment says now.
unfit() { # REVISION
  local settings
  settings=$(settings_of "$1") || return
  jq -r 'if .PHONES_ONLY != "true" then "is not our server: deploy first"
    elif .REGISTRATION == "closed" or (.INVITE_CODE // "") != "" or .REALLY_OPEN == "1" or .REALLY_OPEN == "true" then empty
    else "has no invite code and no REALLY_OPEN" end' <<<"$settings"
}

# google sends a request to a Google address as whoever is signed in. The token is not an argument,
# which every program on the machine could read.
google() { # METHOD URL [BODY]
  printf '+ %s %s\n' "$1" "$2"
  dry || curl -fsS -X "$1" "$2" -H @<(printf 'Authorization: Bearer %s\n' "$(gcloud auth print-access-token)") \
    -H "x-goog-user-project: $PROJECT" -H 'Content-Type: application/json' ${3:+--data "$3"}
}

accounts() {
  RUN_AS=$SERVICE-run@$PROJECT.iam.gserviceaccount.com
  DEPLOY_AS=$SERVICE-deploy@$PROJECT.iam.gserviceaccount.com
}
