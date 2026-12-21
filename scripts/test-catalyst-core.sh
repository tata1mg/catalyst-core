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

cd "$FIXTURE_DIR"
npm install --no-save --package-lock=false "$CORE_TARBALL"

# Run fixture app checks. CATALYST_RUNTIME=bun builds and serves the fixture
# on Bun instead of Node; playwright.config.js reads it to pick the server.
if [ "${CATALYST_RUNTIME:-node}" = "bun" ]; then
    bun --version
    bun --bun run build
else
    npm run build
fi
npm run test
