import { ERROR_CODES, getDefinition } from "../errors/registry.js"

export function bundleCodeFor(kind) {
    switch (kind) {
        case "missing-export":
            return ERROR_CODES.BUNDLE_MISSING_EXPORT
        case "unresolved-import":
            return ERROR_CODES.BUNDLE_UNRESOLVED_IMPORT
        case "syntax":
            return ERROR_CODES.BUNDLE_SYNTAX_ERROR
        case "plugin":
            return ERROR_CODES.BUNDLE_PLUGIN_ERROR
        default:
            return ERROR_CODES.BUNDLE_UPSTREAM_ERROR
    }
}

/** The registry owns the action. Add the package name only for a bare npm specifier. */
export function bundleActionFor(code, specifier, aliases = {}) {
    const { suggestedAction } = getDefinition(code)
    if (code !== ERROR_CODES.BUNDLE_UNRESOLVED_IMPORT || !specifier) return suggestedAction
    if (Object.keys(aliases).some((alias) => specifier === alias || specifier.startsWith(`${alias}/`))) {
        return suggestedAction
    }
    const pkg = /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?=\/|$)/.exec(specifier)?.[0]
    return pkg ? `${suggestedAction} For a missing npm package, run npm install ${pkg}.` : suggestedAction
}
