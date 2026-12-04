import fs from "fs"
import path from "path"
import { writeBaselineFile } from "./_baseline.js"

const HOME = "src/js/containers/App/Home.jsx"
const ROUTES = "src/js/routes/index.js"

function writeText(appDir, rel, text) {
    fs.writeFileSync(path.join(appDir, rel), text)
}

const restore =
    (...files) =>
    (appDir) => {
        for (const rel of files) writeBaselineFile(appDir, rel)
    }

export const auditScenarios = [
    {
        code: "AUDIT-001",
        title: "A route page imported without split() defines a serverFetcher",
        tier: "halt",
        break: (appDir) => {
            writeText(
                appDir,
                HOME,
                `export default function Home() {\n    return <div>Error Catalog App</div>\n}\nHome.serverFetcher = async () => ({})\n`
            )
        },
        run: { cmd: "catalyst", args: ["doctor"], kind: "cli-startup" },
        restore: restore(HOME),
        expect: { inOutput: ["AUDIT-001", "/errors/AUDIT/AUDIT-001.md"], exitNonZero: true },
    },
    {
        code: "AUDIT-002",
        title: "A child route's absolute path is outside its parent's",
        tier: "halt",
        break: (appDir) => {
            writeText(
                appDir,
                ROUTES,
                `import Home from "../containers/App/Home.jsx"\n\nconst routes = [\n    {\n        path: "/",\n        component: Home,\n    },\n    {\n        path: "/account",\n        component: Home,\n        children: [{ path: "/orders", component: Home }],\n    },\n]\n\nexport default routes\n`
            )
        },
        run: { cmd: "catalyst", args: ["doctor"], kind: "cli-startup" },
        restore: restore(ROUTES),
        expect: { inOutput: ["AUDIT-002", "/errors/AUDIT/AUDIT-002.md"], exitNonZero: true },
    },
    {
        code: "AUDIT-003",
        title: "A serverFetcher calls searchParams.get()",
        tier: "halt",
        break: (appDir) => {
            writeText(
                appDir,
                ROUTES,
                `import { split } from "catalyst-core"\n\nconst Home = split(() => import("../containers/App/Home.jsx"))\n\nexport default [{ path: "/", component: Home }]\n`
            )
            writeText(
                appDir,
                HOME,
                `export default function Home() {\n    return <div>Error Catalog App</div>\n}\nHome.serverFetcher = async ({ searchParams }) => ({ page: searchParams.get("page") })\n`
            )
        },
        run: { cmd: "catalyst", args: ["doctor"], kind: "cli-startup" },
        restore: restore(ROUTES, HOME),
        expect: { inOutput: ["AUDIT-003", "/errors/AUDIT/AUDIT-003.md"], exitNonZero: true },
    },
]
