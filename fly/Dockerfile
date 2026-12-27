# Lyftr demo — single-container build for Fly.io
#
# Architecture: nginx (port 80) serves the Expo app's web export and proxies /api/ to
# the Go backend running on localhost:3000 inside the same container.
# A persistent Fly volume at /app/data holds the SQLite DB across deploys.
#
# Demo reset: entrypoint.sh runs reset.sh at every start and every hour, which builds the sample
# data again from the code, dated to now.

# ── Stage 1: Frontend ────────────────────────────────────────────────────────
# apps/app (@lyftr/mobile) is an npm workspace member, so this installs from the root lockfile. `-w @lyftr/mobile`
# limits it to the app's slice. Mirrors apps/app/Dockerfile.web — keep them in step.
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
# Compressed once here instead of at every download; nginx sends the .gz (gzip_static). The fonts
# are only compressed this way: nginx has no type for .ttf, so gzip_types cannot name them.
RUN find apps/app/dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.ttf' \) -exec gzip -9 -k {} +

# ── Stage 2: Backend ─────────────────────────────────────────────────────────
# CGO_ENABLED=0 produces a fully static binary — no libc dependency in runtime.
FROM --platform=$BUILDPLATFORM golang:1.26.11-alpine AS backend
ARG TARGETOS TARGETARCH
# Version baked into the binary. The deploy workflow passes the git tag/describe.
ARG VERSION=dev
WORKDIR /build
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ .
# Build via backend/build.sh (copied above) — shared with backend/Dockerfile so the
# version ldflags live in one place and can't drift between the two images.
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH VERSION=$VERSION sh build.sh

# ── Stage 3: Runtime ─────────────────────────────────────────────────────────
FROM nginx:alpine-slim
# ca-certificates: needed for Go TLS (exercise seed fetch from GitHub)
# wget: used in health checks if needed
RUN apk add --no-cache ca-certificates wget

COPY --from=backend /build/lyftr-api /app/lyftr-api
COPY --from=frontend /app/apps/app/dist /usr/share/nginx/html

# Fly-specific nginx config: proxy_pass uses localhost:3000 (not :3000 service name)
COPY fly/nginx.fly.conf /etc/nginx/conf.d/default.conf
# The same 301 list apps/app/Dockerfile.web ships, at the path both configs include.
COPY apps/app/nginx.legacy-redirects.conf /etc/nginx/snippets/legacy-redirects.conf
COPY apps/app/nginx.security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY fly/nginx.hsts.conf /etc/nginx/snippets/hsts.conf

# sed strips Windows \r\n → \n so the #!/bin/sh shebang works on Linux
COPY fly/entrypoint.sh /app/entrypoint.sh
COPY fly/reset.sh      /app/reset.sh
RUN sed -i 's/\r$//' /app/entrypoint.sh /app/reset.sh && chmod +x /app/entrypoint.sh /app/reset.sh

# /app/data is a Fly volume mount — this mkdir is a fallback for local testing
RUN mkdir -p /app/data

EXPOSE 80

ENTRYPOINT ["/app/entrypoint.sh"]
