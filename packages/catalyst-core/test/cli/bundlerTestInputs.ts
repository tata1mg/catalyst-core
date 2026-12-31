export const fixtureRoot = "/fixture"

/** Replay one unindented child transcript from `catalyst build --verbose`. */
export function loadBundlerFixture(major: 6 | 8, scenario: string, appRoot = fixtureRoot) {
    const output = bundlerTranscripts[major][scenario].replace(/^(?:# .*\n)+\n/, "")
    // The mocked child lives outside the temporary app, not two levels below it.
    return appRoot === fixtureRoot
        ? output
        : output.replaceAll(fixtureRoot, appRoot).replaceAll("../../src/", `${appRoot}/src/`)
}

const home = "src/js/pages/Home/Home.js"
const dogApi = 'import { getDogApiBaseUrl, getDogBreeds } from "../../utils/dogApi"'
const homeImports = [
    'import React from "react"',
    'import { useCurrentRouteData } from "catalyst-core"',
    'import { Link } from "react-router"',
    dogApi,
].join("\n")
const inHome = (statement: string) => [homeImports, statement, ""].join("\n")

// Inputs needed to reproduce the fixture's source location. In particular the
// missing default export has another (valid) default import in the same file.
export const bundlerCases = [
    {
        scenario: "s01-unresolved-relative",
        kind: "unresolved-import",
        code: "BUNDLE-002",
        file: home,
        line: 5,
        source: inHome('import missing from "./does-not-exist"'),
        message: /Could not resolve.*does-not-exist/,
    },
    {
        scenario: "s02-unresolved-package",
        kind: "unresolved-import",
        code: "BUNDLE-002",
        file: home,
        line: 5,
        source: inHome('import x from "no-such-package-xyz"'),
        message: /failed to resolve import "no-such-package-xyz"/i,
        install: "no-such-package-xyz",
    },
    {
        scenario: "s03-unresolved-scoped",
        kind: "unresolved-import",
        code: "BUNDLE-002",
        file: home,
        line: 5,
        source: inHome('import x from "@nope/foo"'),
        message: /failed to resolve import "@nope\/foo"/i,
        install: "@nope/foo",
    },
    {
        scenario: "s04-missing-named-export",
        kind: "missing-export",
        code: "BUNDLE-001",
        file: home,
        line: 4,
        source: homeImports.replace("getDogBreeds }", "getDogBreeds, notThere }") + "\n",
        message: /"notThere" is not exported by/,
    },
    {
        scenario: "s05-missing-default",
        kind: "missing-export",
        code: "BUNDLE-001",
        file: home,
        line: 5,
        source: inHome('import dogApi from "../../utils/dogApi"'),
        message: /"default" is not exported by/,
    },
    {
        scenario: "s06-syntax-jsx",
        kind: "syntax",
        code: "BUNDLE-003",
        file: "src/js/components/Broken/Broken.jsx",
        line: { 6: 7, 8: 4 },
        column: { 6: 1, 8: 18 },
        source: 'import React from "react"\n\nconst Broken = () => {\n    return <div> }\n\nexport default Broken\n',
        message: /Unexpected (?:token|end of file)/,
    },
    {
        scenario: "s07-syntax-js",
        kind: "syntax",
        code: "BUNDLE-003",
        file: "src/js/utils/broken.js",
        line: 1,
        source: "const = ;\n\nexport const brokenValue = 1\n",
        message: /Unexpected token/,
    },
    {
        scenario: "s08-plugin-error",
        kind: "plugin",
        code: "BUNDLE-004",
        file: home,
        line: undefined,
        source: homeImports,
        message: /custom plugin failure/,
    },
    {
        scenario: "s09-sass-error",
        kind: "plugin",
        code: "BUNDLE-004",
        file: "src/js/pages/Home/Broken.scss",
        line: 2,
        rawFile: "src/js/pages/Home/Broken.module.scss",
        rawLine: 3,
        source: ".broken {\n    color: $undefined-color;\n}\n",
        message: /\[sass\] Undefined variable\./,
    },
    {
        scenario: "s10-css-missing-import",
        kind: "unresolved-import",
        code: "BUNDLE-002",
        file: home,
        line: 5,
        source: inHome('import "./missing.css"'),
        message: /Could not resolve.*missing\.css/,
    },
] as const

// Keep the captures as recorded, including their headers, indentation, and final newlines.
const bundlerTranscripts: Record<6 | 8, Record<string, string>> = {
    6: {
        "s01-unresolved-relative": `# Vite 6.4.6; Rolldown 1.4.0 (not used); Rollup 4.60.4
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: Home.js: import missing from "./does-not-exist"; console.log(missing) at module top level

vite v6.4.6 building for production...
✓ 93 modules transformed.
✗ Build failed in 355ms
error during build:
Could not resolve "./does-not-exist" from "../../src/js/pages/Home/Home.js"
file: /fixture/src/js/pages/Home/Home.js
    at getRollupError (file:///fixture/node_modules/rollup/dist/es/shared/parseAst.js:406:41)
`,

        "s02-unresolved-package": `# Vite 6.4.6; Rolldown 1.4.0 (not used); Rollup 4.60.4
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: Home.js: import x from "no-such-package-xyz"; console.log(x) at module top level

vite v6.4.6 building for production...
✓ 63 modules transformed.
✗ Build failed in 346ms
error during build:
[vite]: Rollup failed to resolve import "no-such-package-xyz" from "/fixture/src/js/pages/Home/Home.js".
This is most likely unintended because it can break your application at runtime.
If you do want to externalize this module explicitly add it to
\`build.rollupOptions.external\`
    at viteLog (file:///fixture/node_modules/vite/dist/node/chunks/dep-Cohbwjf9.js:46698:15)
`,

        "s03-unresolved-scoped": `# Vite 6.4.6; Rolldown 1.4.0 (not used); Rollup 4.60.4
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: Home.js: import x from "@nope/foo" (scoped, not an alias); console.log(x) at module top level

vite v6.4.6 building for production...
✓ 64 modules transformed.
✗ Build failed in 341ms
error during build:
[vite]: Rollup failed to resolve import "@nope/foo" from "/fixture/src/js/pages/Home/Home.js".
This is most likely unintended because it can break your application at runtime.
If you do want to externalize this module explicitly add it to
\`build.rollupOptions.external\`
    at viteLog (file:///fixture/node_modules/vite/dist/node/chunks/dep-Cohbwjf9.js:46698:15)
`,

        "s04-missing-named-export": `# Vite 6.4.6; Rolldown 1.4.0 (not used); Rollup 4.60.4
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: Home.js: add { notThere } to the existing import from ../../utils/dogApi (which exports other names); console.log(notThere)

vite v6.4.6 building for production...
✓ 134 modules transformed.
✗ Build failed in 370ms
error during build:
../../src/js/pages/Home/Home.js (4:41): "notThere" is not exported by "../../src/js/utils/dogApi.js", imported by "../../src/js/pages/Home/Home.js".
file: /fixture/src/js/pages/Home/Home.js:4:41

2: import { useCurrentRouteData } from "catalyst-core"
3: import { Link } from "react-router"
4: import { getDogApiBaseUrl, getDogBreeds, notThere } from "../../utils/dogApi"
                                            ^
5:
6: console.log("s04 notThere:", notThere)

    at getRollupError (file:///fixture/node_modules/rollup/dist/es/shared/parseAst.js:406:41)
`,

        "s05-missing-default": `# Vite 6.4.6; Rolldown 1.4.0 (not used); Rollup 4.60.4
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: Home.js: default import from ../../utils/dogApi (named exports only); console.log(dogApi)

vite v6.4.6 building for production...
✓ 134 modules transformed.
✗ Build failed in 389ms
error during build:
../../src/js/pages/Home/Home.js (5:7): "default" is not exported by "../../src/js/utils/dogApi.js", imported by "../../src/js/pages/Home/Home.js".
file: /fixture/src/js/pages/Home/Home.js:5:7

3: import { Link } from "react-router"
4: import { getDogApiBaseUrl, getDogBreeds } from "../../utils/dogApi"
5: import dogApi from "../../utils/dogApi"
          ^
6:
7: console.log("s05 default import:", dogApi)

    at getRollupError (file:///fixture/node_modules/rollup/dist/es/shared/parseAst.js:406:41)
`,

        "s06-syntax-jsx": `# Vite 6.4.6; Rolldown 1.4.0 (not used); Rollup 4.60.4
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: new src/js/components/Broken/Broken.jsx containing \`return <div> }\`, imported and rendered by Home.js

vite v6.4.6 building for production...
✓ 90 modules transformed.
✗ Build failed in 367ms
error during build:
[vite:esbuild] Transform failed with 1 error:
/fixture/src/js/components/Broken/Broken.jsx:7:0: ERROR: Unexpected end of file before a closing "div" tag
file: /fixture/src/js/components/Broken/Broken.jsx:7:0

Unexpected end of file before a closing "div" tag
5  |
6  |  export default Broken
7  |
   |  ^

    at failureErrorWithLog (/fixture/node_modules/esbuild/lib/main.js:1467:15)
`,

        "s07-syntax-js": `# Vite 6.4.6; Rolldown 1.4.0 (not used); Rollup 4.60.4
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: new src/js/utils/broken.js containing \`const = ;\`, imported by Home.js; console.log(brokenValue)

vite v6.4.6 building for production...
✓ 66 modules transformed.
✗ Build failed in 301ms
error during build:
../../src/js/utils/broken.js (1:6): Unexpected token \`=\`. Expected yield, an identifier, [ or {
file: /fixture/src/js/utils/broken.js:1:6

1: const = ;
         ^
2:
3: export const brokenValue = 1

    at getRollupError (file:///fixture/node_modules/rollup/dist/es/shared/parseAst.js:406:41)
`,

        "s08-plugin-error": `# Vite 6.4.6; Rolldown 1.4.0 (not used); Rollup 4.60.4
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: new buildConfig.js (CommonJS, like the fixture's webpackConfig.js) with a throwing Vite plugin in clientPlugins and ssrPlugins; fires on src/js/pages/Home/Home.js

vite v6.4.6 building for production...
✓ 51 modules transformed.
✗ Build failed in 267ms
error during build:
[throwing-plugin] custom plugin failure
file: /fixture/src/js/pages/Home/Home.js
    at Object.transform (file:///fixture/buildConfig.js:11:13)
`,

        "s09-sass-error": `# Vite 6.4.6; Rolldown 1.4.0 (not used); Rollup 4.60.4
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: new src/js/pages/Home/Broken.scss using an undefined variable, imported by Home.js; console.log(brokenStyles)

vite v6.4.6 building for production...
✓ 100 modules transformed.
✗ Build failed in 338ms
error during build:
[vite:css] [sass] Undefined variable.
  ╷
3 │     color: $undefined-color;
  │            ^^^^^^^^^^^^^^^^
  ╵
  ../../src/js/pages/Home/Broken.module.scss 3:12  root stylesheet
file: /fixture/src/js/pages/Home/Broken.module.scss

[sass] Undefined variable.
  ╷
3 │     color: $undefined-color;
  │            ^^^^^^^^^^^^^^^^
  ╵
  ../../src/js/pages/Home/Broken.module.scss 3:12  root stylesheet

Error: Undefined variable.
  ╷
3 │     color: $undefined-color;
  │            ^^^^^^^^^^^^^^^^
  ╵
  ../../src/js/pages/Home/Broken.module.scss 3:12  root stylesheet
    at Object.wrapException (/fixture/node_modules/sass/sass.dart.js:2337:47)
`,

        "s10-css-missing-import": `# Vite 6.4.6; Rolldown 1.4.0 (not used); Rollup 4.60.4
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: Home.js: import "./missing.css" (file does not exist)

vite v6.4.6 building for production...
✓ 94 modules transformed.
✗ Build failed in 345ms
error during build:
Could not resolve "./missing.css" from "../../src/js/pages/Home/Home.js"
file: /fixture/src/js/pages/Home/Home.js
    at getRollupError (file:///fixture/node_modules/rollup/dist/es/shared/parseAst.js:406:41)
`,
    },
    8: {
        "e1-missing-export": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (server child, HEAD e2829cf1)
# Scenario: Append a missing named import below multi-line JSX at Home.js:60

vite v8.4.2 building ssr environment for production...
✓ 39 modules transformed.
✗ Build failed in 23ms
error during build:
  Build failed with 1 error:

  [MISSING_EXPORT] "notThereAtBottom" is not exported by "../../src/js/utils/dogApi.js".
      ╭─[ ../../src/js/pages/Home/Home.js:63:10 ]
      │
   63 │ import { notThereAtBottom } from "../../utils/dogApi";
      │          ────────┬───────
      │                  ╰───────── Missing export
  ────╯

      at aggregateBindingErrorsIntoJsError (file:///fixture/node_modules/rolldown/dist/shared/error-DOmpHbYe.mjs:110:18)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "e2-syntax-after-jsx": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (server child, HEAD e2829cf1)
# Scenario: Append a syntax error below multi-line JSX at Home.js:60

vite v8.4.2 building ssr environment for production...
✓ 38 modules transformed.
✗ Build failed in 16ms
error during build:
  Build failed with 1 error:

  [plugin vite-plugin-jsx-in-js] /fixture/src/js/pages/Home/Home.js
  Error: Transform failed with 1 error:

  [PARSE_ERROR] Unexpected token
      ╭─[ ../../src/js/pages/Home/Home.js:60:16 ]
      │
   60 │ const broken = ;
      │                ┬
      │                ╰──
  ────╯
      at Module.transformWithOxc (file:///fixture/node_modules/vite/dist/node/chunks/node.js:7075:19)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "s01-unresolved-relative": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: Home.js: import missing from "./does-not-exist"; console.log(missing) at module top level

vite v8.4.2 building client environment for production...
✓ 107 modules transformed.
✗ Build failed in 174ms
error during build:
  Build failed with 1 error:

  [UNRESOLVED_IMPORT] Could not resolve './does-not-exist' in ../../src/js/pages/Home/Home.js
     ╭─[ ../../src/js/pages/Home/Home.js:5:21 ]
     │
   5 │ import missing from "./does-not-exist";
     │                     ─────────┬────────
     │                              ╰────────── Module not found.
     │
     │ Help: '../../src/js/pages/Home/Home.js' is imported by the following path:
     │         - ../../src/js/pages/Home/Home.js
     │         - ../../src/js/routes/index.js
     │         - ../../src/js/routes/utils.js
     │         - dist/router/ClientRouter.js
     │         - ../../client/index.js
  ───╯

      at aggregateBindingErrorsIntoJsError (file:///fixture/node_modules/rolldown/dist/shared/error-DOmpHbYe.mjs:110:18)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "s02-unresolved-package": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (server child, HEAD e2829cf1)
# Scenario: Home.js: import x from "no-such-package-xyz"; console.log(x) at module top level

vite v8.4.2 building ssr environment for production...
✓ 39 modules transformed.

✗ Build failed in 26ms
error during build:
  Build failed with 1 error:

  Error: [vite]: Rolldown failed to resolve import "no-such-package-xyz" from "/fixture/src/js/pages/Home/Home.js".
  This is most likely unintended because it can break your application at runtime.
  If you do want to externalize this module explicitly add it to
  \`build.rolldownOptions.external\`
      at viteLog (file:///fixture/node_modules/vite/dist/node/chunks/node.js:35354:57)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "s03-unresolved-scoped": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (server child, HEAD e2829cf1)
# Scenario: Home.js: import x from "@nope/foo" (scoped, not an alias); console.log(x) at module top level

vite v8.4.2 building ssr environment for production...
✓ 39 modules transformed.

✗ Build failed in 29ms
error during build:
  Build failed with 1 error:

  Error: [vite]: Rolldown failed to resolve import "@nope/foo" from "/fixture/src/js/pages/Home/Home.js".
  This is most likely unintended because it can break your application at runtime.
  If you do want to externalize this module explicitly add it to
  \`build.rolldownOptions.external\`
      at viteLog (file:///fixture/node_modules/vite/dist/node/chunks/node.js:35354:57)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "s04-missing-named-export": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (server child, HEAD e2829cf1)
# Scenario: Home.js: add { notThere } to the existing import from ../../utils/dogApi (which exports other names); console.log(notThere)

vite v8.4.2 building ssr environment for production...
✓ 39 modules transformed.
✗ Build failed in 22ms
error during build:
  Build failed with 1 error:

  [MISSING_EXPORT] "notThere" is not exported by "../../src/js/utils/dogApi.js".
     ╭─[ ../../src/js/pages/Home/Home.js:4:42 ]
     │
   4 │ import { getDogApiBaseUrl, getDogBreeds, notThere } from "../../utils/dogApi";
     │                                          ────┬───
     │                                              ╰───── Missing export
  ───╯

      at aggregateBindingErrorsIntoJsError (file:///fixture/node_modules/rolldown/dist/shared/error-DOmpHbYe.mjs:110:18)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "s05-missing-default": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (server child, HEAD e2829cf1)
# Scenario: Home.js: default import from ../../utils/dogApi (named exports only); console.log(dogApi)

vite v8.4.2 building ssr environment for production...
✓ 39 modules transformed.
✗ Build failed in 45ms
error during build:
  Build failed with 1 error:

  [MISSING_EXPORT] "default" is not exported by "../../src/js/utils/dogApi.js".
     ╭─[ ../../src/js/pages/Home/Home.js:5:8 ]
     │
   5 │ import dogApi from "../../utils/dogApi";
     │        ───┬──
     │           ╰──── Missing export
  ───╯

      at aggregateBindingErrorsIntoJsError (file:///fixture/node_modules/rolldown/dist/shared/error-DOmpHbYe.mjs:110:18)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "s06-syntax-jsx": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (server child, HEAD e2829cf1)
# Scenario: new src/js/components/Broken/Broken.jsx containing \`return <div> }\`, imported and rendered by Home.js

vite v8.4.2 building ssr environment for production...
✓ 39 modules transformed.
✗ Build failed in 16ms
error during build:
  Build failed with 1 error:

  [builtin:vite-transform] Unexpected token. Did you mean \`{'}'}\` or \`&rbrace;\`?
     ╭─[ ../../src/js/components/Broken/Broken.jsx:4:18 ]
     │
   4 │     return <div> }
     │                  │
     │                  ╰─
  ───╯

      at aggregateBindingErrorsIntoJsError (file:///fixture/node_modules/rolldown/dist/shared/error-DOmpHbYe.mjs:110:18)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "s07-syntax-js": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (server child, HEAD e2829cf1)
# Scenario: new src/js/utils/broken.js containing \`const = ;\`, imported by Home.js; console.log(brokenValue)

vite v8.4.2 building ssr environment for production...
✓ 39 modules transformed.
✗ Build failed in 19ms
error during build:
  Build failed with 1 error:

  [builtin:vite-transform] Unexpected token
     ╭─[ ../../src/js/utils/broken.js:1:7 ]
     │
   1 │ const = ;
     │       ┬
     │       ╰──
  ───╯

      at aggregateBindingErrorsIntoJsError (file:///fixture/node_modules/rolldown/dist/shared/error-DOmpHbYe.mjs:110:18)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "s08-plugin-error": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (server child, HEAD e2829cf1)
# Scenario: new buildConfig.js (CommonJS, like the fixture's webpackConfig.js) with a throwing Vite plugin in clientPlugins and ssrPlugins; fires on src/js/pages/Home/Home.js

vite v8.4.2 building ssr environment for production...
✓ 38 modules transformed.
✗ Build failed in 18ms
error during build:
  Build failed with 1 error:

  [plugin throwing-plugin] /fixture/src/js/pages/Home/Home.js
  Error: custom plugin failure
      at TransformPluginContextImpl.transform (file:///fixture/buildConfig.js:11:13)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "s09-sass-error": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (server child, HEAD e2829cf1)
# Scenario: new src/js/pages/Home/Broken.scss using an undefined variable, imported by Home.js; console.log(brokenStyles)

vite v8.4.2 building ssr environment for production...
✓ 39 modules transformed.
✗ Build failed in 171ms
error during build:
  Build failed with 1 error:

  [plugin vite:css] /fixture/src/js/pages/Home/Broken.module.scss
  Error: [sass] Undefined variable.
    ╷
  3 │     color: $undefined-color;
    │            ^^^^^^^^^^^^^^^^
    ╵
    ../../src/js/pages/Home/Broken.module.scss 3:12  root stylesheet
  [sass] Undefined variable.
    ╷
  3 │     color: $undefined-color;
    │            ^^^^^^^^^^^^^^^^
    ╵
    ../../src/js/pages/Home/Broken.module.scss 3:12  root stylesheet
  Error: Undefined variable.
    ╷
  3 │     color: $undefined-color;
    │            ^^^^^^^^^^^^^^^^
    ╵
    ../../src/js/pages/Home/Broken.module.scss 3:12  root stylesheet
      at Object.wrapException (/fixture/node_modules/sass/sass.dart.js:2337:47)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,

        "s10-css-missing-import": `# Vite 8.4.2; Rolldown 1.4.0; Rollup 4.60.4 (not used)
# Command: npx --no-install catalyst build --verbose (client child, HEAD e2829cf1)
# Scenario: Home.js: import "./missing.css" (file does not exist)

vite v8.4.2 building client environment for production...
✓ 107 modules transformed.
✗ Build failed in 174ms
error during build:
  Build failed with 1 error:

  [UNRESOLVED_IMPORT] Could not resolve './missing.css' in ../../src/js/pages/Home/Home.js
     ╭─[ ../../src/js/pages/Home/Home.js:5:8 ]
     │
   5 │ import "./missing.css";
     │        ───────┬───────
     │               ╰───────── Module not found.
     │
     │ Help: '../../src/js/pages/Home/Home.js' is imported by the following path:
     │         - ../../src/js/pages/Home/Home.js
     │         - ../../src/js/routes/index.js
     │         - ../../src/js/routes/utils.js
     │         - dist/router/ClientRouter.js
     │         - ../../client/index.js
  ───╯

      at aggregateBindingErrorsIntoJsError (file:///fixture/node_modules/rolldown/dist/shared/error-DOmpHbYe.mjs:110:18)
      at async CAC.<anonymous> (file:///fixture/node_modules/vite/dist/node/cli.js:1035:3) {
    errors: [Getter/Setter]
  }
`,
    },
}
