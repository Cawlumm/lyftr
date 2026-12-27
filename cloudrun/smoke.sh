#!/usr/bin/env bash
# Asks a deployed server for phones what it is and whether its doors are shut. It makes no account.
#
#   ID_TOKEN=… smoke.sh https://… VERSION
#
# ID_TOKEN is Google's proof of who asks, which a private service wants. Its audience is the address of the
# service, also when a version beside it is asked.
set -euo pipefail
url=${1:?an address} version=${2:?a version}

ask() { # METHOD PATH [BODY]: prints the status and then the answer
  # In a header of its own, because the app's own token goes in Authorization. The <( ) stands in curl's own
  # line: kept in a variable first, it is closed before curl reads it.
  curl -sS --max-time 30 -w '\n%{http_code}' -X "$1" "$url$2" -H 'Content-Type: application/json' ${3:+--data "$3"} \
    -H @<(printf '%s' "${ID_TOKEN:+X-Serverless-Authorization: Bearer $ID_TOKEN}")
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
want 401 POST /api/v1/sync '{}' >/dev/null
want 404 GET /api/v1/workouts >/dev/null
# This one asks the database. An address nobody can have.
nobody='{"email":"nobody-smoke@local.test","password":"not a password 1"}'
want 401 POST /api/v1/auth/login "$nobody" >/dev/null
echo "$version answers, and its doors are shut"
