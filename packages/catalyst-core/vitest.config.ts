import { fileURLToPath } from "node:url"
import { configDefaults, defineConfig } from "vitest/config"

// @catalyst/template resolves to a consumer app at runtime (package.json
// maps it to "."). handler.jsx (SSR request handler) imports the app's
// App / routes / store / document through it via static imports, so the
// "node" project aliases it to a minimal fixture template under
// test/server/fixtures/template so those modules can be tested at all.
// Issue #348.
const templateFixture = fileURLToPath(new URL("./test/server/fixtures/template", import.meta.url))

// Two projects sharing this one config, kept in `projects` rather than a
// separate vitest.workspace.ts so there's a single vitest.config.ts to
// find. Each project is otherwise independent -- unique `name`, own
// `environment`, own `include` glob, no shared setup between them.
//
// "node" project: framework-level (Tier 1) unit tests for catalyst-core's
// own internals -- see test/errors/*.test.ts. Registry/index.js are ESM
// and side-effect-free at import time -- no DOM, no server, no global
// setup needed. Application-level (Tier 2) integration tests live in
// examples/catalyst-core-test and run via scripts/test-catalyst-core.sh,
// not through vitest (see issue #412).
//
// "web-router" project: React component/hook tests for src/web-router
// (issue #346/#340 coverage work). Needs jsdom (a real DOM environment)
// and @testing-library/react -- neither existed in this package before,
// since every prior test here was plain-JS/Node logic. Kept as its own
// project rather than switching the whole config to jsdom: jsdom has
// real per-test overhead the plain error-system tests don't need, and
// this keeps the two testing concerns (framework internals vs. React UI)
// separately configured.
//
// `*.server.test.{js,jsx}` under src/web-router is the exception: a
// handful of code paths there branch on `typeof window === "undefined"`
// (fetchRouteData picks serverFetcher over clientFetcher on the server).
// jsdom always defines `window`, so those branches can only be exercised
// in the "node" environment -- those files are routed to the "node"
// project and excluded from "web-router" so RTL's jsdom-only setupFiles
// never load for them. Issue #347.
export default defineConfig({
    test: {
        // Coverage stays on v8's default "only files imported during the
        // run" behavior (no `include` -> no all-src walk). These excludes
        // just drop noise that IS imported transitively: the compiled
        // `dist/` copies pulled in via the "@catalyst/template" -> "."
        // mapping, and the #348 handler-test fixtures under
        // test/server/fixtures. CI aggregates each workspace's
        // coverage-summary.json `total`, so keeping those out keeps that
        // number honest.
        coverage: {
            exclude: [
                ...configDefaults.coverage.exclude,
                "dist/**",
                "test/**",
                "src/**/*.test.{js,jsx,ts,tsx}",
                "src/**/vitest.setup.*",
                // Build-time CLI script (entrypoint-guarded, run from
                // docs tooling / the docs-drift check), not framework
                // runtime -- same rationale as excluding scripts/**.
                "src/errors/generateDocs.js",
                // The native bridge and its hooks talk to the Android and iOS
                // shells. The auto-attach tests import catalyst-core/hooks,
                // which loads every hook; without this exclude the web
                // number would count ~1,700 lines these unit tests are not
                // meant to exercise. They are covered by the device tests.
                "src/native/bridge/**",
                "src/native/plugin-bridge/**",
            ],
        },
        projects: [
            {
                resolve: {
                    // Inert for every existing "node" test (none import the
                    // "@catalyst/template" specifier); only handler.test.ts
                    // (#348) relies on it.
                    alias: { "@catalyst/template": templateFixture },
                },
                test: {
                    name: "node",
                    environment: "node",
                    // theme.js is CommonJS. Tests reach it both through
                    // require (diagnostic.js, the native commands) and through
                    // ESM imports that Vite would transform (build.js,
                    // expressServer.ts). v8 coverage merges those two copies
                    // badly, so the reported line coverage of this one file
                    // moved between 57% and 97% from run to run and tripped
                    // the CI coverage gate. Loading it natively everywhere
                    // leaves one copy. buildIos/config.js is CommonJS too:
                    // its own tests require it, and buildMac imports it.
                    server: {
                        deps: {
                            external: [/\/src\/cli\/theme\.js$/, /\/src\/native\/buildIos\/config\.js$/],
                        },
                    },
                    include: [
                        "test/**/*.test.ts",
                        "src/web-router/**/*.server.test.{js,jsx}",
                        // WebMCP's registry/declarative helpers are pure logic
                        // (no DOM, no React rendering) -- same rationale as the
                        // rest of this project.
                        "src/webmcp/**/*.test.js",
                    ],
                },
            },
            {
                test: {
                    name: "web-router",
                    environment: "jsdom",
                    include: ["src/web-router/**/*.test.{js,jsx}"],
                    exclude: [...configDefaults.exclude, "src/web-router/**/*.server.test.{js,jsx}"],
                    setupFiles: ["./src/web-router/vitest.setup.js"],
                },
            },
        ],
    },
})
