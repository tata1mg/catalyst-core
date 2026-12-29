import fs from "fs"
import path from "path"
import { BASELINE_FILES, writeBaselineFile } from "./_baseline.js"

const HOME = "src/js/containers/App/Home.jsx"
const SASS = "src/js/containers/App/Broken.scss"
const BUILD_CONFIG = "buildConfig.js"
const RUN_BUILD = { cmd: "catalyst", args: ["build"], kind: "build" }

function writeHome(appDir, contents) {
    fs.writeFileSync(path.join(appDir, HOME), contents, "utf8")
}

export const bundleScenarios = [
    {
        code: "BUNDLE-000",
        title: "buildConfig.js imports a package that is not installed",
        tier: "build",
        kind: "build",
        break: (appDir) => {
            fs.writeFileSync(
                path.join(appDir, BUILD_CONFIG),
                'import "no-such-error-catalog-build-plugin"\n' + BASELINE_FILES[BUILD_CONFIG],
                "utf8"
            )
        },
        run: RUN_BUILD,
        restore: (appDir) => writeBaselineFile(appDir, BUILD_CONFIG),
        // Node's config import failure is kept verbatim; it has no line or Catalyst hint.
        expect: {
            inOutput: [
                "BUNDLE-000",
                "/errors/BUNDLE/BUNDLE-000.md",
                "Cannot find package 'no-such-error-catalog-build-plugin'",
                "imported from buildConfig.js",
            ],
            exitNonZero: true,
        },
    },
    {
        code: "BUNDLE-001",
        title: "A source file imports a name its module does not export",
        tier: "build",
        kind: "build",
        break: (appDir) => {
            writeHome(
                appDir,
                'import { notThere } from "./reducer.js"\n' +
                    BASELINE_FILES[HOME] +
                    "console.log(notThere)\n"
            )
        },
        run: RUN_BUILD,
        restore: (appDir) => writeBaselineFile(appDir, HOME),
        expect: {
            inOutput: [
                "BUNDLE-001",
                "/errors/BUNDLE/BUNDLE-001.md",
                "Check the module's exports and update the import name",
                "Home.jsx:1",
            ],
            exitNonZero: true,
            // Vite 6 reports the same code, with its own message and location.
            vite6: {
                inOutput: [
                    "BUNDLE-001",
                    "/errors/BUNDLE/BUNDLE-001.md",
                    "is not exported by",
                    "Check the module's exports and update the import name",
                    "Home.jsx:1",
                ],
            },
        },
    },
    {
        code: "BUNDLE-002",
        title: "A source file imports a package that is not installed",
        tier: "build",
        kind: "build",
        break: (appDir) => {
            writeHome(
                appDir,
                'import missing from "no-such-package-xyz"\n' +
                    BASELINE_FILES[HOME] +
                    "console.log(missing)\n"
            )
        },
        run: RUN_BUILD,
        restore: (appDir) => writeBaselineFile(appDir, HOME),
        expect: {
            inOutput: [
                "BUNDLE-002",
                "/errors/BUNDLE/BUNDLE-002.md",
                "run npm install no-such-package-xyz.",
                "Home.jsx:1",
            ],
            exitNonZero: true,
            // Vite 6 reports the same code, with its own message and location.
            vite6: {
                inOutput: [
                    "BUNDLE-002",
                    "/errors/BUNDLE/BUNDLE-002.md",
                    'Rollup failed to resolve import "no-such-package-xyz"',
                    "npm install no-such-package-xyz",
                    "Home.jsx:1",
                ],
            },
        },
    },
    {
        code: "BUNDLE-003",
        title: "Syntax error in a source file during production build",
        tier: "build",
        kind: "build",
        break: (appDir) => {
            // Keep the malformed JSX and EOF on line 1 for the Vite 8 location check.
            writeHome(appDir, "export default function Home() { return <div> }")
        },
        run: RUN_BUILD,
        restore: (appDir) => writeBaselineFile(appDir, HOME),
        expect: {
            inOutput: [
                "BUNDLE-003",
                "/errors/BUNDLE/BUNDLE-003.md",
                "Fix the syntax or unsupported construct",
                "Home.jsx:1",
            ],
            exitNonZero: true,
            vite6: {
                inOutput: [
                    "BUNDLE-000",
                    "/errors/BUNDLE/BUNDLE-000.md",
                    "Unexpected end of file before a closing",
                    "Home.jsx",
                ],
            },
        },
    },
    {
        code: "BUNDLE-004",
        title: "The Sass plugin rejects an undefined variable",
        tier: "build",
        kind: "build",
        break: (appDir) => {
            fs.writeFileSync(path.join(appDir, SASS), ".broken {\n    color: $undefined-color;\n}\n", "utf8")
            writeHome(appDir, 'import "./Broken.scss"\n' + BASELINE_FILES[HOME])
        },
        run: RUN_BUILD,
        restore: (appDir) => {
            writeBaselineFile(appDir, HOME)
            fs.rmSync(path.join(appDir, SASS), { force: true })
        },
        expect: {
            inOutput: [
                "BUNDLE-004",
                "/errors/BUNDLE/BUNDLE-004.md",
                "Fix the plugin's reported error",
                "Broken.scss:2",
            ],
            exitNonZero: true,
            vite6: {
                // Match the Sass file whether or not it has a .module suffix.
                inOutput: [
                    "BUNDLE-000",
                    "/errors/BUNDLE/BUNDLE-000.md",
                    "Undefined variable.",
                    "App/Broken",
                    ".scss",
                ],
            },
        },
    },
]

export default bundleScenarios
