import fs from "fs"
import path from "path"
import { BASELINE_FILES, writeBaselineFile } from "./_baseline.js"

// Read from the committed server/index.js at module load — see _baseline.js.
const BASELINE_SERVER_INDEX = BASELINE_FILES["server/index.js"]
const ROUTE_UTILS = "src/js/routes/utils.js"

export const processScenarios = [
    {
        code: "PROCESS-001",
        title: "preServerInit hook throws during server startup",
        tier: "warn",
        kind: "cli-startup",
        break: (appDir) => {
            const serverIndexPath = path.join(appDir, "server", "index.js")
            fs.writeFileSync(
                serverIndexPath,
                `export function preServerInit() { throw new Error("boom from preServerInit") }\n`,
                "utf8"
            )
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            const serverIndexPath = path.join(appDir, "server", "index.js")
            fs.writeFileSync(serverIndexPath, BASELINE_SERVER_INDEX, "utf8")
        },
        expect: { inOutput: ["PROCESS-001", "PROCESS/PROCESS-001"], exitNonZero: false },
    },
    {
        code: "PROCESS-002",
        title: "User-defined hook onRouteMatch throws when invoked",
        tier: "warn",
        kind: "cli-startup",
        break: (appDir) => {
            const serverIndexPath = path.join(appDir, "server", "index.js")
            fs.writeFileSync(
                serverIndexPath,
                `export function preServerInit() {}\nexport function onRouteMatch() { throw new Error("boom from onRouteMatch") }\n`,
                "utf8"
            )
        },
        run: { cmd: "catalyst", args: ["start"], kind: "cli-startup" },
        restore: (appDir) => {
            const serverIndexPath = path.join(appDir, "server", "index.js")
            fs.writeFileSync(serverIndexPath, BASELINE_SERVER_INDEX, "utf8")
        },
        expect: { inOutput: ["PROCESS-002", "PROCESS/PROCESS-002"], exitNonZero: false },
    },
    {
        code: "PROCESS-003",
        title: "getRoutes throws when the offline manifest loads the app routes",
        tier: "build",
        kind: "build",
        break: (appDir) => {
            const source = BASELINE_FILES[ROUTE_UTILS].replace(
                "export const getRoutes = () => routes",
                'export const getRoutes = () => {\n    throw new Error("boom in getRoutes")\n}'
            )
            fs.writeFileSync(path.join(appDir, ROUTE_UTILS), source, "utf8")
        },
        run: { cmd: "catalyst", args: ["build"], kind: "build" },
        restore: (appDir) => writeBaselineFile(appDir, ROUTE_UTILS),
        expect: {
            inOutput: [
                "PROCESS-003",
                "/errors/PROCESS/PROCESS-003.md",
                "Fix the error shown above and rebuild.",
                "boom in getRoutes",
                "utils.js:5",
            ],
            exitNonZero: true,
            vite6: {
                inOutput: ["Generating the offline manifest failed", "boom in getRoutes"],
            },
        },
    },
]

export default processScenarios
