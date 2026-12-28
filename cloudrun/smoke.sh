#!/usr/bin/env bash
# Asks a deployed server for phones what it is and whether its doors are shut. It makes no account.
#
#   ID_TOKEN=… smoke.sh https://… VERSION
#
# ID_TOKEN is Google's proof of who asks, which a private service wants. Its audience is the address of the
# service, also when a version beside it is asked.
#
# With SMOKE_ACCOUNT=1 it also makes an account with a made-up address, signs in to it and deletes it. Only
# by hand, and only while REGISTRATION is open: it is what shows that the server can keep a password.
# Where the server asks for an invite code, give it as INVITE_CODE in the environment.
set -euo pipefail
url=${1:?an address} version=${2:?a version}

as() { # curl with whoever is asking
  # In a header of its own, because the app's own token goes in Authorization. The <( ) stands in curl's own
  # line: kept in a variable first, it is closed before curl reads it.
  curl -sS --max-time 30 "$@" \
    -H @<(printf '%s' "${ID_TOKEN:+X-Serverless-Authorization: Bearer $ID_TOKEN}") \
    -H @<(printf '%s' "${TOKEN:+Authorization: Bearer $TOKEN}")
}
ask() { # METHOD PATH [BODY]: prints the status and then the answer
  # The body comes in on stdin: it can hold the invite code, which no other program should read.
  as -w '\n%{http_code}' -X "$1" "$url$2" -H 'Content-Type: application/json' ${3:+--data-binary @-} <<<"${3:-}"
}
want() { # STATUS METHOD PATH [BODY]
  local out; out=$(ask "${@:2}")
  [[ ${out##*$'\n'} == "$1" ]] || { echo "error: $2 $3 answered ${out##*$'\n'}, not $1" >&2; exit 1; }
  printf '%s' "${out%$'\n'*}"
}

want 200 GET /health >/dev/null
info=$(want 200 GET /api/v1/info)
jq -e --arg v "$version" '.data.version == $v and .data.phone_sync == true' <<<"$info" >/dev/null ||
  { echo "error: not version $version with phone_sync: $info" >&2; exit 1; }
# Nothing that stands in front, Firebase Hosting at an address of our own, may keep an answer.
grep -qi '^cache-control:.*no-store' <<<"$(as -o /dev/null -D - "$url/api/v1/info")" ||
  { echo "error: the answers of the API may be kept: no Cache-Control: no-store" >&2; exit 1; }
want 401 POST /api/v1/sync '{}' >/dev/null
want 404 GET /api/v1/workouts >/dev/null
# This one asks the database. An address nobody can have.
nobody='{"email":"nobody-smoke@local.test","password":"not a password 1"}'
want 401 POST /api/v1/auth/login "$nobody" >/dev/null
if [[ ${SMOKE_ACCOUNT:-} == 1 ]]; then
  password=$(head -c 18 /dev/urandom | base64)
  if [ -z "${INVITE_CODE:-}" ] && jq -e '.data.invite_required == true' <<<"$info" >/dev/null; then
    echo "error: this server asks for an invite code: set INVITE_CODE" >&2; exit 1
  fi
  export INVITE_CODE=${INVITE_CODE:-}
  made=$(jq -n --arg e "smoke-$RANDOM$RANDOM@local.test" --arg p "$password" '{email: $e, password: $p, consent: true, invite_code: $ENV.INVITE_CODE}')
  # The account goes also when a step after its making fails: the answer to the sign-up has a session.
  TOKEN=$(want 201 POST /api/v1/auth/register "$made" | jq -re .data.token)
  gone() { want 200 DELETE /api/v1/me "$(jq -n --arg p "$password" '{current_password: $p}')" >/dev/null; }
  trap gone EXIT
  signed=$(want 200 POST /api/v1/auth/login "$made")
  TOKEN=$(jq -re .data.token <<<"$signed")
  trap - EXIT
  gone
  unset TOKEN
  want 401 POST /api/v1/auth/login "$made" >/dev/null
  echo "an account was made, signed in to and deleted"
fi
echo "$version answers, and its doors are shut"
