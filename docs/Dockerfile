ARG BUILDPLATFORM=linux/amd64
# Pinned to the patch release, not the floating 22-alpine tag: the October 2026
# Node.js security release (22.23.4) fixed four High CVEs (TLS hostname checks,
# dns.resolve, Brotli decoder), and a cached 22-alpine layer silently kept
# serving 22.22.x. Bump this on every Node security release.
FROM --platform=$BUILDPLATFORM node:22.23.4-alpine AS build

# node:22.23.4-alpine is on alpine 3.24, which already carries the patched
# libcrypto3/libssl3 (3.5.8-r0). This upgrade is here so a cached base layer
# cannot pin us to the vulnerable 3.5.7-r0 — build with --pull as well. zlib
# is upgraded for the same reason (a Medium fixed in the current alpine repo).
# busybox/busybox-binsh/ssl_client: CVE-2026-140044 (High), fixed in 1.37.0-r32.
RUN apk upgrade --no-cache libcrypto3 libssl3 zlib busybox busybox-binsh ssl_client

RUN apk add --no-cache \
    make \
    g++ \
    git \
    gcc \
    shared-mime-info \
    bash

# npm is only needed to build the docs (npm ci / npm run build). It is removed
# from the final image below, so the node-tar and other CVEs in npm's vendored
# dependency tree never ship. Do NOT overwrite npm's bundled tar with a newer
# major: tar 8 breaks npm's pacote (npm pack/ci fail: "source.once is not a
# function"), and npm 12.x still depends on tar 7.
RUN npm install -g npm@12.0.2

WORKDIR /opt/1mg/web

ARG APP_UID=1001
ARG APP_GID=1001
ARG APP_USER=app-user
ARG APP_GROUP=app-group
RUN addgroup -g ${APP_GID} ${APP_GROUP} && \
    adduser -D -u ${APP_UID} -G ${APP_GROUP} ${APP_USER}

COPY docs/package.json docs/package-lock.json ./docs/
RUN npm --prefix docs ci

COPY docs ./docs
COPY packages/catalyst-core/changelog.md ./packages/catalyst-core/changelog.md

WORKDIR /opt/1mg/web/docs

# config.json is gitignored but baked in at build time: Devtron's pre-build
# script generates it from Vault into docs/config/ before docker build. Fall
# back to the committed template only when it's absent (local builds) — the
# template binds the server to localhost, which is unreachable behind the
# k8s ingress.
RUN [ -f config/config.json ] || cp config/config_template.json config/config.json

# Compiles content/ into routes, then builds the client and SSR bundles.
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3005

# Build is done: drop npm/npx. `catalyst serve` only spawns `node`, so the
# runtime does not need them, and this removes npm's vendored tar/glob/undici
# etc. from the image scan (they are not in docs/package-lock.json).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /root/.npm

RUN chown -R ${APP_USER}:${APP_GROUP} /opt/1mg/web
USER ${APP_USER}:${APP_GROUP}

# Catalyst's own server — it serves the SSR routes plus sitemap.xml,
# robots.txt and the static assets. The Docusaurus build this replaced
# needed a separate Express app in front of it.
# Run the app binary directly (npm is not in the image).
CMD ["./node_modules/.bin/catalyst", "serve"]
