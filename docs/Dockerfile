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
RUN apk upgrade --no-cache libcrypto3 libssl3 zlib busybox busybox-binsh ssl_client

RUN apk add --no-cache \
    make \
    g++ \
    git \
    gcc \
    shared-mime-info \
    bash

# The npm CLI vendors its own dependency tree, so scanners attribute that
# tree's CVEs to this image even though none of it appears in
# package-lock.json and none of it is reachable from `npm run serve`.
# node:22-alpine ships npm 10.x; 12.x carries patched tar, pacote, sigstore,
# picomatch, postcss-selector-parser and brace-expansion.
RUN npm install -g npm@12.0.2

# npm 12.0.2 still lags its own dependencies on several advisories, and because
# these are bundleDependencies -- shipped as files inside the npm tarball, with
# no "resolved" URL -- package.json overrides cannot reach them. Replacing the
# directories outright is the only lever left while npm stays in the image.
# Re-check these pins whenever the npm version above moves, and whenever the
# image scan (CI "Scan the docs image" step / Devtron gating) reports a node-pkg
# CVE that is not in docs/package-lock.json. http-cache-semantics 4.3.0 fixes
# CVE-2026-93750 (npm 12.0.2 bundles 4.2.0).
# glob and minimatch cross a major here (npm 12.x pins ^13 / ^10; the fixes for
# CVE-2026-118773 and CVE-2026-118764 are only in 14.0.2 / 11.0.1, and
# CVE-2026-140008 needs minimatch 11.0.7). The December 2026 advisories moved
# the floor again: glob 14.0.6 (CVE-2026-137196, CVE-2026-144291) and minimatch
# 11.0.10 (CVE-2026-140006, CVE-2026-140007, CVE-2026-141514). npm ci,
# help-search and the docs build were checked against the swapped tree.
# semver 7.8.6 fixes CVE-2026-137201 and postcss-selector-parser 7.1.8 fixes
# CVE-2026-144684. Spectator's deploy gate also blocks on fixable Mediums.
RUN npm install -g --prefix /tmp/npmpatch \
        undici@6.29.1 \
        ip-address@10.7.4 \
        brace-expansion@5.0.12 \
        postcss-selector-parser@7.1.8 \
        semver@7.8.6 \
        glob@14.0.6 \
        minimatch@11.0.10 \
        http-cache-semantics@4.3.0 && \
    for pkg in undici ip-address brace-expansion postcss-selector-parser semver glob minimatch http-cache-semantics; do \
        rm -rf "/usr/local/lib/node_modules/npm/node_modules/$pkg" && \
        cp -R "/tmp/npmpatch/lib/node_modules/$pkg" \
              "/usr/local/lib/node_modules/npm/node_modules/$pkg"; \
    done && \
    rm -rf /tmp/npmpatch && \
    npm --version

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
COPY errors ./errors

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

# Build is done: swap npm's bundled (vulnerable) tar 7 for tar 8.1.12. npm only
# needs `require("tar")` to load for `npm run` / `npm exec`; unpacking packages
# (npm install / ci / pack) would break, and nothing does that at runtime.
RUN npm install -g --prefix /tmp/tar8 tar@8.1.12 && \
    rm -rf /usr/local/lib/node_modules/npm/node_modules/tar && \
    cp -R /tmp/tar8/lib/node_modules/tar /usr/local/lib/node_modules/npm/node_modules/tar && \
    rm -rf /tmp/tar8 /root/.npm

RUN chown -R ${APP_USER}:${APP_GROUP} /opt/1mg/web
USER ${APP_USER}:${APP_GROUP}

# Catalyst's own server — it serves the SSR routes plus sitemap.xml,
# robots.txt and the static assets. The Docusaurus build this replaced
# needed a separate Express app in front of it.
CMD ["npm", "run", "serve"]
