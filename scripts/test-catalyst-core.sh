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

# Opt-in Vite 8: the same fixture built with --vite8 and served without the
# flag, the way an app rolls out. Both tarballs go in one install so the first
# stays in the tree.
cd "$ROOT_DIR"
npm pack --workspace packages/catalyst-core-vite8 --pack-destination "$PACK_DIR" --ignore-scripts --silent >/dev/null
VITE8_TARBALL=$(find "$PACK_DIR" -name "catalyst-core-vite8-*.tgz" -print -quit)

if [ -z "$VITE8_TARBALL" ] || [ ! -f "$VITE8_TARBALL" ]; then
    echo "::error::npm pack did not produce a catalyst-core-vite8 tarball in $PACK_DIR" >&2
    exit 1
fi

cd "$FIXTURE_DIR"
npm install --no-save --package-lock=false "$CORE_TARBALL" "$VITE8_TARBALL"
npm run build -- --vite8
npm run test
