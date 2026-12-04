import fs from "fs"
import path from "path"
import { createRequire } from "module"
import loadEnvironmentVariables from "./loadEnvironmentVariables.js"
import {
    validatePreInitServer,
    handleError,
    safeCallNamed,
    ignoredDefaultHooks,
} from "../server/utils/validator.js"
import { satisfies } from "../doctor/versionRange.js"

const { diagnostic, registryFailure } = createRequire(import.meta.url)("../cli/diagnostic.js")

// A startup check that fails: one diagnostic, then exit. A throw here printed
// Node's stack for a problem whose fix is one install command. The CLI that
// spawned this process sees the diagnostic and does not add its own.
function failStartup(message, hint) {
    process.stderr.write(diagnostic({ message, scope: "server", hint }))
    process.exit(1)
}

// src_path is the application root, set by the CLI when it spawns this process.
// Without it every path below would be resolved against undefined.
const appRoot = process.env.src_path
if (!appRoot) {
    failStartup(
        "process.env.src_path is not set, so the application root cannot be resolved",
        "Start the server with `catalyst start` or `catalyst serve` from the application root."
    )
}

createRequire(import.meta.url)("../cli/diagnosticsChannel.js").install(appRoot)

// validator.ts renders registry errors through this. It is also bundled into
// the app's SSR build, which cannot reach the CLI by a relative path, so the
// server process hands the renderer over here, in the first module it loads.
// eslint-disable-next-line no-undef -- the scripts lint env predates globalThis
globalThis.__catalystRenderRegistryError = (error, scope) => registryFailure(error, { scope, cwd: appRoot })

// react-router is a peer dependency: fail loudly at startup rather than on a
// missing export deep inside a render. Resolve from the app root, not from
// catalyst-core's own tree — the app's copy is the one vite and SSR load.
const { peerDependencies } = createRequire(import.meta.url)("../../package.json")
const REQUIRED_REACT_ROUTER = peerDependencies["react-router"]
const appRequire = createRequire(path.join(appRoot, "package.json"))
let reactRouterVersion
try {
    reactRouterVersion = appRequire("react-router/package.json").version
} catch {
    failStartup(
        `catalyst-core needs react-router ${REQUIRED_REACT_ROUTER}, and it is not installed`,
        `Install it with \`npm install react-router@${REQUIRED_REACT_ROUTER}\`.`
    )
}
if (!satisfies(reactRouterVersion, REQUIRED_REACT_ROUTER)) {
    failStartup(
        `catalyst-core needs react-router ${REQUIRED_REACT_ROUTER}, but the app has ${reactRouterVersion}`,
        `Upgrade it with \`npm install react-router@${REQUIRED_REACT_ROUTER}\`.`
    )
}

let preServerInit
try {
    const hooks = await import(path.join(appRoot, "server/index.js"))
    preServerInit = hooks.preServerInit
    // Hooks are read by name, so ones inside `export default { ... }` never
    // run. One line: the dev output wrapper shows it under Notices.
    const ignored = ignoredDefaultHooks(hooks)
    if (ignored.length) {
        console.warn(
            `[catalyst-core] server/index.js has ${ignored.join(", ")} inside \`export default\`, which Catalyst ignores. Export each by name instead, e.g. \`export const ${ignored[0]} = ...\``
        )
    }
} catch (error) {
    // No hooks file is fine: preServerInit stays undefined. A hooks file that
    // exists but fails to import used to be skipped the same way, so the app
    // started without its preServerInit and nothing said why.
    if (fs.existsSync(path.join(appRoot, "server/index.js"))) {
        failStartup(
            `server/index.js could not be imported, so preServerInit cannot run: ${error?.message || error}`,
            "Fix the error in server/index.js or in a module it imports."
        )
    }
}
try {
    await loadEnvironmentVariables()
} catch {
    // loadEnvironmentVariables already printed an actionable message. Letting
    // this propagate would print the raw stack again as an unhandled rejection.
    process.exit(1)
}

// preServerInit is an OPTIONAL hook — an app with no server/index.js is
// valid, so PREFLIGHT-010 (missing) is deliberately not surfaced here. But
// if the app DID export something under that name and it isn't callable,
// that's a real mistake worth flagging (PREFLIGHT-011).
if (preServerInit !== undefined) {
    const preInitErr = validatePreInitServer(preServerInit)
    if (preInitErr) handleError(preInitErr)
}
await safeCallNamed("preServerInit", preServerInit)
