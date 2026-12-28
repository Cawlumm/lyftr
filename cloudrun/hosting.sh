#!/usr/bin/env bash
# Firebase Hosting in front of the server, for an address of our own: every path goes to the service, and
# Hosting keeps no files. A person signed in to gcloud as the owner of the project runs it.
#
#   DRY_RUN=1 ./hosting.sh set     print every request and send none
#   ./hosting.sh set               release the configuration
#   ./hosting.sh check             say whether what is released is that
#   ./hosting.sh back              release again what was there before the last release
#   ./hosting.sh off               the site answers "Site Not Found"; set or back bring it back
#
# SITE is the Hosting site, the project's own name unless it is another. The domain is connected to it in the
# console. This speaks REST and not through the firebase tool, which can make the service public by itself:
# here only setup.sh open does that.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=lib.sh
. "$here/lib.sh"

need PROJECT REGION
SITE=${SITE:-$PROJECT}
api=https://firebasehosting.googleapis.com/v1beta1
site=sites/$SITE

wanted() {
  jq -nc --arg service "$SERVICE" --arg region "$REGION" \
    '{rewrites: [{glob: "**", run: {serviceId: $service, region: $region}}]}'
}

# call is google without its line of what it sends, so that the answer alone comes out.
call() { google "$@" | tail -n +2; }

# releases prints the releases, the newest first.
releases() {
  local list
  list=$(call GET "$api/$site/releases?pageSize=10")
  jq -c '[.releases[]?] | sort_by(.releaseTime) | reverse' <<<"$list"
}

# change is google for a request whose answer nobody needs: only the line saying what it does comes out.
change() { google "$@" | sed -n 1p; }

release() { change POST "$api/$site/releases?versionName=$1" '{}'; }

set_up() {
  run gcloud services enable --project="$PROJECT" firebasehosting.googleapis.com
  local body name="$site/versions/VERSION"
  body=$(jq -nc --argjson c "$(wanted)" '{config: $c}')
  if dry; then google POST "$api/$site/versions" "$body"; else name=$(call POST "$api/$site/versions" "$body" | jq -re .name); fi
  change PATCH "$api/$name?update_mask=status" '{"status":"FINALIZED"}'
  release "$name"
  echo "+ $SITE sends every path to the service $SERVICE"
}

check() {
  if dry; then google GET "$api/$site/releases?pageSize=10"; return; fi
  local list
  list=$(releases)
  if jq -e --argjson c "$(wanted)" '.[0] | .type != "SITE_DISABLE" and .version.config == $c' <<<"$list" >/dev/null; then
    echo "as it should be"
  else
    echo "WRONG: what $SITE has released is not the one rewrite to $SERVICE:"
    jq '.[0] | {type, releaseTime, config: .version.config}' <<<"$list"
    return 1
  fi
}

back() {
  if dry; then google GET "$api/$site/releases?pageSize=10"; release "$site/versions/THE-ONE-BEFORE"; return; fi
  local list name
  list=$(releases)
  name=$(jq -r '.[1] | select(.type != "SITE_DISABLE") | .version.name // empty' <<<"$list")
  [ -n "$name" ] || die "there is no version before the last release: hosting.sh off takes the site away"
  release "$name"
  echo "+ $SITE has again what it had before"
}

case ${1:-} in
  set) set_up ;;
  check) check ;;
  back) back ;;
  off) change POST "$api/$site/releases" '{"type":"SITE_DISABLE"}' ;;
  *) die "usage: hosting.sh set|check|back|off" ;;
esac
