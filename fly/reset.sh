#!/bin/sh
# reset.sh — puts the public demo back: at every start and every hour (entrypoint.sh).
#
# The sample data is built from the code (backend/seed), with dates counted from now, so the demo
# never ages and follows the schema. There is no stored copy to take or refresh. A lyftr.seed.db
# left on the volume by an earlier build is not read.
#
# `demo-reset` deletes every account and writes the demo account again in one transaction, so the
# server keeps running and a failure at any step leaves the old data in place. It keeps the
# exercise catalog, exercise ids and the last catalog sync.
set -e
APP="${LYFTR_BIN:-/app/lyftr-api}"
LIVE="${DB_PATH:-/app/data/lyftr.db}"

if [ ! -f "$LIVE" ]; then
    echo "[reset] $(date): no database yet — the backend creates it and the sample data"
    exit 0
fi

if ! "$APP" demo-reset --delete-every-account; then
    echo "[reset] $(date): failed — the data is as it was, trying again next hour"
    exit 1
fi
# Visitors' exercise photos, now that no exercise points at them.
rm -rf "$(dirname "$LIVE")/exercise-photos"
echo "[reset] $(date): done"
