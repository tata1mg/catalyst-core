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
