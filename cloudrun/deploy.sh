#!/usr/bin/env bash
# Puts an image on the hosted server for phones: first beside the running one, where only this script
# reaches it, and after it has passed smoke.sh in its place. The deploy workflow runs it.
#
#   deploy.sh IMAGE@sha256:… VERSION
#
# Every setting of the server is here. It stays as private or as public as it was.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=lib.sh
. "$here/lib.sh"

need PROJECT REGION
image=${1:?an image} version=${2:?a version}
[[ $image == *@sha256:* ]] || die "the image must be named by its digest"
DATABASE=${DATABASE:-(default)}
REGISTRATION=${REGISTRATION:-closed}
# What one day may cost, where nothing else is said: new accounts in all and from one network, and reads of
# the parcels read for one account's phones and its exports. 0 turns one off.
SIGNUP_DAILY_LIMIT=${SIGNUP_DAILY_LIMIT:-200}
SIGNUP_NETWORK_DAILY_LIMIT=${SIGNUP_NETWORK_DAILY_LIMIT:-20}
SYNC_READ_DAILY_LIMIT=${SYNC_READ_DAILY_LIMIT:-6000}
EXPORT_DAILY_LIMIT=${EXPORT_DAILY_LIMIT:-6}
accounts
at=(--region="$REGION" --project="$PROJECT")

# Who makes an account: with INVITE_CODE only who has it. REALLY_OPEN says that anybody may, and is what
# setup.sh open looks for where there is no code. The letters are few because a list is made of the settings.
if [ -n "${INVITE_CODE:-}" ]; then
  [[ $INVITE_CODE =~ ^[A-Za-z0-9_-]{16,}$ ]] || die "INVITE_CODE must be 16 or more letters, digits, - or _"
fi

# Where anybody may make an account, there is something to agree to.
if [ "$REGISTRATION" = open ] && [ -z "${INVITE_CODE:-}" ] && { [ -z "${TERMS_URL:-}" ] || [ -z "${PRIVACY_URL:-}" ]; } &&
  ! said_yes "${OPEN_WITHOUT_TERMS:-}"; then
  die "REGISTRATION=open without TERMS_URL and PRIVACY_URL: set the variables PHONES_TERMS_URL and PHONES_PRIVACY_URL, or the secret PHONES_INVITE_CODE, or the variable PHONES_OPEN_WITHOUT_TERMS=1 if that is wanted"
fi

# Through Firebase Hosting the last address of X-Forwarded-For is one of Google's and the caller's stands
# before it. BEHIND_HOSTING has these passed over, which is only for after it was seen to be so
# (RUNBOOK.md, 'Whose address'). They are Google's own fronts, none of those it rents to its customers
# (gstatic.com/ipranges/goog.json without cloud.json), so that no rented server can name another caller.
proxies=169.254.0.0/16
if said_yes "${BEHIND_HOSTING:-}"; then
  proxies+=,35.191.0.0/16,64.233.160.0/19,66.102.0.0/20,66.249.64.0/19,72.14.192.0/18,74.125.0.0/16
  proxies+=,108.177.0.0/17,130.211.0.0/22,142.250.0.0/15,172.217.0.0/16,172.253.0.0/16,173.194.0.0/16
  proxies+=,192.178.0.0/15,209.85.128.0/17,216.58.192.0/19,216.239.32.0/19
  proxies+=,2001:4860::/32,2404:6800::/32,2607:f8b0::/32,2800:3f0::/32,2a00:1450::/32,2c0f:fb50::/32
fi

settings=(
  ENV=production
  PHONES_ONLY=true
  "FIRESTORE_PROJECT=$PROJECT"
  "FIRESTORE_DATABASE=$DATABASE"
  "REGISTRATION=$REGISTRATION"
  # Requests come from Google's front, which has an address of this range inside the container and adds
  # the caller's own at the end of X-Forwarded-For. Without it all callers are one, and share one limit.
  "TRUSTED_PROXIES=$proxies"
  # A day. Each renewal wakes the server and writes twice; a token is void at once when its person signs out
  # everywhere or changes the password, however long it lasts.
  JWT_EXPIRY=86400
  "SIGNUP_DAILY_LIMIT=$SIGNUP_DAILY_LIMIT"
  "SIGNUP_NETWORK_DAILY_LIMIT=$SIGNUP_NETWORK_DAILY_LIMIT"
  "SYNC_READ_DAILY_LIMIT=$SYNC_READ_DAILY_LIMIT"
  "EXPORT_DAILY_LIMIT=$EXPORT_DAILY_LIMIT"
  GOMEMLIMIT=200MiB
)
# Who keeps the passwords. With firebase, Google does, and Apple and Google sign in through it
# (FIREBASE_PROVIDERS), so GOOGLE_CLIENT_IDS is not set then. RUNBOOK.md, "Passwords with Firebase".
# It must be said: left out by mistake it would move a server from one to the other, and passwords do not move.
case ${ACCOUNT_LOGIN:-} in
  own | firebase) ;;
  *) die "ACCOUNT_LOGIN is own or firebase: set the variable PHONES_ACCOUNT_LOGIN of the GitHub environment phones to own (the server keeps the passwords) or firebase (Google does)" ;;
esac
# And it must be what the running version has, unless ACCOUNT_LOGIN_SWITCH says that the change is meant.
# What runs is the revision that has the traffic: the service's own settings are those of the last try.
running=
if ! dry; then
  revision=$(gcloud run services describe "$SERVICE" "${at[@]}" --format=json | serving)
  if [ -n "$revision" ]; then
    had=$(settings_of "$revision")
    # Empty for the example page that setup.sh puts there first, which is not our server.
    running=$(jq -r 'if .PHONES_ONLY == "true" then .ACCOUNT_LOGIN // "own" else "" end' <<<"$had")
    # A secret that was deleted or misspelt reads as no invite code, and would let everybody in.
    if [ -z "${INVITE_CODE:-}" ] && ! said_yes "${REALLY_OPEN:-}" && jq -e '(.INVITE_CODE // "") != ""' <<<"$had" >/dev/null; then
      die "the running server has an invite code and this deploy would drop it. Set the secret PHONES_INVITE_CODE, or the variable PHONES_REALLY_OPEN=1 if it is meant to go"
    fi
    [ -z "$running" ] || [ "$running" = "$ACCOUNT_LOGIN" ] || said_yes "${ACCOUNT_LOGIN_SWITCH:-}" ||
      die "the running server has ACCOUNT_LOGIN=$running and this deploy says $ACCOUNT_LOGIN. Passwords do not move from one to the other (RUNBOOK.md, 'Leaving Firebase'). If it is meant, run the workflow with switch_account_login ticked"
  fi
fi
if [ "$ACCOUNT_LOGIN" = firebase ]; then
  [ -z "${GOOGLE_CLIENT_IDS:-}" ] || die "with Firebase, Google sign-in is FIREBASE_PROVIDERS=google: unset GOOGLE_CLIENT_IDS"
  settings+=(ACCOUNT_LOGIN=firebase "FIREBASE_PROJECT=$PROJECT")
  if [ -n "${FIREBASE_PROVIDERS:-}" ]; then settings+=("FIREBASE_PROVIDERS=$FIREBASE_PROVIDERS"); fi
fi
# Signing in with Apple or Google, off for each one that is not named. The server refuses half of Apple's.
# Mail for reset codes, off without SMTP_HOST. Terms and a privacy policy, which sign-up then asks to agree to.
# The server refuses half of either.
for name in GOOGLE_CLIENT_IDS APPLE_CLIENT_IDS APPLE_TEAM_ID APPLE_KEY_ID \
  SMTP_HOST SMTP_PORT SMTP_USER SMTP_FROM MAIL_DAILY_LIMIT TERMS_URL PRIVACY_URL INVITE_CODE REALLY_OPEN; do
  if [ -n "${!name:-}" ]; then settings+=("$name=${!name}"); fi
done
# Selling Pro (RUNBOOK.md, "Selling Pro"), off unless SHOP says so. One switch turns it off again: a launch
# date without a shop, which the server refuses, is then left out and not an error.
FREE_LIMITS="FREE_PROGRAMS FREE_EXERCISES FREE_SCANS_A_DAY FREE_CHART_MONTHS FREE_SUGGESTIONS FREE_CHANGED_WEEKS FREE_MUSCLE_MAP"
case ${SHOP:-} in
  1 | true)
    settings+=(SHOP=true)
    if [ -n "${ROUTINE_LIMIT_FROM:-}" ]; then
      [[ $ROUTINE_LIMIT_FROM =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9:.]+(Z|[+-][0-9:]+))?$ ]] ||
        die "ROUTINE_LIMIT_FROM must be a date such as 2030-01-31: look at the variable PHONES_ROUTINE_LIMIT_FROM"
      settings+=("ROUTINE_LIMIT_FROM=$ROUTINE_LIMIT_FROM")
    fi
    # What is free, each only where it differs from the server's own number.
    for name in $FREE_LIMITS; do
      [ -n "${!name:-}" ] || continue
      if [ "$name" = FREE_MUSCLE_MAP ]; then may='^(week|month|none)$'; else may='^([1-9][0-9]{0,2}|1000|none)$'; fi
      [[ ${!name} =~ $may ]] ||
        die "$name must be a number from 1 to 1000 (FREE_MUSCLE_MAP: week or month), or none for no limit: look at the variable PHONES_$name"
      settings+=("$name=${!name}")
    done
    [ -n "${REVENUECAT_PROJECT_ID:-}" ] ||
      echo "WARNING: SHOP without REVENUECAT_PROJECT_ID: the payment customers of deleted accounts are only noted, not deleted (RUNBOOK.md)"
    ;;
  '' | 0 | false)
    if [ -n "${ROUTINE_LIMIT_FROM:-}" ]; then echo "SHOP is off, so ROUTINE_LIMIT_FROM is left out"; fi
    for name in $FREE_LIMITS; do
      if [ -n "${!name:-}" ]; then echo "SHOP is off, so $name is left out"; fi
    done
    ;;
  *) die "SHOP is 1 or 0: look at the variable PHONES_SHOP" ;;
esac
# Photos of own exercises on the account (RUNBOOK.md, "Photos"), off unless PHOTOS says so. Off stops new
# photos only: those there are can still be read and removed.
case ${PHOTOS:-} in
  1 | true) settings+=(PHONE_PHOTOS=true "PHOTO_UPLOAD_DAILY_LIMIT=${PHOTO_UPLOAD_DAILY_LIMIT:-60}") ;;
  '' | 0 | false) ;;
  *) die "PHOTOS is 1 or 0: look at the variable PHONES_PHOTOS" ;;
esac
secrets="JWT_SECRET=$SECRET:latest"
# Not only while SHOP is on: who deletes their account after that is still to be forgotten there.
if [ -n "${REVENUECAT_PROJECT_ID:-}" ]; then
  settings+=("REVENUECAT_PROJECT_ID=$REVENUECAT_PROJECT_ID")
  secrets+=",REVENUECAT_SECRET_KEY=$SHOP_SECRET:latest"
fi
if [ -n "${APPLE_CLIENT_IDS:-}" ]; then secrets+=",APPLE_PRIVATE_KEY=$APPLE_SECRET:latest"; fi
if [ -n "${SMTP_HOST:-}" ]; then secrets+=",SMTP_PASSWORD=$MAIL_SECRET:latest"; fi
# Only where Google refused a call without a key: then a key that is in no mail and no app.
if [ "$ACCOUNT_LOGIN" = firebase ] && [ "${FIREBASE_KEY:-}" = secret ]; then secrets+=",FIREBASE_API_KEY=$FIREBASE_SECRET:latest"; fi
# With Firebase the mail server is what lets the server mail the link for a new password itself; PUBLIC_URL is
# the address in that link, the service's own unless one is named.
if [ "$ACCOUNT_LOGIN" = firebase ]; then
  if [ -n "${SMTP_HOST:-}" ]; then
    public=${PUBLIC_URL:-}
    if [ -z "$public" ]; then
      if dry; then public=https://THE-SERVICE; else public=$(gcloud run services describe "$SERVICE" "${at[@]}" --format='value(status.url)'); fi
    fi
    settings+=("PUBLIC_URL=$public")
  else
    echo "WARNING: no SMTP_HOST, so Google mails its own link for a new password, which does not open our page (RUNBOOK.md)"
  fi
fi
joined=$(printf '%s|' "${settings[@]}")

# --max and --min are of the whole service, so an old and a new version together are never more than two.
# Under 512 MiB Google asks for the first generation.
run gcloud run deploy "$SERVICE" "${at[@]}" --image="$image" --tag=next --no-traffic \
  --service-account="$RUN_AS" --set-env-vars="^|^${joined%|}" --set-secrets="$secrets" \
  --execution-environment=gen1 --cpu=1 --memory=256Mi --concurrency=20 --min=0 --max=2 --cpu-throttling --cpu-boost \
  --timeout=60 --startup-probe=httpGet.path=/health,periodSeconds=1,timeoutSeconds=1,failureThreshold=30 --quiet

if dry; then echo "+ smoke.sh, then all traffic to the new version"; exit; fi

url=$(gcloud run services describe "$SERVICE" "${at[@]}" --format=json | jq -re '.status.traffic[] | select(.tag == "next") | .url')
"$here/smoke.sh" "$url" "$version"
before=$(gcloud run services describe "$SERVICE" "${at[@]}" --format=json | serving)
run gcloud run services update-traffic "$SERVICE" "${at[@]}" --to-tags=next=100 --quiet
# Not the plain gcloud command: the version before may be one that everybody must not reach.
echo "Running $version. To go back: cloudrun/setup.sh back ${before:-?}"
if [ -n "$running" ] && [ "$running" != "$ACCOUNT_LOGIN" ]; then
  echo "That version has ACCOUNT_LOGIN=$running and this one $ACCOUNT_LOGIN: going back switches the login too. Passwords do not move (RUNBOOK.md, 'Leaving Firebase')."
fi
