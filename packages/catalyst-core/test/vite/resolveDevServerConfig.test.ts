import { afterEach, beforeEach, expect, test, vi } from "vitest"

import {
    resolveDevBase,
    toMountPathPrefix,
    resolveDevFsAllow,
    buildDevServer as resolveServer,
    withExtraAllowedHosts,
} from "../../src/vite/resolveDevServerConfig.js"

// JS inference drops frameworkPaths from the options and passthrough keys from the result.
const buildDevServer = resolveServer as (
    devServer: Parameters<typeof resolveServer>[0],
    options: { frameworkPaths: string[]; isProduction?: boolean }
) => ReturnType<typeof resolveServer> & Record<string, unknown>

beforeEach(() => {
    vi.stubEnv("CATALYST_DEV_ALLOWED_HOSTS", undefined)
    vi.stubEnv("CATALYST_NO_HMR", undefined)
})

afterEach(() => {
    vi.unstubAllEnvs()
})

test("resolveDevBase: resolves from devServer.base", () => {
    expect(resolveDevBase({ base: "/o-mweb" })).toBe("/o-mweb")
})

test("resolveDevBase: defaults to '/' when base is unset", () => {
    expect(resolveDevBase({})).toBe("/")
    expect(resolveDevBase(undefined)).toBe("/")
    expect(resolveDevBase({ base: "/" })).toBe("/")
})

test("resolveDevBase: defaults to '/' when devServer is null", () => {
    expect(resolveDevBase(null)).toBe("/")
})

test("resolveDevBase: normalizes to a leading slash, no trailing slash", () => {
    expect(resolveDevBase({ base: "o-mweb" })).toBe("/o-mweb")
    expect(resolveDevBase({ base: "/o-mweb/" })).toBe("/o-mweb")
    expect(resolveDevBase({ base: "  /o-mweb//  " })).toBe("/o-mweb")
})

test("toMountPathPrefix: root maps to empty string for clean URL joins", () => {
    expect(toMountPathPrefix("/")).toBe("")
    expect(toMountPathPrefix("")).toBe("")
    expect(toMountPathPrefix(undefined)).toBe("")
})

test("toMountPathPrefix: trims Vite's trailing slash", () => {
    expect(toMountPathPrefix("/o-mweb/")).toBe("/o-mweb")
    expect(toMountPathPrefix("/o-mweb")).toBe("/o-mweb")
    // The joined result stays single-slashed.
    expect(`${toMountPathPrefix("/o-mweb/")}/client/index.js`).toBe("/o-mweb/client/index.js")
    expect(`${toMountPathPrefix("/")}/client/index.js`).toBe("/client/index.js")
})

const FRAMEWORK = ["/app/src", "/framework/dist/vite"]

test("resolveDevFsAllow: framework paths always present, none provided", () => {
    expect(resolveDevFsAllow(undefined, FRAMEWORK)).toStrictEqual(FRAMEWORK)
    expect(resolveDevFsAllow({}, FRAMEWORK)).toStrictEqual(FRAMEWORK)
})

test("resolveDevFsAllow: apps may EXTEND but never drop framework paths", () => {
    const result = resolveDevFsAllow({ allow: ["/extra/pkg"] }, FRAMEWORK)
    expect(result).toStrictEqual(["/app/src", "/framework/dist/vite", "/extra/pkg"])
})

test("resolveDevFsAllow: non-array allow is ignored (no widening via bad input)", () => {
    expect(resolveDevFsAllow({ allow: "/" }, FRAMEWORK)).toStrictEqual(FRAMEWORK)
    expect(resolveDevFsAllow({ allow: null }, FRAMEWORK)).toStrictEqual(FRAMEWORK)
})

test("buildDevServer: hmr defaults to true in dev", () => {
    const server = buildDevServer({}, { frameworkPaths: FRAMEWORK, isProduction: false })
    expect(server.hmr).toBe(true)
})

test("buildDevServer: uses dev defaults and only framework fs paths when app config is omitted", () => {
    expect(buildDevServer(undefined, { frameworkPaths: FRAMEWORK })).toStrictEqual({
        hmr: true,
        fs: { allow: FRAMEWORK },
    })
})

test("buildDevServer: hmr is false in production", () => {
    const server = buildDevServer(
        { hmr: { clientPort: 443 } },
        { frameworkPaths: FRAMEWORK, isProduction: true }
    )
    expect(server.hmr).toBe(false)
})

test("buildDevServer: app hmr overrides are honored in dev", () => {
    const hmr = { clientPort: 443, path: "__vite_hmr" }
    const server = buildDevServer({ hmr }, { frameworkPaths: FRAMEWORK, isProduction: false })
    expect(server.hmr).toStrictEqual(hmr)
})

test("buildDevServer: preserves explicit hmr: false in dev", () => {
    expect(buildDevServer({ hmr: false }, { frameworkPaths: FRAMEWORK }).hmr).toBe(false)
})

test("buildDevServer: CATALYST_NO_HMR=true overrides app HMR in dev, but 'false' does not", () => {
    const hmr = { clientPort: 443 }
    vi.stubEnv("CATALYST_NO_HMR", "true")
    expect(buildDevServer({ hmr }, { frameworkPaths: FRAMEWORK }).hmr).toBe(false)

    vi.stubEnv("CATALYST_NO_HMR", "false")
    expect(buildDevServer({ hmr }, { frameworkPaths: FRAMEWORK }).hmr).toStrictEqual(hmr)
})

test("buildDevServer: passthrough keys (proxy/allowedHosts) are forwarded", () => {
    const server = buildDevServer(
        { allowedHosts: ["local.example.com"], proxy: { "/api": "http://localhost:9000" } },
        { frameworkPaths: FRAMEWORK, isProduction: false }
    )
    expect(server.allowedHosts).toStrictEqual(["local.example.com"])
    expect(server.proxy).toStrictEqual({ "/api": "http://localhost:9000" })
})

test("buildDevServer: app fs cannot replace the allowlist, only extend it", () => {
    const server = buildDevServer(
        { fs: { allow: ["/extra"] } },
        { frameworkPaths: FRAMEWORK, isProduction: false }
    )
    expect(server.fs.allow).toStrictEqual(["/app/src", "/framework/dist/vite", "/extra"])
})

test("buildDevServer: app cannot relax fs.strict or clobber fs via overrides", () => {
    const server = buildDevServer(
        { fs: { allow: ["/"], strict: false } },
        { frameworkPaths: FRAMEWORK, isProduction: false }
    )
    // strict is dropped entirely (framework keeps Vite's secure default), and
    // the framework paths remain — "/" is merely appended, not a replacement.
    expect(server.fs.strict).toBe(undefined)
    expect(server.fs.allow.includes("/app/src")).toBe(true)
})

test("buildDevServer: 'base' is not leaked into the server block", () => {
    const server = buildDevServer({ base: "/o-mweb" }, { frameworkPaths: FRAMEWORK, isProduction: false })
    expect(server.base).toBe(undefined)
})

test("withExtraAllowedHosts: adds the env hosts to the app's list", () => {
    expect(withExtraAllowedHosts(undefined, "my-mac.local")).toStrictEqual(["my-mac.local"])
    expect(withExtraAllowedHosts(["a.test"], "my-mac.local, a.test")).toStrictEqual([
        "a.test",
        "my-mac.local",
    ])
    expect(withExtraAllowedHosts(true, "my-mac.local")).toBe(true)
    expect(withExtraAllowedHosts(undefined, "")).toBe(undefined)
})

test("withExtraAllowedHosts: lowercases the env hosts and compares them exactly, as Vite does", () => {
    expect(withExtraAllowedHosts(undefined, "G206F1WHVF.local")).toStrictEqual(["g206f1whvf.local"])
    expect(withExtraAllowedHosts(["My-Mac.local"], "my-mac.local")).toStrictEqual([
        "My-Mac.local",
        "my-mac.local",
    ])
})

test("withExtraAllowedHosts: ignores empty and whitespace-only env entries", () => {
    expect(withExtraAllowedHosts(["app.test"], ", , dev.test,  ,")).toStrictEqual(["app.test", "dev.test"])
})

test("buildDevServer: CATALYST_DEV_ALLOWED_HOSTS reaches server.allowedHosts", () => {
    vi.stubEnv("CATALYST_DEV_ALLOWED_HOSTS", "my-mac.local")
    const server = buildDevServer(
        { allowedHosts: ["local.example.com"] },
        { frameworkPaths: FRAMEWORK, isProduction: false }
    )
    expect(server.allowedHosts).toStrictEqual(["local.example.com", "my-mac.local"])
})
