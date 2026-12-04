import { spawn } from "child_process"
import path from "path"
import { fileURLToPath } from "url"
import { loaderImportArg } from "../../scripts/scriptUtils.js"
import { inconclusive, unknown } from "../finding.js"
import { HOOKS, HOOK_CHECKS, judge, resolveHookFile } from "./hooks.js"

const here = path.dirname(fileURLToPath(import.meta.url))
const TIMEOUT_MS = 60_000

/** Load the hook files in a child process and return {id: {kind} | {error}}. */
export function loadInChild(root, hooks, timeoutMs = TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        const child = spawn(
            process.execPath,
            [
                "--import",
                loaderImportArg(path.join(here, "../../vite/node-loader.mjs")),
                path.join(here, "../hooksChild.js"),
                JSON.stringify(hooks),
            ],
            {
                cwd: path.join(here, "../../.."),
                env: { ...process.env, src_path: root, PWD: root, NODE_ENV: "development", filterKeys: "[]" },
                stdio: ["ignore", "ignore", "pipe", "ipc"],
                timeout: timeoutMs,
                // An app that handles SIGTERM would outlive the default kill.
                killSignal: "SIGKILL",
            }
        )
        let stderr = ""
        let results
        child.stderr.on("data", (chunk) => (stderr = (stderr + chunk).slice(-2000)))
        child.on("message", (message) => (results = message))
        child.on("error", reject)
        child.on("close", (code, signal) => {
            if (results) return resolve(results)
            const why = signal ? `was stopped by ${signal}` : `exited with code ${code}`
            const lastLine = stderr.trim().split("\n").pop()
            reject(new Error(`loading the hook files ${why}${lastLine ? `: ${lastLine}` : ""}`))
        })
    })
}

/** @type {import("../finding.js").Check} */
export const HOOKS_DEEP = {
    id: "hooks-deep",
    tier: "deep",
    severity: "error",
    replaces: HOOK_CHECKS.map((check) => check.id),
    async run(project) {
        const files = HOOKS.map((hook) => resolveHookFile(project.root, hook))
        const toLoad = HOOKS.flatMap((hook, i) =>
            files[i]
                ? [{ id: hook.id, file: files[i], exportName: hook.exportName, loadedBy: hook.loadedBy }]
                : []
        )
        let loaded
        try {
            loaded = await loadInChild(project.root, toLoad)
        } catch (error) {
            return [unknown(this, error), ...HOOK_CHECKS.flatMap((check) => check.run(project))]
        }
        return HOOKS.map((hook, i) => {
            const check = HOOK_CHECKS[i]
            const result = loaded[hook.id]
            if (result?.error) {
                // A file that fails to load can still have an export the source shows is wrong.
                const [fromSource] = check.run(project)
                if (fromSource.status === "fail") return fromSource
                const rel = path.relative(project.root, files[i])
                return inconclusive(check, `${rel} could not be loaded: ${result.error}`, { file: rel })
            }
            return judge(check, hook, project.root, files[i], result, "")
        })
    },
}
