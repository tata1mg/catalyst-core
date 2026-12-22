import { createRequire } from "node:module"
import { inspect } from "node:util"
import { describe, expect, it } from "vitest"

import type warningsModule from "../../src/cli/buildWarnings.js"

const { bundleWarnings }: typeof warningsModule = createRequire(import.meta.url)(
    "../../src/cli/buildWarnings.js"
)
const rolldown = { bundler: "rolldown" }

type WarningCase = [name: string, raw: string, expected: string[]]

// The Vite 6 goldens were generated from buildWarnings.js at e2829cf1, before
// adding migration warnings. The warning-formats case uses the legacy unit tests'
// warning shapes; the other logs are trimmed real Vite 6.4.6 builds.
const vite6Cases: WarningCase[] = [
    [
        "00-baseline.txt",
        `vite v6.4.6 building for production...
✓ 146 modules transformed.
✓ built in 667ms
exit=0
`,
        [],
    ],
    [
        "esbuild-banner.txt",
        `vite v6.4.6 building for production...
✓ 146 modules transformed.
✓ built in 711ms
exit=0
`,
        [],
    ],
    [
        "esbuild-drop.txt",
        `vite v6.4.6 building for production...
✓ 146 modules transformed.
✓ built in 756ms
exit=0
`,
        [],
    ],
    [
        "manualChunks-function.txt",
        `vite v6.4.6 building for production...
✓ 146 modules transformed.
✓ built in 693ms
exit=0
`,
        [],
    ],
    [
        "warning-formats.txt",
        `vite v6.4.6 building for production...
(!) Some chunks are larger than 500 kB after minification.
Warning: "foo" is imported but never used
(!) Some chunks are larger than 500 kB after minification.
(!) Circular dependency: src/a.js -> src/b.js -> src/a.js
`,
        [
            "client Some chunks are larger than 500 kB after minification.",
            'client "foo" is imported but never used',
            "client Circular dependency: src/a.js -> src/b.js -> src/a.js",
        ],
    ],
]

describe("Vite 6 warning output is unchanged", () => {
    it.each(vite6Cases)(
        "matches the original with and without a bundler option: %s",
        (_name, raw, expected) => {
            expect(bundleWarnings(raw, "client")).toEqual(expected)
            expect(bundleWarnings(raw, "client", { bundler: "rollup" })).toEqual(expected)
        }
    )
})

// Trimmed raw builds with Vite 8.4.2; expected output includes only the
// original warning headline and (where applicable) the Catalyst hint.
const esbuildHeadline = (plugin: string) =>
    `client \`esbuild\` option was specified by "${plugin}" plugin. This option is deprecated, please use \`oxc\` instead.`
const dropConsoleHint =
    "esbuild.drop is not applied on Vite 8, so console.* calls stay in the bundle. Use build.rolldownOptions.output.minify.compress.dropConsole."
const dropHint =
    dropConsoleHint +
    " Vite 8 strips debugger by default. To set it explicitly, use build.rolldownOptions.output.minify.compress.dropDebugger."
const legalHint = "esbuild.legalComments is not applied. Use build.rolldownOptions.output.comments.legal."
const bannerHint = "esbuild.banner is deprecated. Use build.rolldownOptions.output.postBanner."
const footerHint = "esbuild.footer is deprecated. Use build.rolldownOptions.output.postFooter."
const dropWarning = `${esbuildHeadline("test-E01-esbuild-drop")} — ${dropHint}`
const manualChunksWarning =
    "client manualChunks option is ignored because the codeSplitting option is specified." +
    " — Move the chunk rules to build.rolldownOptions.output.codeSplitting.groups; Catalyst appends your groups to its own vendor groups."
const optimizeDepsWarning = (plugin: string) =>
    `client \`optimizeDeps.esbuildOptions\` option was specified by "${plugin}" plugin. This option is deprecated, please use \`optimizeDeps.rolldownOptions\` instead.` +
    " — Use optimizeDeps.rolldownOptions (define, loader, plugins are converted today)."
const bothOptionsWarning = (plugin: string) =>
    `client Both \`rollupOptions\` and \`rolldownOptions\` were specified by "${plugin}" plugin. \`rollupOptions\` specified by that plugin will be ignored.`

const esbuildDropLog = `2:29:20 PM [vite] warning: \`esbuild\` option was specified by "test-E01-esbuild-drop" plugin. This option is deprecated, please use \`oxc\` instead.
Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: \`{ drop: [ 'console', 'debugger' ] }\`
vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 139ms
exit=0
`

const vite8Cases: WarningCase[] = [
    [
        "00-baseline",
        `vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 136ms
exit=0
`,
        [],
    ],
    ["esbuild-drop", esbuildDropLog, [dropWarning]],
    [
        "esbuild-legalComments",
        `2:29:37 PM [vite] warning: \`esbuild\` option was specified by "test-E04-esbuild-legalComments-inline" plugin. This option is deprecated, please use \`oxc\` instead.
Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: \`{ legalComments: 'inline' }\`
vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 131ms
exit=0
`,
        [`${esbuildHeadline("test-E04-esbuild-legalComments-inline")} — ${legalHint}`],
    ],
    [
        "esbuild-banner",
        `2:29:26 PM [vite] warning: \`esbuild\` option was specified by "test-E02-esbuild-banner" plugin. This option is deprecated, please use \`oxc\` instead.
Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: \`{ banner: 'console.log("MARK_BANNER_E02");' }\`
vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 138ms
exit=0
`,
        [`${esbuildHeadline("test-E02-esbuild-banner")} — ${bannerHint}`],
    ],
    [
        "esbuild-footer",
        `2:29:32 PM [vite] warning: \`esbuild\` option was specified by "test-E03-esbuild-footer" plugin. This option is deprecated, please use \`oxc\` instead.
Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: \`{ footer: 'console.log("MARK_FOOTER_E03");' }\`
vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 136ms
exit=0
`,
        [`${esbuildHeadline("test-E03-esbuild-footer")} — ${footerHint}`],
    ],
    [
        "esbuild-jsx-transform",
        `2:30:06 PM [vite] warning: \`esbuild\` option was specified by "test-E09-esbuild-jsx-transform" plugin. This option is deprecated, please use \`oxc\` instead.
Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: \`{
  jsx: 'transform',
  jsxFactory: 'MARK_h_C12',
  jsxFragment: 'MARK_Frag_C12'
}\`
vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 132ms
exit=0
`,
        [esbuildHeadline("test-E09-esbuild-jsx-transform")],
    ],
    [
        "manualChunks-function",
        `vite v8.4.2 building client environment for production...

 WARN  manualChunks option is ignored because the codeSplitting option is specified.

✓ 119 modules transformed.

✓ built in 142ms
exit=0
`,
        [manualChunksWarning],
    ],
    [
        "optimizeDeps-esbuildOptions",
        `2:32:35 PM [vite] warning: \`optimizeDeps.esbuildOptions\` option was specified by "test-O01-optimizeDeps-esbuildOptions" plugin. This option is deprecated, please use \`optimizeDeps.rolldownOptions\` instead.
You or a plugin you are using have set \`optimizeDeps.esbuildOptions\` but this option is now deprecated. Vite now uses Rolldown to optimize the dependencies. Please use \`optimizeDeps.rolldownOptions\` instead.
vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 134ms
exit=0
`,
        [optimizeDepsWarning("test-O01-optimizeDeps-esbuildOptions")],
    ],
    [
        "rollupOptions-and-rolldownOptions",
        `2:28:53 PM [vite] warning: Both \`rollupOptions\` and \`rolldownOptions\` were specified by "test-D05-rolldownOptions-and-rollupOptions" plugin. \`rollupOptions\` specified by that plugin will be ignored.
vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 136ms
exit=0
`,
        [bothOptionsWarning("test-D05-rolldownOptions-and-rollupOptions")],
    ],
    [
        "inlineDynamicImports-client",
        `vite v8.4.2 building client environment for production...

 WARN  inlineDynamicImports option is ignored because the codeSplitting option is specified.

✓ 119 modules transformed.

✓ built in 144ms
exit=0
`,
        ["client inlineDynamicImports option is ignored because the codeSplitting option is specified."],
    ],
    [
        "inlineDynamicImports-ssr",
        `vite v8.4.2 building ssr environment for production...

 WARN  inlineDynamicImports option is deprecated, please use codeSplitting: false instead.

✓ 46 modules transformed.

✓ built in 36ms
exit=0
`,
        ["client inlineDynamicImports option is deprecated, please use codeSplitting: false instead."],
    ],
    [
        "output-legalComments",
        `vite v8.4.2 building client environment for production...

 WARN  legalComments option is deprecated, please use comments.legal instead.

✓ 112 modules transformed.

✓ built in 225ms
`,
        ["client legalComments option is deprecated, please use comments.legal instead."],
    ],
]

describe("Vite 8 config warnings", () => {
    it.each(vite8Cases)(
        "keeps only the expected lines for %s and never hints under Rollup",
        (_name, raw, expected) => {
            expect(bundleWarnings(raw, "client", rolldown)).toEqual(expected)
            expect(bundleWarnings(raw, "client", { bundler: "rollup" })).toEqual([])
        }
    )

    it("accepts a different clock format, removes ANSI, and deduplicates after existing warnings", () => {
        const raw = esbuildDropLog
        const esc = String.fromCharCode(27)
        const coloured = raw
            .replace("2:29:20 PM", "14:29:20")
            .replace("[vite] warning:", `${esc}[33m[vite] warning:${esc}[0m`)
        const legacy = "[EVAL] Use of direct eval is strongly discouraged."
        expect(bundleWarnings(`${raw}\n${legacy}\n${coloured}`, "client", rolldown)).toEqual([
            `client ${legacy}`,
            dropWarning,
        ])
    })

    it("keeps the headline when there is no continuation and ignores unrelated chatter", () => {
        const [headline] = esbuildDropLog.split("\n")
        const unrelated = [
            '[vite] warning: "esbuild" is imported but unused.',
            " WARN  some other option is deprecated.",
            "[PLUGIN_TIMINGS] report",
        ]
        expect(bundleWarnings([headline, ...unrelated].join("\n"), "client", rolldown)).toEqual([
            esbuildHeadline("test-E01-esbuild-drop"),
        ])
        expect(bundleWarnings(headline, "client", rolldown)).toEqual([
            esbuildHeadline("test-E01-esbuild-drop"),
        ])
    })

    const [dropHeadline, dropDetails] = esbuildDropLog.split("\n")
    const esbuildOptionsPrefix = dropDetails.slice(0, dropDetails.indexOf("`") + 1)

    it("does not look for an esbuild options body past the build start", () => {
        const log = [dropHeadline, "vite v8.4.2 building", dropDetails].join("\n")
        expect(bundleWarnings(log, "client", rolldown)).toEqual([esbuildHeadline("test-E01-esbuild-drop")])
    })

    it("looks ahead at most 40 lines for the start of an esbuild options body", () => {
        const padding = Array.from({ length: 39 }, () => "Other config warning detail")
        const atLimit = [dropHeadline, ...padding, dropDetails].join("\n")
        expect(bundleWarnings(atLimit, "client", rolldown)).toEqual([dropWarning])
        const pastLimit = [dropHeadline, ...padding, "One more line", dropDetails].join("\n")
        expect(bundleWarnings(pastLimit, "client", rolldown)).toEqual([
            esbuildHeadline("test-E01-esbuild-drop"),
        ])
    })

    it("adds every hint from a wrapped three-option esbuild continuation without printing it", () => {
        const options = inspect({
            drop: ["console", "debugger"],
            legalComments: "inline",
            banner: "/* b, footer: text */",
        })
        expect(options).toContain("\n")
        const log = dropHeadline + "\n" + esbuildOptionsPrefix + options + "`"
        expect(bundleWarnings(log, "client", rolldown)).toEqual([`${dropWarning} ${legalHint} ${bannerHint}`])
        expect(bundleWarnings(log, "client", { bundler: "rollup" })).toEqual([])
    })

    it("keeps the same hints for a single-line two-option esbuild continuation", () => {
        const options = inspect({ drop: ["console", "debugger"], legalComments: "inline" })
        expect(options).not.toContain("\n")
        const log = dropHeadline + "\n" + esbuildOptionsPrefix + options + "`"
        expect(bundleWarnings(log, "client", rolldown)).toEqual([`${dropWarning} ${legalHint}`])
    })

    it.each(["vite v8.4.2 building", "14:29:20 [vite] warning: Another warning", " WARN  unrelated warning"])(
        "stops an unfinished esbuild continuation at %s",
        (boundary) => {
            const log = [
                dropHeadline,
                esbuildOptionsPrefix + "{",
                boundary,
                '  drop: ["console"]',
                "}`",
            ].join("\n")
            expect(bundleWarnings(log, "client", rolldown)).toEqual([
                esbuildHeadline("test-E01-esbuild-drop"),
            ])
        }
    )

    it("caps the esbuild continuation at 40 lines", () => {
        const padding = Array.from({ length: 39 }, () => "  keepNames: true,")
        const log = [dropHeadline, esbuildOptionsPrefix + "{", ...padding, '  drop: ["console"]', "}`"].join(
            "\n"
        )
        expect(bundleWarnings(log, "client", rolldown)).toEqual([esbuildHeadline("test-E01-esbuild-drop")])
    })

    it("handles the advancedChunks warning spelling from Rolldown", () => {
        const message = "`advancedChunks` option is ignored because the `codeSplitting` option is specified."
        expect(bundleWarnings(` WARN  ${message}`, "client", rolldown)).toEqual([`client ${message}`])
    })
})

// Trimmed captures from catalyst build on Vite 8.4.2, with ANSI already stripped.
describe("Vite 8.4.2 combined config warnings", () => {
    it.each<WarningCase>([
        [
            "X-issue-combo",
            `10:18:51 PM [vite] warning: \`esbuild\` option was specified by "X-issue-combo" plugin. This option is deprecated, please use \`oxc\` instead.
10:18:51 PM [vite] warning: \`optimizeDeps.esbuildOptions\` option was specified by "X-issue-combo" plugin. This option is deprecated, please use \`optimizeDeps.rolldownOptions\` instead.
You or a plugin you are using have set \`optimizeDeps.esbuildOptions\` but this option is now deprecated. Vite now uses Rolldown to optimize the dependencies. Please use \`optimizeDeps.rolldownOptions\` instead.
Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: \`{
  drop: [ 'console', 'debugger' ],
  legalComments: 'inline',
  banner: '/* b */'
}\`
vite v8.4.2 building client environment for production...

 WARN  manualChunks option is ignored because the codeSplitting option is specified.

✓ 119 modules transformed.

✓ built in 155ms
`,
            [
                `${esbuildHeadline("X-issue-combo")} — ${dropHint} ${legalHint} ${bannerHint}`,
                optimizeDepsWarning("X-issue-combo"),
                manualChunksWarning,
            ],
        ],
        [
            "Y1-two-esbuild-plugins",
            `10:19:21 PM [vite] warning: \`esbuild\` option was specified by "plug-a" plugin. This option is deprecated, please use \`oxc\` instead.
10:19:21 PM [vite] warning: \`esbuild\` option was specified by "plug-b" plugin. This option is deprecated, please use \`oxc\` instead.
Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: \`{ drop: [ 'console' ], legalComments: 'inline', banner: '/* b */' }\`
vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 138ms
`,
            [
                `${esbuildHeadline("plug-a")} — Merged esbuild options: ${dropConsoleHint} ${legalHint} ${bannerHint}`,
                esbuildHeadline("plug-b"),
            ],
        ],
        [
            "Y2-esbuild-plus-manualChunks",
            `10:19:21 PM [vite] warning: \`esbuild\` option was specified by "plug-c" plugin. This option is deprecated, please use \`oxc\` instead.
Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: \`{ drop: [ 'console', 'debugger' ] }\`
vite v8.4.2 building client environment for production...

 WARN  manualChunks option is ignored because the codeSplitting option is specified.

✓ 119 modules transformed.

✓ built in 136ms
`,
            [`${esbuildHeadline("plug-c")} — ${dropHint}`, manualChunksWarning],
        ],
        [
            "Y3-esbuild-plus-both-options",
            `10:19:22 PM [vite] warning: Both \`rollupOptions\` and \`rolldownOptions\` were specified by "plug-d" plugin. \`rollupOptions\` specified by that plugin will be ignored.
10:19:22 PM [vite] warning: \`esbuild\` option was specified by "plug-d" plugin. This option is deprecated, please use \`oxc\` instead.
Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: \`{ drop: [ 'console' ] }\`
vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 131ms
`,
            [bothOptionsWarning("plug-d"), `${esbuildHeadline("plug-d")} — ${dropConsoleHint}`],
        ],
        [
            "Y4-esbuild-wrapped-plus-deps",
            `10:19:22 PM [vite] warning: \`esbuild\` option was specified by "plug-e" plugin. This option is deprecated, please use \`oxc\` instead.
10:19:22 PM [vite] warning: \`optimizeDeps.esbuildOptions\` option was specified by "plug-e" plugin. This option is deprecated, please use \`optimizeDeps.rolldownOptions\` instead.
You or a plugin you are using have set \`optimizeDeps.esbuildOptions\` but this option is now deprecated. Vite now uses Rolldown to optimize the dependencies. Please use \`optimizeDeps.rolldownOptions\` instead.
Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: \`{
  drop: [ 'console', 'debugger' ],
  legalComments: 'inline',
  banner: '/* b */',
  footer: '/* f */'
}\`
vite v8.4.2 building client environment for production...
✓ 119 modules transformed.

✓ built in 137ms
`,
            [
                `${esbuildHeadline("plug-e")} — ${dropHint} ${legalHint} ${bannerHint} ${footerHint}`,
                optimizeDepsWarning("plug-e"),
            ],
        ],
    ])("reports the exact warnings in order for %s", (_name, raw, expected) => {
        expect(bundleWarnings(raw, "client", rolldown)).toEqual(expected)
    })
})
