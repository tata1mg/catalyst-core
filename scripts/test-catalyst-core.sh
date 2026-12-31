#!/bin/sh

set -e

ROOT_DIR=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
FIXTURE_DIR="$ROOT_DIR/examples/catalyst-core-test"
PACK_DIR=$(mktemp -d "${TMPDIR:-/tmp}/catalyst-core-test.XXXXXX")
PROBE_PID=

cleanup() {
    if [ -n "$PROBE_PID" ]; then
        kill "$PROBE_PID" 2>/dev/null || :
        wait "$PROBE_PID" 2>/dev/null || :
    fi
    rm -rf "$PACK_DIR"
}

trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

check_eval_probe() {
    serve_log="$PACK_DIR/serve-vite$VITE_MAJOR.log"
    # Node for HTTP and process-group cleanup, so this needs no curl.
    node --input-type=module - "$VITE_MAJOR" "$serve_log" <<'JS' &
import { spawn } from "node:child_process"
import { once } from "node:events"
import { closeSync, openSync, readFileSync, readdirSync } from "node:fs"
import { createConnection } from "node:net"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

const [, , major, logPath] = process.argv
const port = 3005
// Bind and fetch one explicit address. With "localhost" the server and fetch resolve the name
// separately; in the CI container the server logged Ready but no fetch reached it for 30 seconds.
const host = "127.0.0.1"
const url = `http://${host}:${port}/`
const interrupted = new AbortController()
for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"]) {
    process.once(signal, () => interrupted.abort(new Error(`Interrupted by ${signal}`)))
}

function isListening(host) {
    return new Promise((resolve, reject) => {
        const socket = createConnection({ port, host })
        socket.once("connect", () => {
            socket.destroy()
            resolve(true)
        })
        socket.once("error", (error) => {
            const noIpv6 = host === "::1" && ["EAFNOSUPPORT", "EADDRNOTAVAIL", "ENETUNREACH"].includes(error.code)
            if (error.code === "ECONNREFUSED" || noIpv6) resolve(false)
            else reject(error)
        })
        socket.setTimeout(1000, () => socket.destroy(new Error(`Timed out checking port ${port} on ${host}`)))
    })
}

async function portInUse() {
    // Probe both loopback addresses; a wildcard bind can miss an existing listener on macOS.
    return (await isListening("127.0.0.1")) || (await isListening("::1"))
}

try {
    const serverDir = "build/server"
    const keptProbe = readdirSync(serverDir, { recursive: true, withFileTypes: true }).some((entry) => {
        if (!entry.isFile() || !entry.name.endsWith(".js")) return false
        const source = readFileSync(join(entry.parentPath, entry.name), "utf8")
        return source.includes("EVAL_PROBE_RAN") && /=\s*eval\s*\(\s*(["'`])1 \+ 1\1\s*\)/.test(source)
    })
    if (!keptProbe) throw new Error(`No chunk in ${serverDir} kept both EVAL_PROBE_RAN and its direct eval call`)

    if (await portInUse()) throw new Error(`Port ${port} is already in use; stop the other server`)
    interrupted.signal.throwIfAborted()

    const log = openSync(logPath, "w")
    const server = spawn("./node_modules/.bin/catalyst", ["serve", `NODE_SERVER_HOSTNAME=${host}`], {
        detached: true,
        stdio: ["ignore", log, log],
    })
    closeSync(log)
    const stopped = new Promise((resolve) => server.once("close", resolve))
    let marker
    try {
        await once(server, "spawn")
        const signal = AbortSignal.any([interrupted.signal, AbortSignal.timeout(30_000)])
        let response
        let lastError
        while (!signal.aborted && server.exitCode === null && server.signalCode === null) {
            response = await fetch(url, { redirect: "manual", signal }).catch((error) => {
                lastError = error
                return null
            })
            if (response) break
            await sleep(250)
        }
        interrupted.signal.throwIfAborted()
        if (!response) {
            const reason = signal.aborted ? "did not answer within 30 seconds" : "stopped before answering"
            const last = lastError ? ` (last error: ${lastError.cause?.message ?? lastError.message})` : ""
            throw new Error(`catalyst serve ${reason}: GET ${url}${last}`)
        }
        await response.arrayBuffer()
        const result = `GET ${url} returned HTTP ${response.status}`
        if (response.status !== 200) throw new Error(`${result}; expected 200`)

        const output = readFileSync(logPath, "utf8")
        if (output.includes("has already been declared")) {
            throw new Error(`${result}, but the server logged a duplicate declaration`)
        }
        marker = output.match(/^EVAL_PROBE_RAN 2 0xy string$/m)?.[0]
        if (!marker) throw new Error(`${result} without EVAL_PROBE_RAN 2 0xy string in the server log`)
    } finally {
        // The CLI spawns more Node processes. Kill the isolated group, not just its leader.
        if (server.pid) {
            try {
                process.kill(-server.pid, "SIGKILL")
            } catch (error) {
                if (error.code !== "ESRCH") throw error
            }
        }
        await stopped
        for (let attempt = 0; await portInUse(); attempt++) {
            if (attempt === 19) throw new Error(`Port ${port} is not free after stopping catalyst serve`)
            await sleep(100)
        }
    }
    console.log(`Vite ${major} eval probe: GET ${url} returned HTTP 200; ${marker}`)
} catch (error) {
    console.error(`::error::Vite ${major} eval probe: ${error.message}`)
    process.exitCode = 1
}
JS
    PROBE_PID=$!
    probe_status=0
    wait "$PROBE_PID" || probe_status=$?
    PROBE_PID=
    if [ "$probe_status" -ne 0 ] && [ -f "$serve_log" ]; then
        cat "$serve_log" >&2
    fi
    return "$probe_status"
}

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

# One disposable copy of the fixture per supported pair, installed side by side.
INSTALL_PIDS=
for VITE_MAJOR in 6 8; do
    APP_DIR="$PACK_DIR/fixture-vite$VITE_MAJOR"
    mkdir "$APP_DIR"
    tar -C "$FIXTURE_DIR" --exclude=node_modules --exclude=build --exclude=playwright-report --exclude=test-results -cf - . | tar -xf - -C "$APP_DIR"
    cd "$APP_DIR"
    if [ "$VITE_MAJOR" = 8 ]; then
        npm pkg set devDependencies.vite="^8.4.2" devDependencies.@vitejs/plugin-react="^6.3.1"
    fi
    npm install --include=dev --no-save --package-lock=false "$CORE_TARBALL" &
    INSTALL_PIDS="$INSTALL_PIDS $!"
done
install_status=0
for INSTALL_PID in $INSTALL_PIDS; do
    wait "$INSTALL_PID" || install_status=$?
done
[ "$install_status" -eq 0 ] || exit "$install_status"

# Build each pair, then serve without the build tools.
for VITE_MAJOR in 6 8; do
    APP_DIR="$PACK_DIR/fixture-vite$VITE_MAJOR"
    cd "$APP_DIR"

    # CATALYST_RUNTIME=bun builds and serves the fixture on Bun instead of Node;
    # playwright.config.js reads it to pick the server. The checks below compare
    # the bundles and the Node server's memory, so they only run on Node.
    if [ "${CATALYST_RUNTIME:-node}" = "bun" ]; then
        printf '\nVite %s on Bun %s: build, serve and Playwright\n' "$VITE_MAJOR" "$(bun --version)"
        bun --bun run build
        npm run test
        continue
    fi

    # Home is a lazy server chunk: the log marker is reached when GET / renders it.
    cat >src/js/utils/evalProbe.js <<'JS'
const probeBase = String(Math.floor(Math.random() * 1)) + "x"
const probeParts = [probeBase, "y"]
const __dirname = (typeof import.meta !== "undefined" && import.meta.url ? String(import.meta.url) : "/").replace(/[^/]*$/, "")
const evalResult = eval("1 + 1")
console.log("EVAL_PROBE_RAN", evalResult, probeParts.join(""), typeof __dirname)
export const evalProbe = evalResult
JS
    {
        printf '%s\n' 'import "../../utils/evalProbe.js"'
        cat src/js/pages/Home/Home.js
    } >"$PACK_DIR/Home.js"
    mv "$PACK_DIR/Home.js" src/js/pages/Home/Home.js

    # Check external chunks without trying to run them in the browser.
    cp webpackConfig.js "$PACK_DIR/webpackConfig.js"
    cat >>webpackConfig.js <<'JS'

module.exports.clientPlugins.push({
    name: "app-external-react-router",
    apply: "build",
    config: () => ({ build: { rollupOptions: { external: ["react-router"] } } }),
})
JS
    printf '\nVite %s: build with external react-router\n' "$VITE_MAJOR"
    npm run build
    node --experimental-vm-modules "$ROOT_DIR/scripts/check-client-chunk-imports.mjs" build/client
    mv "$PACK_DIR/webpackConfig.js" webpackConfig.js

    printf '\nVite %s: normal build (serve and Playwright)\n' "$VITE_MAJOR"
    npm run build

    if [ "$VITE_MAJOR" = 8 ]; then
        node "$ROOT_DIR/scripts/measure-serve-memory.mjs" measure "$APP_DIR" vite8-installed "$PACK_DIR/vite8-installed.json"
        # Keep the whole first build, including .vite/asset-categories.json, for A/A.
        cp -R build "$PACK_DIR/vite8-first-build"
        npm run build
        node "$ROOT_DIR/scripts/check-vite8-parity.mjs" self "$PACK_DIR/vite8-first-build" build
    fi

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
    if [ "$VITE_MAJOR" = 8 ]; then
        node "$ROOT_DIR/scripts/measure-serve-memory.mjs" measure "$APP_DIR" vite8-absent "$PACK_DIR/vite8-absent.json"
    fi
    check_eval_probe
    npm run test
done

if [ "${CATALYST_RUNTIME:-node}" = "bun" ]; then
    exit 0
fi

# Vite 6 is a read-only reference. Gate only the Vite 8 build and serve results.
node "$ROOT_DIR/scripts/measure-serve-memory.mjs" measure "$PACK_DIR/fixture-vite6" vite6-absent "$PACK_DIR/vite6-absent.json"
node "$ROOT_DIR/scripts/check-vite8-parity.mjs" engines "$PACK_DIR/fixture-vite6/build" "$PACK_DIR/fixture-vite8/build"
node "$ROOT_DIR/scripts/check-vite8-parity.mjs" sizes "$PACK_DIR/fixture-vite8/build"
node "$ROOT_DIR/scripts/measure-serve-memory.mjs" compare \
    "$PACK_DIR/vite8-installed.json" "$PACK_DIR/vite8-absent.json" "$PACK_DIR/vite6-absent.json"
