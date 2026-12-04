import { runDoctor } from "../doctor/index.js"
import { doctorReport } from "../doctor/render.js"
import { watch } from "../doctor/watch.js"
import { createRequire } from "module"

const { diagnostic } = createRequire(import.meta.url)("../cli/diagnostic.js")

const appRoot = process.env.PWD || process.cwd()
const separator = process.argv.indexOf("--")
const flags = separator === -1 ? process.argv : process.argv.slice(0, separator)

if (flags.includes("--watch")) {
    const command = separator === -1 ? null : process.argv.slice(separator + 1)
    if (command && !["start", "serve"].includes(command[0])) {
        process.stderr.write(
            diagnostic({
                message: `catalyst doctor --watch can launch start or serve, not "${command.join(" ")}"`,
                hint: "Run catalyst doctor --watch -- start, or catalyst doctor --watch beside a running server.",
            })
        )
        process.exit(1)
    }
    const watcher = watch(appRoot, { json: flags.includes("--json"), command })
    // A launched server stops on the same Ctrl+C and the watch exits with it.
    process.on("SIGINT", () => command || watcher.stop())
    process.exitCode = await watcher.exited
} else {
    const { output, exitCode } = doctorReport(
        await runDoctor(appRoot, { deep: flags.includes("--deep") }),
        flags
    )
    process.stdout.write(output)
    process.exitCode = exitCode
}
