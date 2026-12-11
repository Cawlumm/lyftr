#!/bin/sh
# drill.sh: prove the replica can be restored and is fresh. Run on the machine
# (fly ssh console -C /app/drill.sh) or in the smoke test. Restores to a scratch file, never
# the live path, checks integrity and that the newest refresh token is recent, deletes the
# scratch file, and prints no user data. Exit 0 = healthy; non-zero with a one-line reason.
set -eu

MAX_HOURS="${DRILL_MAX_AGE_HOURS:-72}"
CONFIG=/etc/litestream.yml
LIVE_PATH=/app/data/lyftr.db

fail() {
  echo "DRILL FAIL: $1" >&2
  exit 1
}

case "$MAX_HOURS" in
  ''|*[!0-9]*) fail "DRILL_MAX_AGE_HOURS must be a whole number" ;;
esac

# shellcheck source=replica-url.sh
. /app/replica-url.sh

SCRATCH="$(mktemp -d /tmp/drill.XXXXXX)"
trap 'rm -rf "$SCRATCH"' EXIT INT TERM

# The config names LIVE_PATH only to find the replica; -o redirects the output elsewhere.
litestream restore -config "$CONFIG" -o "$SCRATCH/lyftr.db" "$LIVE_PATH" >"$SCRATCH/restore.log" 2>&1 \
  || fail "restore from the replica failed"
[ -s "$SCRATCH/lyftr.db" ] || fail "restore produced no database"

result="$(sqlite3 "$SCRATCH/lyftr.db" 'PRAGMA integrity_check;' 2>/dev/null)" \
  || fail "integrity_check could not run"
[ "$result" = "ok" ] || fail "integrity_check did not print ok"

# refresh_tokens.created_at is a unix-seconds INTEGER (db/migrations.go), so no substr() is
# needed here; that gotcha applies to the TEXT time columns such as workouts.started_at.
age="$(sqlite3 "$SCRATCH/lyftr.db" "SELECT CAST(strftime('%s','now') - MAX(created_at) AS INTEGER) FROM refresh_tokens;" 2>/dev/null)" \
  || fail "could not read refresh_tokens"
[ -n "$age" ] || fail "refresh_tokens is empty, so replication freshness cannot be shown"
[ "$age" -le $((MAX_HOURS * 3600)) ] || fail "newest refresh token in the replica is older than ${MAX_HOURS} h (replication may have stalled)"

echo "DRILL OK: restored, integrity ok, newest refresh token $((age / 60)) min old"
