import { runDoctor } from "../doctor/index.js"
import { doctorReport } from "../doctor/render.js"

const { output, exitCode } = doctorReport(await runDoctor(process.env.PWD || process.cwd()), process.argv)
process.stdout.write(output)
process.exitCode = exitCode
