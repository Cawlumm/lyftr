#!/bin/sh
# Sourced (not executed) by entrypoint.sh and drill.sh: sets LITESTREAM_REPLICA_URL, the one
# variable litestream.yml reads. CI's smoke test sets it to a file:// URL itself; production
# sets the three bucket variables as Fly secrets and gets an R2 URL. R2 wants region "auto".
if [ -z "${LITESTREAM_REPLICA_URL:-}" ]; then
  : "${LITESTREAM_BUCKET:?LITESTREAM_BUCKET is not set (see fly/cloud/SETUP.md)}"
  : "${LITESTREAM_ENDPOINT:?LITESTREAM_ENDPOINT is not set, e.g. <account-id>.r2.cloudflarestorage.com (see fly/cloud/SETUP.md)}"
  LITESTREAM_REPLICA_URL="s3://${LITESTREAM_BUCKET}/${LITESTREAM_PATH:-lyftr}?endpoint=${LITESTREAM_ENDPOINT}&region=${LITESTREAM_REGION:-auto}"
fi
export LITESTREAM_REPLICA_URL
