// Decides the state management template from the command-line options, so the
// prompt is asked only when nothing on the command line answers it.
const { createError } = require("./errors.cjs")

const STATE_MANAGEMENT_OPTIONS = ["none", "redux", "rtk"]

/**
 * -s wins; -y without -s means "none"; otherwise null, which means ask.
 * A bare -s (commander gives `true`) or an unknown value throws CCA-004.
 *
 * @param {{ stateManagement?: string | boolean, yes?: string | boolean }} [cmd]
 * @returns {"none" | "redux" | "rtk" | null}
 */
function resolveStateManagement({ stateManagement, yes } = {}) {
    if (stateManagement === undefined) return yes ? "none" : null
    const value = typeof stateManagement === "string" ? stateManagement.toLowerCase() : ""
    if (!STATE_MANAGEMENT_OPTIONS.includes(value)) {
        const given = typeof stateManagement === "string" ? `"${stateManagement}"` : "no value"
        throw createError("CCA-004", {
            details: `--state-management was given ${given}. It must be "rtk", "redux", or "none".`,
            suggestedAction: "Pass -s rtk, -s redux, or -s none, or leave it out to be asked.",
        })
    }
    return /** @type {"none" | "redux" | "rtk"} */ (value)
}

module.exports = { resolveStateManagement }
