#!/usr/bin/env bash
# bundle-check.sh: the web export and its size budget, as CI's "Web export" job checks them.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run export:web -w @lyftr/mobile
node apps/app/scripts/bundle-budget.mjs
