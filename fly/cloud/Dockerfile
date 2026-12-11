# Lyftr Cloud: the paid service's image. Single container, one Fly machine, one volume.
#
# Same two build stages as fly/Dockerfile (keep them in step), a different runtime:
# nginx serves the web export and proxies /api to the Go backend, and Litestream is the
# process supervisor (`litestream replicate -exec /app/lyftr-api`), streaming the SQLite
# database to an S3-compatible bucket. See fly/cloud/SETUP.md and fly/cloud/RUNBOOK.md.
#
# Deliberately absent: fly/reset.sh, fly/snapshot.sh, crond and any crontab. The demo
# image overwrites its live database every hour; nothing like that may exist here.
# fly/cloud/smoke.sh asserts it on the built image.

# ── Stage 1: Frontend ────────────────────────────────────────────────────────
FROM --platform=$BUILDPLATFORM node:22-alpine AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/app/package.json ./apps/app/
COPY packages/shared/package.json ./packages/shared/
COPY patches ./patches
RUN npm ci -w @lyftr/mobile --include-workspace-root
COPY packages/shared ./packages/shared
COPY apps/app/ ./apps/app/
RUN EXPO_NO_TELEMETRY=1 CI=1 npm run export:web -w @lyftr/mobile

# ── Stage 2: Backend ─────────────────────────────────────────────────────────
FROM --platform=$BUILDPLATFORM golang:1.26.11-alpine AS backend
ARG TARGETOS TARGETARCH
# Version baked into the binary; deploy-cloud passes the release tag.
ARG VERSION=dev
WORKDIR /build
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ .
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH VERSION=$VERSION sh build.sh

# ── Stage 3: Runtime ─────────────────────────────────────────────────────────
FROM nginx:alpine
# ca-certificates: TLS to the bucket and to the catalog host.
# sqlite: the sqlite3 CLI that /app/drill.sh uses for integrity_check.
RUN apk add --no-cache ca-certificates sqlite

# Pinned tag; Dependabot's docker ecosystem bumps it (.github/dependabot.yml).
# The default image is Debian-based and ships the binary at /usr/local/bin/litestream.
COPY --from=litestream/litestream:0.5.20 /usr/local/bin/litestream /usr/local/bin/litestream

COPY --from=backend /build/lyftr-api /app/lyftr-api
COPY --from=frontend /app/apps/app/dist /usr/share/nginx/html

# Same nginx config and snippets as the demo image (the Fly config proxies /api and /health
# to localhost:3000 and names no host, so it needs no change for this service).
COPY fly/nginx.fly.conf /etc/nginx/conf.d/default.conf
COPY apps/app/nginx.legacy-redirects.conf /etc/nginx/snippets/legacy-redirects.conf
COPY apps/app/nginx.security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY fly/nginx.hsts.conf /etc/nginx/snippets/hsts.conf

COPY fly/cloud/litestream.yml /etc/litestream.yml
COPY fly/cloud/entrypoint.sh  /app/entrypoint.sh
COPY fly/cloud/drill.sh       /app/drill.sh
COPY fly/cloud/replica-url.sh /app/replica-url.sh
# sed strips Windows \r\n so the #!/bin/sh shebang works on Linux
RUN sed -i 's/\r$//' /app/entrypoint.sh /app/drill.sh /app/replica-url.sh /etc/litestream.yml \
 && chmod +x /app/entrypoint.sh /app/drill.sh

# /app/data is the Fly volume; this mkdir is the fallback for local runs.
RUN mkdir -p /app/data

EXPOSE 80

ENTRYPOINT ["/app/entrypoint.sh"]
