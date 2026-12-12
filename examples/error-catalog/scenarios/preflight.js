import fs from "fs"
import path from "path"
import {
    BASELINE_CONFIG,
    BASELINE_PKG,
    restoreBaselineConfig,
    writeBaselineFile,
} from "./_baseline.js"

// BASELINE_CONFIG / BASELINE_PKG are parsed forms of the committed files, read
// at module load — see _baseline.js. break() paths spread them into broken
// variants; restore() paths write the committed bytes back via
// restoreBaselineConfig() / writeBaselineFile() so nothing drifts.

function writeJson(filePath, data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify(data, null, 4))
}

function writeText(filePath, text) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, text)
}

export const preflightScenarios = [
    {
        code: "PREFLIGHT-001",
        title: "config/config.json deleted",
        tier: "halt",
        break: (appDir) => {
            fs.rmSync(path.join(appDir, "config", "config.json"), { force: true })
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            restoreBaselineConfig(appDir)
        },
        expect: { inOutput: ["PREFLIGHT-001", "/errors/PREFLIGHT/PREFLIGHT-001.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-002",
        title: "config/config.json is a JSON string",
        tier: "halt",
        break: (appDir) => {
            writeText(path.join(appDir, "config", "config.json"), JSON.stringify("a string"))
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            restoreBaselineConfig(appDir)
        },
        expect: { inOutput: ["PREFLIGHT-002", "/errors/PREFLIGHT/PREFLIGHT-002.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-003",
        title: "Removed a required key from config/config.json",
        tier: "halt",
        break: (appDir) => {
            const cfg = { ...BASELINE_CONFIG }
            delete cfg.NODE_SERVER_HOSTNAME
            writeJson(path.join(appDir, "config", "config.json"), cfg)
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            restoreBaselineConfig(appDir)
        },
        expect: { inOutput: ["PREFLIGHT-003", "/errors/PREFLIGHT/PREFLIGHT-003.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-004",
        title: "package.json deleted / wrong dir",
        tier: "halt",
        break: (appDir) => {
            fs.rmSync(path.join(appDir, "package.json"), { force: true })
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "package.json")
        },
        expect: { inOutput: ["PREFLIGHT-004", "/errors/PREFLIGHT/PREFLIGHT-004.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-005",
        title: "package.json malformed",
        tier: "halt",
        break: (appDir) => {
            writeText(path.join(appDir, "package.json"), "invalid json {")
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "package.json")
        },
        expect: { inOutput: ["PREFLIGHT-005", "/errors/PREFLIGHT/PREFLIGHT-005.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-006",
        title: "_moduleAliases removed from package.json",
        tier: "halt",
        break: (appDir) => {
            const pkg = { ...BASELINE_PKG }
            delete pkg._moduleAliases
            writeJson(path.join(appDir, "package.json"), pkg)
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "package.json")
        },
        expect: { inOutput: ["PREFLIGHT-006", "/errors/PREFLIGHT/PREFLIGHT-006.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-007",
        title: "_moduleAliases is a string in package.json",
        tier: "halt",
        break: (appDir) => {
            const pkg = { ...BASELINE_PKG, _moduleAliases: "not an object" }
            writeJson(path.join(appDir, "package.json"), pkg)
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "package.json")
        },
        expect: { inOutput: ["PREFLIGHT-007", "/errors/PREFLIGHT/PREFLIGHT-007.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-008",
        title: "a _moduleAliases key contains 'catalyst'",
        tier: "halt",
        break: (appDir) => {
            const pkg = {
                ...BASELINE_PKG,
                _moduleAliases: {
                    ...BASELINE_PKG._moduleAliases,
                    "@catalyst-custom": "src/custom",
                },
            }
            writeJson(path.join(appDir, "package.json"), pkg)
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "package.json")
        },
        expect: { inOutput: ["PREFLIGHT-008", "/errors/PREFLIGHT/PREFLIGHT-008.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-009",
        title: "_moduleAliases missing @containers",
        tier: "halt",
        break: (appDir) => {
            const aliases = { ...BASELINE_PKG._moduleAliases }
            delete aliases["@containers"]
            const pkg = { ...BASELINE_PKG, _moduleAliases: aliases }
            writeJson(path.join(appDir, "package.json"), pkg)
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "package.json")
        },
        expect: { inOutput: ["PREFLIGHT-009", "/errors/PREFLIGHT/PREFLIGHT-009.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-010",
        title: "preServerInit missing from server/index.js",
        tier: "no-call-site",
        break: () => {},
        restore: () => {},
        expect: { inOutput: ["PREFLIGHT-010", "/errors/PREFLIGHT/PREFLIGHT-010.md"] },
    },
    {
        code: "PREFLIGHT-011",
        title: "server/index.js exports preServerInit: 123",
        tier: "warn",
        break: (appDir) => {
            writeText(path.join(appDir, "server", "index.js"), "export const preServerInit = 123\n")
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "server/index.js")
        },
        expect: { inOutput: ["PREFLIGHT-011", "/errors/PREFLIGHT/PREFLIGHT-011.md"], exitNonZero: false },
    },
    {
        code: "PREFLIGHT-012",
        title: "addMiddlewares missing from server/server.js",
        tier: "no-call-site",
        break: () => {},
        restore: () => {},
        expect: { inOutput: ["PREFLIGHT-012", "/errors/PREFLIGHT/PREFLIGHT-012.md"] },
    },
    {
        code: "PREFLIGHT-013",
        title: "middleware export not a function",
        tier: "warn",
        break: (appDir) => {
            writeText(path.join(appDir, "server", "server.js"), "export const addMiddlewares = 123\n")
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "server/server.js")
        },
        expect: { inOutput: ["PREFLIGHT-013", "/errors/PREFLIGHT/PREFLIGHT-013.md"], exitNonZero: false },
    },
    {
        code: "PREFLIGHT-014",
        title: "reducer missing from src/js/containers/App/reducer",
        tier: "no-call-site",
        break: () => {},
        restore: () => {},
        expect: { inOutput: ["PREFLIGHT-014", "/errors/PREFLIGHT/PREFLIGHT-014.md"] },
    },
    {
        code: "PREFLIGHT-015",
        title: "reducer export not a function",
        tier: "no-call-site",
        break: () => {},
        restore: () => {},
        expect: { inOutput: ["PREFLIGHT-015", "/errors/PREFLIGHT/PREFLIGHT-015.md"] },
    },
    {
        code: "PREFLIGHT-016",
        title: "configureStore missing from src/js/store/index.js",
        tier: "no-call-site",
        break: () => {},
        restore: () => {},
        expect: { inOutput: ["PREFLIGHT-016", "/errors/PREFLIGHT/PREFLIGHT-016.md"] },
    },
    {
        code: "PREFLIGHT-017",
        title: "store default export not a function",
        tier: "warn",
        break: (appDir) => {
            writeText(path.join(appDir, "src", "js", "store", "index.js"), "export default 123\n")
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "src/js/store/index.js")
        },
        expect: { inOutput: ["PREFLIGHT-017", "/errors/PREFLIGHT/PREFLIGHT-017.md"], exitNonZero: false },
    },
    {
        code: "PREFLIGHT-018",
        title: "getRoutes missing from src/js/routes/utils.js",
        tier: "no-call-site",
        break: () => {},
        restore: () => {},
        expect: { inOutput: ["PREFLIGHT-018", "/errors/PREFLIGHT/PREFLIGHT-018.md"] },
    },
    {
        code: "PREFLIGHT-019",
        title: "getRoutes not a function",
        tier: "warn",
        break: (appDir) => {
            writeText(
                path.join(appDir, "src", "js", "routes", "utils.js"),
                "import React from 'react'\nimport routes from './index.js'\nexport const preparedRoutes = () => routes\nexport const getRoutes = []\n"
            )
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "src/js/routes/utils.js")
        },
        expect: { inOutput: ["PREFLIGHT-019", "/errors/PREFLIGHT/PREFLIGHT-019.md"], exitNonZero: false },
    },
    {
        code: "PREFLIGHT-020",
        title: "document missing from server/document.js",
        tier: "no-call-site",
        break: () => {},
        restore: () => {},
        expect: { inOutput: ["PREFLIGHT-020", "/errors/PREFLIGHT/PREFLIGHT-020.md"] },
    },
    {
        code: "PREFLIGHT-021",
        title: "server/document.js default export not a function",
        tier: "warn",
        break: (appDir) => {
            writeText(path.join(appDir, "server", "document.js"), "export default 123\n")
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "server/document.js")
        },
        expect: { inOutput: ["PREFLIGHT-021", "/errors/PREFLIGHT/PREFLIGHT-021.md"], exitNonZero: false },
    },
    {
        code: "PREFLIGHT-022",
        title: "config/config.json changed after the build",
        tier: "halt",
        break(appDir) {
            const buildDir = path.join(appDir, BASELINE_CONFIG.BUILD_OUTPUT_PATH)
            const infoPath = path.join(buildDir, ".catalyst-build.json")
            this.createdBuildDir = !fs.existsSync(buildDir)
            this.savedInfo = fs.existsSync(infoPath) ? fs.readFileSync(infoPath, "utf8") : null
            // Stands in for a build made before PUBLIC_STATIC_ASSET_URL was edited.
            writeJson(infoPath, {
                PUBLIC_STATIC_ASSET_URL: "http://10.0.0.99:3005",
                PUBLIC_STATIC_ASSET_PATH: BASELINE_CONFIG.PUBLIC_STATIC_ASSET_PATH,
            })
        },
        run: { cmd: "catalyst", args: ["serve"], kind: "cli-startup" },
        restore(appDir) {
            const buildDir = path.join(appDir, BASELINE_CONFIG.BUILD_OUTPUT_PATH)
            const infoPath = path.join(buildDir, ".catalyst-build.json")
            if (this.savedInfo !== null) fs.writeFileSync(infoPath, this.savedInfo)
            else fs.rmSync(infoPath, { force: true })
            if (this.createdBuildDir) fs.rmSync(buildDir, { recursive: true, force: true })
        },
        expect: { inOutput: ["PREFLIGHT-022", "/errors/PREFLIGHT/PREFLIGHT-022.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-024",
        title: "package.json asks for a react-router version that is not installed",
        tier: "halt",
        break: (appDir) => {
            writeJson(path.join(appDir, "package.json"), {
                ...BASELINE_PKG,
                dependencies: { ...BASELINE_PKG.dependencies, "react-router": "^99.0.0" },
            })
        },
        run: { cmd: "catalyst", args: ["doctor"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "package.json")
        },
        expect: {
            inOutput: ["PREFLIGHT-024", "package.json needs ^99.0.0", "/errors/PREFLIGHT/PREFLIGHT-024.md"],
            exitNonZero: true,
        },
    },
    {
        code: "PREFLIGHT-025",
        title: "catalyst-core loads a second copy of react",
        tier: "halt",
        break(appDir) {
            const nested = path.join(appDir, "node_modules", "catalyst-core", "node_modules", "react")
            this.createdReact = !fs.existsSync(nested)
            if (this.createdReact)
                writeJson(path.join(nested, "package.json"), { name: "react", version: "19.0.0" })
        },
        run: { cmd: "catalyst", args: ["doctor"], kind: "cli-startup" },
        restore(appDir) {
            const nested = path.join(appDir, "node_modules", "catalyst-core", "node_modules", "react")
            if (this.createdReact) fs.rmSync(nested, { recursive: true, force: true })
        },
        expect: { inOutput: ["PREFLIGHT-025", "/errors/PREFLIGHT/PREFLIGHT-025.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-026",
        title: "package.json declares a package that is not installed",
        tier: "halt",
        break: (appDir) => {
            writeJson(path.join(appDir, "package.json"), {
                ...BASELINE_PKG,
                dependencies: { ...BASELINE_PKG.dependencies, "error-catalog-absent-package": "^1.0.0" },
            })
        },
        run: { cmd: "catalyst", args: ["doctor"], kind: "cli-startup" },
        restore: (appDir) => {
            writeBaselineFile(appDir, "package.json")
        },
        expect: { inOutput: ["PREFLIGHT-026", "/errors/PREFLIGHT/PREFLIGHT-026.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-027",
        title: "NODE_SERVER_PORT is not a port number",
        tier: "halt",
        break: (appDir) => {
            writeJson(path.join(appDir, "config", "config.json"), {
                ...BASELINE_CONFIG,
                NODE_SERVER_PORT: "abc",
            })
        },
        run: { cmd: "catalyst", args: ["doctor"], kind: "cli-startup" },
        restore: (appDir) => {
            restoreBaselineConfig(appDir)
        },
        expect: { inOutput: ["PREFLIGHT-027", "/errors/PREFLIGHT/PREFLIGHT-027.md"], exitNonZero: true },
    },
    {
        code: "PREFLIGHT-028",
        title: "The environment sets API_URL to a different value than config.json",
        tier: "warn",
        break() {
            this.savedApiUrl = process.env.API_URL
            process.env.API_URL = "http://localhost:9999"
        },
        run: { cmd: "catalyst", args: ["doctor"], kind: "cli-startup" },
        restore() {
            if (this.savedApiUrl === undefined) delete process.env.API_URL
            else process.env.API_URL = this.savedApiUrl
        },
        expect: { inOutput: ["PREFLIGHT-028", "/errors/PREFLIGHT/PREFLIGHT-028.md"] },
    },
    {
        code: "PREFLIGHT-029",
        title: "Assets point at localhost but the server listens on every interface",
        tier: "warn",
        break: (appDir) => {
            writeJson(path.join(appDir, "config", "config.json"), {
                ...BASELINE_CONFIG,
                NODE_SERVER_HOSTNAME: "0.0.0.0",
            })
        },
        run: { cmd: "catalyst", args: ["doctor"], kind: "cli-startup" },
        restore: (appDir) => {
            restoreBaselineConfig(appDir)
        },
        expect: { inOutput: ["PREFLIGHT-029", "/errors/PREFLIGHT/PREFLIGHT-029.md"] },
    },
    {
        code: "PREFLIGHT-030",
        title: "config.json misspells NODE_SERVER_PORT",
        tier: "warn",
        break: (appDir) => {
            writeJson(path.join(appDir, "config", "config.json"), {
                ...BASELINE_CONFIG,
                NODE_SERVER_PROT: BASELINE_CONFIG.NODE_SERVER_PORT,
            })
        },
        run: { cmd: "catalyst", args: ["doctor"], kind: "cli-startup" },
        restore: (appDir) => {
            restoreBaselineConfig(appDir)
        },
        expect: { inOutput: ["PREFLIGHT-030", "/errors/PREFLIGHT/PREFLIGHT-030.md"] },
    },
]
