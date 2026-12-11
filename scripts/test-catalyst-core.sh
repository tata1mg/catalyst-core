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

# Run fixture app checks (default Vite 6 toolchain)
npm run build
npm run test

# Opt-in Vite 8: the same install, built with --vite8 and served without the
# flag, the way an app rolls out. catalyst-core installs the Vite 8 toolchain
# itself, as optional dependencies.
npm run build -- --vite8
npm run test
