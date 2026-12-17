import loadEnvironmentVariables from "../scripts/loadEnvironmentVariables.js"
loadEnvironmentVariables()
import { defineConfig } from "vite"
import { sharedViteConfig as baseConfig, getClientEnvVariables } from "./vite.config.js"
import path from "path"
import { manifestCategorizationPlugin } from "./manifest-categorization-plugin.js"
import { injectCacheKeyPlugin } from "./inject-cache-key-plugin.js"
import { scriptIntegrityPlugin } from "./script-integrity-plugin.js"
import { isStableChunkNamesEnabled, stableChunkNamesPlugin } from "./stable-chunk-names-plugin.js"
import { loadCustomViteConfig } from "./loadCustomViteConfig.js"
import { isVite8 } from "./toolchain.js"

// Vite 6: long-lived vendor chunks through Rollup's manualChunks.
// Each manual chunk gets its own [hash] from chunkFileNames,
// so a change in one group does not bust caches for the others.
// Keep CSS out of manual chunks so cssCodeSplit works correctly.
function manualChunks(id) {
    if (/\.(css|scss|sass|less|styl)(\?.*)?$/.test(id)) {
        return undefined
    }
    if (!/[\\/]node_modules[\\/]/.test(id)) {
        return undefined
    }
    if (
        /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(
            id
        )
    ) {
        return "vendor-react"
    }
    if (/[\\/]node_modules[\\/](react-router(?:-dom|-config)?|history)[\\/]/.test(id)) {
        return "vendor-router"
    }
    if (/[\\/]node_modules[\\/]axios[\\/]/.test(id)) {
        return "vendor-network"
    }
    if (/[\\/]node_modules[\\/]lottie[^\\/]*[\\/]/.test(id)) {
        return "vendor-lottie"
    }
    if (
        /[\\/]node_modules[\\/](react-google-recaptcha|react-async-script|react-dfp)[\\/]/.test(
            id
        )
    ) {
        return "vendor-ads"
    }
    if (
        /[\\/]node_modules[\\/](react-loadable-visibility|react-detect-offline|normalize\.css)[\\/]/.test(
            id
        )
    ) {
        return "vendor-ui"
    }
    if (/[\\/]node_modules[\\/]catalyst-core[\\/]/.test(id)) {
        return "app"
    }
    // Other node_modules → let Vite pack them with the chunks that use them.
    return undefined
}

// Vite 8: long-lived vendor chunks, highest priority first. Rolldown pulls each
// captured module's dependencies into the same group, and a higher-priority
// group claims a module first. `app` (catalyst-core) must stay last: it
// imports the app's routes (router/ClientRouter), so ranked any higher it
// would pull these vendors in with them. prop-types sits in vendor-react
// because vendor-ads (react-dfp, react-google-recaptcha) depends on it: left
// to that group, every page that uses prop-types would load the ads vendor.
const chunkGroups = [
    ["vendor-react", /[\\/]node_modules[\\/](react|react-dom|scheduler|prop-types)[\\/]/],
    ["vendor-router", /[\\/]node_modules[\\/](react-router(?:-dom|-config)?|history)[\\/]/],
    ["vendor-network", /[\\/]node_modules[\\/]axios[\\/]/],
    ["vendor-lottie", /[\\/]node_modules[\\/]lottie[^\\/]*[\\/]/],
    ["vendor-ads", /[\\/]node_modules[\\/](react-google-recaptcha|react-async-script|react-dfp)[\\/]/],
    [
        "vendor-ui",
        /[\\/]node_modules[\\/](react-loadable-visibility|react-detect-offline|normalize\.css)[\\/]/,
    ],
    ["app", /[\\/]node_modules[\\/]catalyst-core[\\/]/],
]

// Keep CSS out of the groups so cssCodeSplit works correctly.
const isStyle = (id) => /\.(css|scss|sass|less|styl)(\?.*)?$/.test(id)

const createClientConfig = async () => {
    const customViteConfig = await loadCustomViteConfig()
    const vite8 = isVite8()

    return {
        ...baseConfig,
        mode: "production",
        base: `${process.env.PUBLIC_STATIC_ASSET_URL || ""}${process.env.PUBLIC_STATIC_ASSET_PATH || "/"}`,

        plugins: [
            ...(baseConfig.plugins || []),
            manifestCategorizationPlugin({
                outputFile: "asset-categories.json",
                publicPath: `${process.env.PUBLIC_STATIC_ASSET_URL}${process.env.PUBLIC_STATIC_ASSET_PATH}/client/assets/`,
            }),
            injectCacheKeyPlugin(),
            // Keeps a chunk's file name unchanged across builds when its own code is unchanged. Vite 6 only:
            // on Vite 8 the plugin leaves every shared chunk as it is, and says so.
            ...(isStableChunkNamesEnabled(process.env.STABLE_CHUNK_NAMES_ENABLE)
                ? [stableChunkNamesPlugin()]
                : []),
            ...(customViteConfig?.clientPlugins || []),
            // Hashes the built JS. It waits for the other plugins' closeBundle hooks.
            scriptIntegrityPlugin(),
        ],

        build: {
            target: "esnext",
            // Vite 8 minifies CSS with Lightning CSS, using browser targets
            // converted from cssTarget (which defaults to `target`). "esnext"
            // converts to no targets, and with none Lightning CSS strips vendor
            // prefixes, e.g. `-webkit-backdrop-filter` that Safari before 18
            // needs. Vite's own Baseline Widely Available list keeps them.
            // Vite 6's esbuild minifier leaves prefixes alone.
            ...(vite8 ? { cssTarget: ["chrome111", "edge111", "firefox114", "safari16.4", "ios16.4"] } : {}),
            minify: vite8 ? "oxc" : "esbuild",
            sourcemap: false,
            manifest: true,
            ssrManifest: true,
            // Parallel client and server builds share this directory -- emptying it
            // would delete the other bundle. Declared explicitly so Vite does not
            // warn about an outDir outside the project root.
            emptyOutDir: false,
            outDir: path.join(process.env.src_path, process.env.BUILD_OUTPUT_PATH || "build"),

            // cssCodeSplit: true (default) — each chunk gets its own CSS file.
            // Since ALL CSS is served via external <link> tags (never inlined),
            // per-chunk CSS is fine — more files but each is small and cacheable.

            [vite8 ? "rolldownOptions" : "rollupOptions"]: {
                // Advisory warnings about third-party code the app author
                // cannot act on: a dependency's misplaced /*#__PURE__*/ comment
                // and unused re-exports from our own entry. Genuine problems
                // (unresolved imports, circular deps, missing exports) still
                // surface.
                onwarn(warning, defaultHandler) {
                    const ignored = new Set([
                        "INVALID_ANNOTATION",
                        "UNUSED_EXTERNAL_IMPORT",
                        "MODULE_LEVEL_DIRECTIVE",
                    ])
                    if (ignored.has(warning.code)) return
                    defaultHandler(warning)
                },
                input: {
                    main: path.join(process.env.src_path, "client/index.js"),
                },
                output: {
                    format: "es",
                    entryFileNames: (chunkInfo) => {
                        return chunkInfo.name === "server"
                            ? "server/[name].js"
                            : "client/assets/[name]-[hash].js"
                    },
                    chunkFileNames: "client/assets/[name]-[hash].js",
                    assetFileNames: (assetInfo) => {
                        const extType = (vite8 ? (assetInfo.names?.[0] ?? assetInfo.name ?? "") : assetInfo.name).split(".").pop()
                        if (/png|jpe?g|svg|gif|tiff|bmp|ico/i.test(extType)) {
                            return "client/assets/images/[name]-[hash][extname]"
                        }
                        if (/woff2?|eot|ttf|otf/i.test(extType)) {
                            return "client/assets/fonts/[name]-[hash][extname]"
                        }
                        if (/css/i.test(extType)) {
                            return "client/assets/css/[name]-[hash][extname]"
                        }
                        return "client/assets/[name]-[hash][extname]"
                    },

                    ...(vite8
                        ? {
                              // Each group gets its own [hash] from chunkFileNames,
                              // so a change in one group does not bust caches for the others.
                              codeSplitting: {
                                  groups: chunkGroups.map(([name, pattern], index) => ({
                                      name,
                                      priority: chunkGroups.length - index,
                                      test: (id) => !isStyle(id) && pattern.test(id),
                                  })),
                              },
                          }
                        : { manualChunks }),
                },
            },

            modulePreload: false,
            chunkSizeWarningLimit: 2000,
        },
        // Vite 6 only: Vite 8 minifies without legal comments on its own.
        ...(vite8 ? {} : { esbuild: { legalComments: "none" } }),

        define: {
            ...getClientEnvVariables(),
            __DEV__: false,
            "process.env.NODE_ENV": JSON.stringify("production"),
        },
    }
}

export default defineConfig(createClientConfig)
