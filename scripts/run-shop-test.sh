#!/usr/bin/env bash
# A hosted-style server on this computer, to try a Test Store purchase from a phone: phones only, the
# Firestore emulator, SHOP on, every account limited, built-in logins. Nothing calls Google and no
# RevenueCat secret key is set. Everything runs under `heavy` with names of its own, on ports of its own,
# beside the usual dev stack on :3000 and :8081.
#
#   scripts/run-shop-test.sh start    # the emulator and the API
#   scripts/run-shop-test.sh expo     # Expo for this worktree, pointed at them
#   scripts/run-shop-test.sh status
#   scripts/run-shop-test.sh stop     # all three
#
# Accounts and their data live in memory: `stop` forgets them, and a phone still signed in to one is
# then told there is no such account.
#
# The RevenueCat Test Store key goes in apps/app/.env.local (see apps/app/.env.example); Expo reads it.
# SHOP_TEST_HOST is the address the phone uses; by default this computer's Tailscale address, which a
# development build takes over plain http.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
CACHE="${SHOP_TEST_CACHE:-$HOME/.cache/lyftr-shop-test}"
API_PORT="${SHOP_TEST_API_PORT:-3010}"
STORE_PORT="${SHOP_TEST_STORE_PORT:-8086}"
EXPO_PORT="${SHOP_TEST_EXPO_PORT:-8091}"
JAR="$CACHE/cloud-firestore-emulator/cloud-firestore-emulator.jar"
JDK=java-25-openjdk

host() {
  local h="${SHOP_TEST_HOST:-$(tailscale ip -4 2>/dev/null | head -1 || true)}"
  [ -n "$h" ] || { echo "Set SHOP_TEST_HOST to the address the phone reaches this computer at." >&2; exit 1; }
  echo "$h"
}

# Waits for an address to answer, a minute at most.
up() {
  for _ in $(seq 120); do curl -fs --max-time 2 "$1" >/dev/null 2>&1 && return 0; sleep 0.5; done
  echo "No answer from $1. Look at: heavy logs $2" >&2; return 1
}

# A port another program holds is never taken over.
free_port() {
  if ss -ltn "( sport = :$1 )" | grep -q LISTEN; then echo "Port $1 is in use." >&2; exit 1; fi
}

running() { systemctl --user -q is-active "lyftr-$1.service"; }

# Google's emulator is one jar in the image CI uses, built for the Java that image has. Both are copied
# out once, so that it runs here under the memory cap and not in a container.
fetch_emulator() {
  [ -f "$CACHE/fetched" ] && return 0
  local image cid link
  image="$(sed -n 's/^ *EMULATOR: *//p' "$REPO/.github/workflows/ci.yml")"
  cid="$(docker create --pull=never "$image")" || { echo "Pull the image once: docker pull $image" >&2; exit 1; }
  rm -rf "$CACHE/java" "$CACHE/java-etc" "$CACHE/$JDK" "$CACHE/$JDK-amd64" "$CACHE/cloud-firestore-emulator"
  docker cp "$cid:/google-cloud-sdk/platform/cloud-firestore-emulator" "$CACHE/"
  # As tar streams: `docker cp` itself refuses links that point out of the folder.
  docker cp "$cid:/usr/lib/jvm/$JDK-amd64" - | tar -x -C "$CACHE" && mv "$CACHE/$JDK-amd64" "$CACHE/java"
  docker cp "$cid:/etc/$JDK" - | tar -x -C "$CACHE" && mv "$CACHE/$JDK" "$CACHE/java-etc"
  docker rm "$cid" >/dev/null
  # Its settings are links into the image's /etc.
  find "$CACHE/java" -type l -lname "/etc/$JDK/*" | while read -r link; do
    ln -sfn "$CACHE/java-etc/$(readlink "$link" | sed "s|^/etc/$JDK/||")" "$link"
  done
  # Written last, so that a copy that stopped halfway is made again.
  touch "$CACHE/fetched"
}

start() {
  mkdir -p "$CACHE/server"
  running shop-store || free_port "$STORE_PORT"
  running shop-api || free_port "$API_PORT"
  fetch_emulator
  if ! running shop-api; then
    (cd "$REPO/backend" && heavy run --mem 2G -- env GOTOOLCHAIN=go1.26.11 TAGS=firestore sh build.sh)
    mv "$REPO/backend/lyftr-api" "$CACHE/server/lyftr-api"
  fi
  heavy start shop-store --mem 700M --dir "$CACHE" -- "$CACHE/java/bin/java" -Xmx384m -Duser.language=en -cp "$JAR" com.google.cloud.datastore.emulator.firestore.CloudFirestore --host=127.0.0.1 --port="$STORE_PORT"
  up "http://127.0.0.1:$STORE_PORT/" shop-store
  [ -s "$CACHE/jwt" ] || (umask 077; head -c 48 /dev/urandom | base64 > "$CACHE/jwt")
  # Every setting is named, so that none comes from the shell or from a .env file. FIRESTORE_EMULATOR_HOST
  # is what keeps the client away from Google.
  (umask 077; cat > "$CACHE/server/env" <<ENV
export ENV=development PORT=$API_PORT JWT_SECRET='$(cat "$CACHE/jwt")'
export FIRESTORE_EMULATOR_HOST=127.0.0.1:$STORE_PORT FIRESTORE_PROJECT=demo-lyftr-shop TRUSTED_PROXIES=none
export PHONES_ONLY=true SHOP=true ROUTINE_LIMIT_FROM=2020-01-01 REGISTRATION=open ACCOUNT_LOGIN=own
export REVENUECAT_PROJECT_ID= REVENUECAT_SECRET_KEY= SMTP_HOST= DEMO_MODE=false OEDB_CATALOG_URLS=off
ENV
  )
  heavy start shop-api --mem 300M --dir "$CACHE/server" -- bash -c '. ./env && exec ./lyftr-api'
  up "http://127.0.0.1:$API_PORT/api/v1/info" shop-api
  echo "Server for the phone: http://$(host):$API_PORT"
}

expo() {
  local h; h="$(host)"
  running shop-expo || free_port "$EXPO_PORT"
  # LYFTR_DEV_SLUG (app.config.js): Expo Go keeps this run's storage apart from the usual app's.
  heavy start shop-expo --mem 2G --dir "$REPO/apps/app" -- env LYFTR_DEV_SLUG=lyftr-shop-test EXPO_PUBLIC_PHONE=1 \
    EXPO_PUBLIC_CLOUD_SERVER_URL="http://$h:$API_PORT" REACT_NATIVE_PACKAGER_HOSTNAME="$h" CI=1 \
    fnm exec --using=22 -- npx expo start --port "$EXPO_PORT" --clear
  up "http://127.0.0.1:$EXPO_PORT/status" shop-expo
  echo "In Expo Go open: exp://$h:$EXPO_PORT"
}

case "${1:-}" in
  start) start ;;
  expo) expo ;;
  status) for s in shop-store shop-api shop-expo; do if running $s; then echo "$s running"; else echo "$s stopped"; fi; done ;;
  stop) for s in shop-expo shop-api shop-store; do if running $s; then heavy stop $s; echo "$s stopped"; fi; done ;;
  *) echo "usage: $0 start|expo|status|stop" >&2; exit 2 ;;
esac
