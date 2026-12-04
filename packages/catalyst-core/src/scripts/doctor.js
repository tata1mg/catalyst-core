import { runDoctor } from "../doctor/index.js"
import { doctorReport } from "../doctor/render.js"

const { output, exitCode } = doctorReport(
    await runDoctor(process.env.PWD || process.cwd(), { deep: process.argv.includes("--deep") }),
    process.argv
)
process.stdout.write(output)
process.exitCode = exitCode
