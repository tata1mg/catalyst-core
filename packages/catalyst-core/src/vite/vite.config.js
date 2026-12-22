import * as vite from "vite"
import react from "@vitejs/plugin-react"
import svgr from "vite-plugin-svgr"
import { builtinModules, createRequire } from "node:module"
import { routeFetcherHmrPlugin } from "./routeFetcherHmrPlugin.js"
import { loadCustomViteConfig } from "./loadCustomViteConfig.js"
import { resolveDevBase, buildDevServer } from "./resolveDevServerConfig.js"
import { getModuleAliases } from "./moduleAliases.js"
import { publicRouting } from "./publicRouting.js"
import { resolveWorkerOptions } from "./workerFormat.js"
import { filteredHook, isVite8, requireFromVite } from "./toolchain.js"

const { defineConfig, defaultServerConditions } = vite

/**
 * Treat all .scss imports as CSS modules (webpack compat).
 * Webpack's css-loader with modules:true scopes every .scss file.
 * Vite only does this for files named .module.scss.
 * This plugin renames the resolved ID so Vite's CSS pipeline treats them as modules.
 */
function scssModulesPlugin() {
    return {
        name: "vite-plugin-scss-as-modules",
        enforce: "pre",
        // On Vite 8 hook filters let Rolldown skip the call for every other
        // module; the checks inside each handler stay as the fallback.
        resolveId: filteredHook({
            filter: { id: /\.scss$/ },
            async handler(source, importer, options) {
                if (!importer) return null

                if (!source.endsWith(".scss") || source.includes(".module.")) return null

                const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
                if (
                    !resolved ||
                    resolved.id.includes("node_modules") ||
                    resolved.id.includes("src/static/css")
                )
                    return null

                return resolved.id.replace(/\.scss$/, ".module.scss")
            },
        }),
        load: filteredHook({
            filter: { id: /\.module\.scss(\?|$)/ },
            handler(id) {
                const cleanId = id.split("?")[0]
                if (cleanId.endsWith(".module.scss") && !fs.existsSync(cleanId)) {
                    const originalPath = cleanId.replace(/\.module\.scss$/, ".scss")
                    if (fs.existsSync(originalPath)) {
                        this.addWatchFile(originalPath)
                        return fs.readFileSync(originalPath, "utf-8")
                    }
                }
                return null
            },
        }),
        handleHotUpdate({ file, server }) {
            if (file.endsWith(".scss") && !file.endsWith(".module.scss")) {
                const virtualId = file.replace(/\.scss$/, ".module.scss")
                const virtualMod = server.moduleGraph.getModuleById(virtualId)
                if (virtualMod) {
                    server.moduleGraph.invalidateModule(virtualMod)
                    return [virtualMod]
                }
            }
        },
    }
}

// Automatic runtime so the output imports react/jsx-(dev-)runtime: plugin-react
// only adds Fast Refresh to .js files that import it. Classic createElement
// output leaves the module without an HMR boundary, forcing full page reloads.
function jsxInJsPlugin() {
    let isProduction = process.env.NODE_ENV === "production"

    return {
        name: "vite-plugin-jsx-in-js",
        enforce: "pre",
        configResolved(config) {
            isProduction = config.isProduction
        },
        // Vite 8's `oxc` option cannot replace this plugin: it picks the parser
        // from the file extension (OxcOptions omits `lang`), so JSX in .js fails.
        transform: filteredHook({
            filter: { id: { include: /\.js$/, exclude: /node_modules/ }, code: "<" },
            async handler(code, id) {
                if (!id.endsWith(".js")) return null
                if (id.includes("node_modules")) return null
                if (!/</.test(code)) return null
                // Vite 8 ships Oxc in place of esbuild.
                if (isVite8()) {
                    return vite.transformWithOxc(code, id, {
                        lang: "jsx",
                        jsx: { runtime: "automatic", development: !isProduction },
                    })
                }
                return vite.transformWithEsbuild(code, id, {
                    loader: "jsx",
                    jsx: "automatic",
                    jsxDev: !isProduction,
                })
            },
        }),
    }
}

const emptyStoreModuleId = "\0catalyst-empty-store"
const templateStoreImport = "@catalyst/template/src/js/store/index.js"

function optionalTemplateStorePlugin() {
    return {
        name: "vite-plugin-optional-template-store",
        enforce: "pre",
        resolveId: filteredHook({
            filter: { id: /store[\\/]index\.js$/ },
            handler(source) {
                const storePath = path.join(process.env.src_path, "src/js/store/index.js")
                const isTemplateStoreImport =
                    source === templateStoreImport || path.resolve(source) === storePath
                if (!isTemplateStoreImport) return null
                if (fs.existsSync(storePath)) return null

                return emptyStoreModuleId
            },
        }),
        load: filteredHook({
            filter: { id: /^\0catalyst-empty-store$/ },
            handler(id) {
                if (id !== emptyStoreModuleId) return null

                return `
                export default function configureStore(initialState = {}) {
                    return {
                        getState: () => initialState,
                        dispatch: (action) => action,
                        subscribe: () => () => {},
                        replaceReducer: () => {},
                    }
                }
            `
            },
        }),
    }
}

import { fileURLToPath } from "url"
import { dirname } from "path"
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

import path from "path"
import fs from "fs"

const allAliases = getModuleAliases(process.env.src_path)

import { imageUrl, fontUrl } from "./scssParams.js"

// Tailwind v4's zero-config scanner (`@tailwindcss/postcss`) walks up from
// `dirname(from)` — the directory of the file PostCSS is currently compiling —
// unless given an explicit `base`. Vite passes each CSS file's own resolved
// path as `from`, so for catalyst-core's conventional layout (global
// stylesheet under `src/static/css`, components under `src/js`, no shared
// parent short of the app root) the scanner never reaches component files and
// silently drops every class actually used in JSX. Webpack's postcss-loader
// doesn't populate `from` the same way, which is why this only regresses
// under Vite. We resolve the app's own postcss.config.js ourselves and patch
// in `base: process.env.src_path` so the scan root covers the whole app.
// Only the `{ pluginName: options }` shorthand can be patched this way —
// array-form configs (`[require(...)()]`) have already closed over their
// options — so anything else is left alone and Vite falls back to its normal
// auto-loaded postcss.config.js resolution.
const resolvePostcssPlugins = () => {
    // .cjs first: an app with "type": "module" (the scaffold default) must
    // name a CommonJS config .cjs, and a .js one is ESM there.
    const configPath = ["postcss.config.cjs", "postcss.config.js"]
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - process.env.src_path is the app root set by the framework's own build tooling, not request/user input.
        .map((name) => path.join(process.env.src_path, name))
        .find((candidate) => fs.existsSync(candidate))
    if (!configPath) return null

    const appRequire = createRequire(configPath)

    try {
        const loaded = appRequire(configPath)
        // require() of an ESM config returns its namespace.
        const userConfig = loaded?.__esModule || loaded?.default ? loaded.default : loaded
        const pluginsConfig = userConfig?.plugins

        if (!pluginsConfig || Array.isArray(pluginsConfig) || typeof pluginsConfig !== "object") {
            return null
        }

        return Object.entries(pluginsConfig).map(([name, options]) => {
            const plugin = appRequire(name)
            const finalOptions =
                name === "@tailwindcss/postcss" && (!options || options.base === undefined)
                    ? { ...options, base: process.env.src_path }
                    : options
            return plugin(finalOptions)
        })
    } catch (error) {
        // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring - configPath is a build-time-resolved local path, not attacker-controlled; console.warn here does no printf-style substitution.
        console.warn(`Failed to patch postcss config at ${configPath}:`, error.message)
        return null
    }
}

const postcssPlugins = resolvePostcssPlugins()

const alias = () => {
    if (!allAliases || typeof allAliases !== "object") {
        return {}
    }

    return Object.keys(allAliases).reduce((moduleEnvMap, alias) => {
        if (allAliases[alias] && typeof allAliases[alias] === "string") {
            try {
                // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - process.env.src_path is the app root and allAliases comes from the developer's own package.json _moduleAliases config, not request/user input.
                const aliasPath = path.join(process.env.src_path, ...allAliases[alias].split("/"))
                moduleEnvMap[alias] = aliasPath
            } catch (error) {
                // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring - alias is a key from the developer's own package.json _moduleAliases config, not attacker-controlled; console.warn here does no printf-style substitution.
                console.warn(`Failed to configure alias ${alias}:`, error.message)
            }
        }
        return moduleEnvMap
    }, {})
}

/**
 * Route offline snapshots (catalyst-sw.js + offline manifest) are on unless
 * config.json sets OFFLINE_SNAPSHOTS_ENABLE to false, e.g. for apps that ship
 * their own service worker at the same scope.
 */
export const isOfflineSnapshotsEnabled = (value) => value !== false && value !== "false"

export const getClientEnvVariables = () => {
    const clientEnvVars = process.env.CLIENT_ENV_VARIABLES
    // Always defined so the service worker registration can read it in the browser.
    const offlineSnapshotsDefinition = {
        "process.env.OFFLINE_SNAPSHOTS_ENABLE": JSON.stringify(
            isOfflineSnapshotsEnabled(process.env.OFFLINE_SNAPSHOTS_ENABLE)
        ),
    }

    if (!clientEnvVars) {
        return offlineSnapshotsDefinition
    }

    // Parse CLIENT_ENV_VARIABLES if it's a JSON string
    const allowedVars = typeof clientEnvVars === "string" ? JSON.parse(clientEnvVars) : clientEnvVars

    // Create define object with only allowed environment variables
    const envVarDefinitions = { ...offlineSnapshotsDefinition }

    allowedVars.forEach((varName) => {
        // Reserved: defined above as a real boolean. The raw value can be the
        // string "false", which the service worker registration would not match.
        if (varName === "OFFLINE_SNAPSHOTS_ENABLE") return
        if (process.env[varName] !== undefined) {
            // Define as process.env.VARIABLE_NAME for client-side usage
            envVarDefinitions[`process.env.${varName}`] = JSON.stringify(process.env[varName])
        }
    })
    envVarDefinitions[`process.env.src_path`] = JSON.stringify(process.env["src_path"])
    envVarDefinitions[`process.env.BUILD_OUTPUT_PATH`] = JSON.stringify(process.env["BUILD_OUTPUT_PATH"])
    envVarDefinitions[`process.env.PUBLIC_STATIC_ASSET_PATH`] = JSON.stringify(
        process.env["PUBLIC_STATIC_ASSET_PATH"]
    )
    envVarDefinitions[`process.env.PUBLIC_STATIC_ASSET_URL`] = JSON.stringify(
        process.env["PUBLIC_STATIC_ASSET_URL"]
    )

    // Derive AI_PUBLIC_CONFIG: only the browser, routing and pricing blocks from AI_CONFIG, no API keys
    let aiConfig = {}
    try {
        const parsedConfig = JSON.parse(process.env.AI_CONFIG || "{}")
        if (parsedConfig && typeof parsedConfig === "object" && !Array.isArray(parsedConfig)) {
            aiConfig = parsedConfig
        } else {
            console.warn("[catalyst-core] AI_CONFIG must be a JSON object, ignoring it")
        }
    } catch (e) {
        console.warn(`[catalyst-core] Invalid AI_CONFIG JSON, ignoring: ${e.message}`)
    }
    const aiPublicConfig = {}
    if (aiConfig.browser) aiPublicConfig.browser = aiConfig.browser
    // Known routing fields only: the whole object would also ship anything else someone put in it (a header, an endpoint, a token).
    if (aiConfig.routing && typeof aiConfig.routing === "object") aiPublicConfig.routing = publicRouting(aiConfig.routing)
    // Per-model prices set by the developer (catalyst-ai pricing). Not secret; the browser needs them for cost metrics and routing.
    if (aiConfig.pricing && typeof aiConfig.pricing === "object" && !Array.isArray(aiConfig.pricing)) aiPublicConfig.pricing = aiConfig.pricing
    envVarDefinitions[`process.env.AI_PUBLIC_CONFIG`] = JSON.stringify(JSON.stringify(aiPublicConfig))

    // Detect which catalyst-* AI packages are installed for the app, including
    // hoisted/workspace installs — not just a direct app-local node_modules copy.
    // Results are injected as __CATALYST_PACKAGES__.* literals so dead code
    // referencing missing packages can be branched around at runtime.
    const appRequire = createRequire(path.join(process.env.src_path || process.cwd(), "package.json"))
    let aiPackageInstalled = false
    try {
        appRequire.resolve("catalyst-ai")
        aiPackageInstalled = true
    } catch {
        aiPackageInstalled = false
    }
    envVarDefinitions["__CATALYST_PACKAGES__"] = JSON.stringify({
        ai: aiPackageInstalled,
    })

    return envVarDefinitions
}

const isProduction = process.env.NODE_ENV === "production"

const getScssResourcesImport = () => {
    const resourcesDir = path.join(process.env.src_path, "src/static/css/resources")
    const indexPath = path.join(resourcesDir, "index.scss")
    const variablesPath = path.join(resourcesDir, "_variables.scss")

    if (fs.existsSync(indexPath)) {
        return '@import "@css/resources/index.scss"; '
    }

    if (fs.existsSync(variablesPath)) {
        return '@import "@css/resources/_variables.scss"; '
    }

    return ""
}

// Pre-bundling upfront avoids Vite discovering deps at runtime which causes
// cascading full-page reloads and "stuck in loading" on dev server.
/**
 * Keep only the packages this app can actually resolve.
 *
 * The list below is a superset covering every dependency a Catalyst app might
 * use. Vite logs "Failed to resolve dependency: X, present in
 * 'optimizeDeps.include'" for each entry it cannot find, so an app that uses
 * half of them opened with 23 warning lines it could do nothing about.
 */
function resolvableFrom(candidates, appRoot) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the local project root resolved by the CLI.
    const resolver = createRequire(path.join(appRoot, "package.json"))
    return candidates.filter((name) => {
        try {
            resolver.resolve(name)
            return true
        } catch (error) {
            return false
        }
    })
}

const candidateBrowserDeps = [
    "react",
    "react-dom",
    "react-dom/client",
    "react-redux",
    "react-router",
    "react-router-dom",
    "redux",
    "redux-thunk",
    "axios",
    "react-google-recaptcha",
    "history",
    "lottie-web",
    // Pre-bundle alongside React so the dep optimizer marks react/react-router as external
    // and avoids a duplicate React instance (which causes useContext null errors)
    "@tata1mg/slowboi-react",
    "invariant",
    "shallowequal",
    "prop-types",
    "redux-logger",
    "framer-motion",
    "recharts",
    "react-modal",
    "react-datepicker",
    "react-intersection-observer",
    "react-markdown",
    "react-lottie",
    "isomorphic-dompurify",
    "ua-parser-js",
    "qrcode.react",
    "fast-average-color",
    "react-dfp",
    "web-vitals",
    // Referenced by the chunk groups in vite.config.client.js — pre-bundle so the
    // first navigation that pulls them in doesn't trigger a full-page reload.
    "react-loadable-visibility",
    "react-detect-offline",
    "react-async-script",
    "normalize.css",
    "sanitize-html",
]

// Node-only / instrumentation dependencies that must never be bundled into the
// SSR output. OpenTelemetry is opt-in (enabled at runtime via OTEL_ENABLE), so
// these packages may not be installed in the consuming app. They are imported
// only by dist/otel.js, which is itself dynamically imported at runtime and only
// when OTEL_ENABLE=true (see server/renderer/handler.jsx). Marking them external
// lets the bundler skip resolving them; Node resolves them at runtime, but only
// if/when the otel chunk is actually loaded.
export const nodeOnlyExternalDeps = [
    "elastic-apm-node",
    "@grpc/grpc-js",
    "@opentelemetry/api",
    "@opentelemetry/core",
    "@opentelemetry/resources",
    "@opentelemetry/semantic-conventions",
    "@opentelemetry/sdk-node",
    "@opentelemetry/sdk-metrics",
    "@opentelemetry/sdk-trace-base",
    "@opentelemetry/sdk-trace-node",
    "@opentelemetry/exporter-trace-otlp-grpc",
    "@opentelemetry/exporter-trace-otlp-http",
    "@opentelemetry/exporter-metrics-otlp-grpc",
    "@opentelemetry/exporter-metrics-otlp-http",
    "@opentelemetry/auto-instrumentations-node",
    "@opentelemetry/instrumentation-http",
    "@opentelemetry/instrumentation-express",
]

// Predicate form for Rollup's `external`. Also matches the many transitive
// @opentelemetry/instrumentation-* packages that auto-instrumentations-node pulls
// in, without having to enumerate each one.
const nodeBuiltins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)])

export const isNodeOnlyExternal = (id) =>
    nodeBuiltins.has(id) ||
    id === "elastic-apm-node" ||
    id === "@grpc/grpc-js" ||
    id.startsWith("@opentelemetry/")

// ─── Shared config ────────────────────────────────────────────────────────────
// The dependency optimizer reads JSX in .js files: through esbuild on Vite 6,
// through Rolldown on Vite 8.
function depsOptimizerJsxOptions() {
    if (isVite8()) {
        return { rolldownOptions: { moduleTypes: { ".js": "jsx" } } }
    }
    return {
        esbuildOptions: {
            format: "esm",
            target: "node2022",
            loader: {
                ".js": "jsx",
            },
        },
    }
}

// Vite 8 keeps its own cache, so switching an app between the two majors
// never reuses the other's pre-bundled deps.
const cacheDirName = isVite8() ? ".vite8" : ".vite"

// Exported for the production build (vite.config.client.js spreads this in).
// Does NOT include `base` or `server` — those differ between dev and prod.
export const sharedViteConfig = {
    ...resolveWorkerOptions(process.env.src_path || process.cwd()),
    // Parallel `vite build` (SSR + client) must use separate dirs or Vite will block on shared `node_modules/.vite`.
    cacheDir: path.join(
        process.env.src_path,
        "node_modules",
        process.env.CATALYST_VITE_CACHE_ID
            ? `${cacheDirName}-${process.env.CATALYST_VITE_CACHE_ID}`
            : cacheDirName
    ),
    ssr: {
        // Keep selected React-side packages bundled for SSR (transformed by Vite, NOT pre-bundled)
        // noExternal: ["@tata1mg/slowboi-react"],
        resolve: {
            // react-router/react-router-dom v7 ship dual CJS/ESM builds selected via the
            // "module-sync" exports condition. Node 20.19+/22 understands this condition
            // and resolves to the real ESM build even via require() — but Vite's SSR
            // resolver does not know "module-sync" and falls back to the CJS build,
            // including for packages Vite treats as external and hands off to Node's own
            // loader (e.g. a consumer dependency that itself imports react-router-dom).
            // When Vite and Node disagree on which build to load, the app ends up with
            // two separate react-router module instances — each with its own React
            // Context — so hooks like useLocation() throw "may be used only in the
            // context of a <Router>" even though a Router is mounted, because the
            // Provider populated one Context instance and the consumer read the other.
            // Adding "module-sync" here makes Vite's resolution agree with Node's.
            conditions: ["module-sync", ...defaultServerConditions],
            externalConditions: ["module-sync", ...defaultServerConditions],
        },
        // Ensure Node-only instrumentation and low-level Node deps stay external so
        // the bundler never tries to resolve the optional (opt-in) OTEL packages.
        external: nodeOnlyExternalDeps,
        optimizeDeps: {
            // Same treatment as the browser list: only include what this app
            // can resolve, or Vite warns about every entry it cannot find.
            include: resolvableFrom(
                ["invariant", "shallowequal", "prop-types", "redux-thunk", "redux-logger"],
                process.env.src_path
            ),
            // Prevent pre-bundling React ecosystem packages for SSR to avoid duplicate
            // React instances. Pre-bundled copies in .vite/deps_ssr/ create a separate
            // React instance from node_modules/react used by react-dom/server, causing
            // "Invalid hook call" errors when hooks try to read a null dispatcher.
            exclude: [
                "react",
                "react-dom",
                "react-router",
                "react-router-dom",
                "@tata1mg/router",
                // "@tata1mg/slowoi-react",
                "catalyst-core/router/ClientRouter",
            ],
            ...depsOptimizerJsxOptions(),
        },
    },
    plugins: [
        optionalTemplateStorePlugin(),
        scssModulesPlugin(),
        jsxInJsPlugin(),
        // `include` extends the default regex so Fast Refresh also wraps .js
        // files (their JSX has already been transformed by jsxInJsPlugin above).
        react({ include: /\.(mdx|js|jsx|ts|tsx)$/ }),
        ...(isProduction ? [] : [routeFetcherHmrPlugin()]),
        // Default: SVG → React component. Use `*.svg?url` (or `?raw`) for asset URL / raw source.
        // Keep `*.svg?react` so explicit imports still work. Exclude node_modules so deps keep normal asset handling.
        svgr({
            include: ["**/*.svg", "**/*.svg?react"],
            exclude: "**/node_modules/**",
        }),
    ],
    resolve: {
        alias: alias(),
        // Vite 8: apply tsconfig.json `paths` in dev, the offline manifest and
        // both bundles. Without it Rolldown applies them only to bundles, so a
        // build passes and the offline manifest and dev SSR fail. _moduleAliases
        // (alias above) still wins on a shared prefix. Vite 6 has no such option.
        ...(isVite8() ? { tsconfigPaths: true } : {}),
        // Ensure only one copy of React-related packages is used (prevents
        // duplicate instances from hoisted/linked packages in monorepos).
        // NOTE: react-router deliberately excluded from dedupe. Consumer apps
        // that still have an older react-router (e.g. v6, hoisted transitively
        // through another dependency) at their own node_modules root would
        // have that copy forced onto catalyst-core's v7 import too, silently
        // resolving to the wrong package version (wrong export list, e.g.
        // missing StaticRouter/Link) instead of an error. See tata1mg/1mg_web
        // fix/react-router-v7-upgrade-staging for the confirmed repro.
        dedupe: ["react", "react-dom", "react-router-dom"],
    },
    define: {
        ...getClientEnvVariables(),
    },

    build: {
        outDir: path.join(process.env.src_path, process.env.BUILD_OUTPUT_PATH || "build"),
    },

    optimizeDeps: {
        // Explicit entries so the dep scanner crawls the app's real import
        // graph. Without this (SSR middleware mode has no index.html), Vite
        // can't see dynamic `import()` chunks produced by split(), so every
        // first-navigation discovers new deps and triggers a full reload.
        // Relative to root, the app in every dev server: these are globs, and an
        // absolute path brings its own backslashes and parentheses into the
        // pattern on Windows, where the scanner then matches nothing.
        entries: ["client/index.js", "src/**/*.{js,jsx,ts,tsx}"],
        include: resolvableFrom(candidateBrowserDeps, process.env.src_path),
        // catalyst-core/webmcp (and its shim subpath) must share the SAME
        // pre-bundled module instance as catalyst-core's main entry:
        // WebMcpProvider reads router state through a React context
        // (OneMgRouterContext, via useRouterState()) that RouterDataProvider
        // populates. If the dep optimizer pre-bundles the subpath as its
        // own separate optimized chunk, that chunk gets its own
        // `createContext()` call — a second, unlinked context instance that
        // WebMcpProvider reads from empty, throwing "must be used within a
        // RouterDataProvider" even though one genuinely is an ancestor.
        // Same rationale as the existing ClientRouter exclusion below.
        exclude: ["catalyst-core/router/ClientRouter", "catalyst-core/webmcp", "catalyst-core/webmcp/shim"],
        ...depsOptimizerJsxOptions(),
    },

    css: {
        modules: {
            localsConvention: "camelCase",
            generateScopedName: "[name]__[local]___[hash:base64:5]",
        },
        ...(postcssPlugins ? { postcss: { plugins: postcssPlugins } } : {}),
        // Vite 8 minifies CSS with Lightning CSS, which rewrites
        // `(max-width: 375px)` as the range form `(width <= 375px)`. Browsers
        // without range syntax (UC, QQ, KaiOS, Opera Mini) then skip the whole
        // rule. Lightning CSS cannot target those browsers (its browserslist
        // mapping drops them), so no build target prevents the rewrite;
        // `include` keeps the min-/max- form for every browser. Vite 6's
        // esbuild minifier never rewrites media queries.
        ...(isVite8()
            ? { lightningcss: { include: requireFromVite("lightningcss").Features.MediaQueries } }
            : {}),
        preprocessorOptions: {
            scss: {
                additionalData: (content) =>
                    `${getScssResourcesImport()}$font_url: "${fontUrl()}"; $url_for: "${imageUrl()}";\n${content}`,
                silenceDeprecations: [
                    "import",
                    "global-builtin",
                    "color-functions",
                    "if-function",
                    "slash-div",
                ],
            },
        },
    },
    json: {
        stringify: true,
    },
    assetsInclude: [
        "**/*.png",
        "**/*.jpg",
        "**/*.gif",
        "**/*.jpeg",
        "**/*.ico",
        "**/*.svg",
        "**/*.ttf",
        "**/*.eot",
        "**/*.woff2",
    ],

    // Preview configuration for production preview
    preview: {
        port: process.env.NODE_SERVER_PORT ? parseInt(process.env.NODE_SERVER_PORT) : 3005,
        host: process.env.NODE_SERVER_HOSTNAME || "localhost",
    },
}

// Every catalyst-core subpath export except the main entry and webmcp, as bare
// specifiers ("catalyst-core/hooks"). Read from package.json so a new subpath
// stays externalized in dev SSR without touching this list.
function catalystCoreExternalSubpaths() {
    const { exports = {} } = JSON.parse(fs.readFileSync(path.join(__dirname, "../../package.json"), "utf8"))
    return Object.keys(exports)
        .filter((key) => key.startsWith("./") && key !== "./package.json" && !key.startsWith("./webmcp"))
        .map((key) => `catalyst-core/${key.slice(2)}`)
}

// ─── Dev server config ────────────────────────────────────────────────────────
// Async factory so it can read the app's buildConfig.devServer for `base`, HMR
// and other Vite server options. `base` comes solely from devServer.base; the
// resolved value is propagated to the SSR renderer by server/expressServer.js.
// The production build (vite.config.client.js) ignores this and spreads
// sharedViteConfig directly.
export default defineConfig(async () => {
    const { devServer = {}, ssrPlugins = [] } = await loadCustomViteConfig()

    return {
        ...sharedViteConfig,
        base: resolveDevBase(devServer),
        // Dev SSR only: transform catalyst-core/webmcp through Vite instead of
        // externalizing it. Node cannot load its .jsx files, and its provider
        // must share one module record (one createContext()) with the main
        // entry, which Vite always transforms (.jsx is never externalized).
        // ssr.noExternal only matches package names, so the package goes in
        // noExternal and every other subpath is pinned external: CJS subpaths
        // (hooks, WebBridge, sentry) would fail to inline ("exports is not
        // defined"), and apps that do not import webmcp resolve exactly as
        // before. Keyed on NODE_ENV, not Vite's `command`: `catalyst build`
        // also spins up this config for the offline manifest, and built
        // output runs under plain Node ESM, one module record per file.
        ssr: {
            ...sharedViteConfig.ssr,
            noExternal: [
                ...new Set([
                    ...(sharedViteConfig.ssr?.noExternal || []),
                    ...(isProduction ? [] : ["catalyst-core"]),
                ]),
            ],
            external: [
                ...(sharedViteConfig.ssr?.external || []),
                ...(isProduction ? [] : catalystCoreExternalSubpaths()),
            ],
        },
        server: buildDevServer(devServer, {
            frameworkPaths: [process.env.src_path, __dirname],
            isProduction,
        }),
        // Apply the app's SSR plugins in dev too — the production build already
        // does this in vite.config.server.js. This lets buildConfig.ssrPlugins
        // inject SSR-only config (e.g. a plugin whose `config()` hook adds
        // ssr.noExternal to bundle React-consuming deps so dev SSR shares the
        // app's single React instance) without hardcoding anything in the framework.
        plugins: [...(sharedViteConfig.plugins || []), ...ssrPlugins],
    }
})
