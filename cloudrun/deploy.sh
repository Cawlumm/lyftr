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
accounts
at=(--region="$REGION" --project="$PROJECT")

settings=(
  ENV=production
  PHONES_ONLY=true
  "FIRESTORE_PROJECT=$PROJECT"
  "FIRESTORE_DATABASE=$DATABASE"
  "REGISTRATION=$REGISTRATION"
  # Requests come from Google's front, which has an address of this range inside the container and adds
  # the caller's own at the end of X-Forwarded-For. Without it all callers are one, and share one limit.
  TRUSTED_PROXIES=169.254.0.0/16
  # A day. Each renewal wakes the server and writes twice; a token is void at once when its person signs out
  # everywhere or changes the password, however long it lasts.
  JWT_EXPIRY=86400
  GOMEMLIMIT=200MiB
)
# Signing in with Apple or Google, off for each one that is not named. The server refuses half of Apple's.
# Mail for reset codes, off without SMTP_HOST. Terms and a privacy policy, which sign-up then asks to agree to.
# The server refuses half of either.
for name in GOOGLE_CLIENT_IDS APPLE_CLIENT_IDS APPLE_TEAM_ID APPLE_KEY_ID \
  SMTP_HOST SMTP_PORT SMTP_USER SMTP_FROM TERMS_URL PRIVACY_URL; do
  if [ -n "${!name:-}" ]; then settings+=("$name=${!name}"); fi
done
secrets="JWT_SECRET=$SECRET:latest"
if [ -n "${APPLE_CLIENT_IDS:-}" ]; then secrets+=",APPLE_PRIVATE_KEY=$APPLE_SECRET:latest"; fi
if [ -n "${SMTP_HOST:-}" ]; then secrets+=",SMTP_PASSWORD=$MAIL_SECRET:latest"; fi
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
before=$(gcloud run services describe "$SERVICE" "${at[@]}" --format=json | jq -r '[.status.traffic[] | select((.percent // 0) > 0) | .revisionName] | first // empty')
run gcloud run services update-traffic "$SERVICE" "${at[@]}" --to-tags=next=100 --quiet
echo "Running $version. To go back: gcloud run services update-traffic $SERVICE --region=… --project=… --to-revisions=${before:-?}=100"
