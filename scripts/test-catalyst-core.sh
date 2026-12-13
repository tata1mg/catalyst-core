#!/bin/sh

set -e

ROOT_DIR=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
FIXTURE_DIR="$ROOT_DIR/examples/catalyst-core-test"
PACK_DIR=$(mktemp -d "${TMPDIR:-/tmp}/catalyst-core-test.XXXXXX")

cleanup() {
    rm -rf "$PACK_DIR"
}

trap cleanup EXIT

# Install workspace dependencies
cd "$ROOT_DIR"
npm ci

# Build catalyst-core
npm run prepare --workspace packages/catalyst-core

# Install template dependencies with current-branch catalyst-core
npm pack --workspace packages/catalyst-core --pack-destination "$PACK_DIR" --ignore-scripts --silent >/dev/null
CORE_TARBALL=$(find "$PACK_DIR" -name "catalyst-core-*.tgz" -print -quit)

if [ -z "$CORE_TARBALL" ] || [ ! -f "$CORE_TARBALL" ]; then
    echo "::error::npm pack did not produce a catalyst-core tarball in $PACK_DIR" >&2
    exit 1
fi

# Build both pairs in disposable copies of the fixture, then serve without the build tools.
for VITE_MAJOR in 6 8; do
    APP_DIR="$PACK_DIR/fixture-vite$VITE_MAJOR"
    mkdir "$APP_DIR"
    tar -C "$FIXTURE_DIR" --exclude=node_modules --exclude=build --exclude=playwright-report --exclude=test-results -cf - . | tar -xf - -C "$APP_DIR"
    cd "$APP_DIR"
    if [ "$VITE_MAJOR" = 8 ]; then
        npm pkg set devDependencies.vite="^8.4.2" devDependencies.@vitejs/plugin-react="^6.3.1"
    fi
    npm install --include=dev --no-save --package-lock=false "$CORE_TARBALL"
    npm run build

    # npm can keep required peers with --omit=dev. Explicitly remove them from this copy.
    rm -rf node_modules/vite node_modules/@vitejs/plugin-react
    node --input-type=module -e '
        import assert from "node:assert/strict"
        import { createRequire } from "node:module"
        const fromCore = createRequire(import.meta.resolve("catalyst-core/package.json"))
        for (const name of ["vite", "@vitejs/plugin-react"]) {
            assert.throws(() => fromCore.resolve(name), { code: "MODULE_NOT_FOUND" }, name)
        }
    '
    npm run test
done
