"use strict"

const fs = require("fs")
const path = require("path")

function isDir(dirPath) {
    return fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory()
}

function mustBeNonEmptyString(value, fieldName, sourcePath) {
    if (typeof value !== "string" || !value.trim()) {
        throw new Error(`Invalid '${fieldName}' in ${sourcePath}`)
    }

    return value.trim()
}

function readStringArray(value, fieldName, sourcePath, { required = false, nonEmpty = false } = {}) {
    if (!Array.isArray(value)) {
        if (required) {
            throw new Error(`'${fieldName}' is required and must be an array in ${sourcePath}`)
        }
        return []
    }

    const result = value.map((entry) => mustBeNonEmptyString(entry, `${fieldName}[]`, sourcePath))
    if (nonEmpty && result.length === 0) {
        throw new Error(`'${fieldName}' is required and must be non-empty in ${sourcePath}`)
    }

    return result
}

function readPlainObject(value, fieldName, sourcePath) {
    if (value == null) {
        return {}
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`'${fieldName}' must be an object in ${sourcePath}`)
    }
    return value
}

function cloneJsonValue(value, fieldName, sourcePath) {
    try {
        return JSON.parse(JSON.stringify(value))
    } catch (error) {
        throw new Error(`'${fieldName}' must be JSON-serializable in ${sourcePath}`)
    }
}

function readAppleUrlSchemes(value, fieldName, sourcePath) {
    if (value == null) {
        return []
    }
    if (!Array.isArray(value)) {
        throw new Error(`'${fieldName}' must be an array in ${sourcePath}`)
    }

    return value.map((entry, index) => {
        const entryField = `${fieldName}[${index}]`
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
            throw new Error(`'${entryField}' must be an object in ${sourcePath}`)
        }

        return {
            name:
                entry.name == null
                    ? null
                    : mustBeNonEmptyString(entry.name, `${entryField}.name`, sourcePath),
            schemes: readStringArray(entry.schemes, `${entryField}.schemes`, sourcePath, {
                required: true,
                nonEmpty: true,
            }),
        }
    })
}

function readLocalAppleDependency(entry, entryField, sourcePath) {
    const pluginDir = path.dirname(sourcePath)
    const relativePath = mustBeNonEmptyString(entry.path, `${entryField}.path`, sourcePath)
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - containment within pluginDir is enforced immediately below.
    const resolved = path.resolve(pluginDir, relativePath)
    if (resolved !== pluginDir && !resolved.startsWith(`${pluginDir}${path.sep}`)) {
        throw new Error(
            `'${entryField}.path' must stay within the plugin directory: ${relativePath} in ${sourcePath}`
        )
    }
    if (!isDir(resolved)) {
        throw new Error(`'${entryField}.path' does not exist: ${relativePath} in ${sourcePath}`)
    }
    // The lexical check above does not see symlinks: re-check containment on canonical paths so a link
    // inside the plugin cannot point the Swift package outside it, and return the canonical path.
    const realPluginDir = fs.realpathSync(pluginDir)
    const realResolved = fs.realpathSync(resolved)
    if (realResolved !== realPluginDir && !realResolved.startsWith(`${realPluginDir}${path.sep}`)) {
        throw new Error(
            `'${entryField}.path' resolves outside the plugin directory: ${relativePath} in ${sourcePath}`
        )
    }
    if (entry.from != null || entry.exact != null || entry.url != null) {
        throw new Error(
            `'${entryField}' with 'path' must not also set 'url', 'from' or 'exact' in ${sourcePath}`
        )
    }

    const products = readStringArray(entry.products, `${entryField}.products`, sourcePath, {
        required: true,
        nonEmpty: true,
    })
    if (new Set(products).size !== products.length) {
        throw new Error(`Duplicate product(s) found in '${entryField}.products' in ${sourcePath}`)
    }

    return {
        // The absolute path doubles as the identity key the composer merges dependencies on.
        url: realResolved,
        package:
            entry.package == null
                ? path.basename(realResolved)
                : mustBeNonEmptyString(entry.package, `${entryField}.package`, sourcePath),
        products,
        requirement: { type: "path", version: "local" },
    }
}

function readAppleDependencies(value, fieldName, sourcePath) {
    if (value == null) {
        return []
    }

    if (!Array.isArray(value)) {
        throw new Error(`'${fieldName}' must be an array in ${sourcePath}`)
    }

    return value.map((entry, index) => {
        const entryField = `${fieldName}[${index}]`
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
            throw new Error(`'${entryField}' must be an object in ${sourcePath}`)
        }

        // A dependency is either a remote package ({ url, from|exact }) or a Swift package shipped inside
        // the plugin itself ({ path }, relative to the plugin directory). Local packages let a plugin
        // pin a vendored copy instead of cloning a large or LFS-backed upstream repo.
        if (entry.path != null) {
            return readLocalAppleDependency(entry, entryField, sourcePath)
        }

        const url = mustBeNonEmptyString(entry.url, `${entryField}.url`, sourcePath)
        const packageIdentity =
            entry.package == null
                ? derivePackageIdentityFromUrl(url, `${entryField}.url`, sourcePath)
                : mustBeNonEmptyString(entry.package, `${entryField}.package`, sourcePath)
        const products = readStringArray(entry.products, `${entryField}.products`, sourcePath, {
            required: true,
            nonEmpty: true,
        })
        if (new Set(products).size !== products.length) {
            throw new Error(`Duplicate product(s) found in '${entryField}.products' in ${sourcePath}`)
        }

        const hasFrom = entry.from != null
        const hasExact = entry.exact != null
        if (hasFrom === hasExact) {
            throw new Error(
                `'${entryField}' must define exactly one version requirement: 'from' or 'exact' in ${sourcePath}`
            )
        }

        return {
            url,
            package: packageIdentity,
            products,
            requirement: hasFrom
                ? {
                      type: "from",
                      version: mustBeNonEmptyString(entry.from, `${entryField}.from`, sourcePath),
                  }
                : {
                      type: "exact",
                      version: mustBeNonEmptyString(entry.exact, `${entryField}.exact`, sourcePath),
                  },
        }
    })
}

function derivePackageIdentityFromUrl(url, fieldName, sourcePath) {
    const sanitizedUrl = url.replace(/\/+$/, "")
    const packageIdentity = sanitizedUrl
        .split("/")
        .pop()
        ?.replace(/\.git$/, "")

    if (!packageIdentity) {
        throw new Error(`Unable to derive package identity from '${fieldName}' in ${sourcePath}`)
    }

    return packageIdentity
}

/**
 * What the `ios` and the `mac` block of a manifest have in common. The Swift files are in the
 * folder of the same name; `"sources": "ios"` in a `mac` block compiles the ones of the iPhone app.
 */
function readAppleConfig(config, platform, pluginDir, manifestPath) {
    const sources = platform === "mac" ? (config.sources ?? "mac") : platform
    if (sources !== "mac" && sources !== "ios") {
        throw new Error(`'mac.sources' must be "mac" or "ios" in ${manifestPath}`)
    }
    return {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - pluginDir is discovered from the internal plugin root and the child directory is "ios" or "mac".
        sourceDir: path.join(pluginDir, sources),
        dependencies: readAppleDependencies(config.dependencies, `${platform}.dependencies`, manifestPath),
        className: mustBeNonEmptyString(config.className, `${platform}.className`, manifestPath),
        infoPlist: cloneJsonValue(
            readPlainObject(config.infoPlist, `${platform}.infoPlist`, manifestPath),
            `${platform}.infoPlist`,
            manifestPath
        ),
        urlSchemes: readAppleUrlSchemes(config.urlSchemes, `${platform}.urlSchemes`, manifestPath),
        entitlements: cloneJsonValue(
            readPlainObject(config.entitlements, `${platform}.entitlements`, manifestPath),
            `${platform}.entitlements`,
            manifestPath
        ),
        resources: readStringArray(config.resources, `${platform}.resources`, manifestPath),
    }
}

function parsePluginManifest(pluginDir) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - pluginDir is discovered from the internal plugin root and the filename is fixed.
    const manifestPath = path.join(pluginDir, "manifest.json")
    if (!fs.existsSync(manifestPath)) {
        return null
    }

    let manifestContent
    try {
        manifestContent = fs.readFileSync(manifestPath, "utf8")
    } catch (error) {
        throw new Error(`Failed to read plugin manifest at ${manifestPath}: ${error.message}`)
    }

    let manifest
    try {
        manifest = JSON.parse(manifestContent)
    } catch (error) {
        throw new Error(`Invalid JSON in plugin manifest ${manifestPath}: ${error.message}`)
    }

    const id = mustBeNonEmptyString(manifest.id, "id", manifestPath)
    const configKey = mustBeNonEmptyString(manifest.configKey, "configKey", manifestPath)
    const platforms = readStringArray(manifest.platforms, "platforms", manifestPath, {
        required: true,
        nonEmpty: true,
    })
    const androidConfig = platforms.includes("android") ? manifest.android : null
    const iosConfig = platforms.includes("ios") ? manifest.ios : null

    const macConfig = platforms.includes("mac") ? manifest.mac : null

    if (platforms.includes("android") && (!androidConfig || typeof androidConfig !== "object")) {
        throw new Error(`'android' config is required for plugin '${id}' in ${manifestPath}`)
    }
    if (platforms.includes("ios") && (!iosConfig || typeof iosConfig !== "object")) {
        throw new Error(`'ios' config is required for plugin '${id}' in ${manifestPath}`)
    }
    if (platforms.includes("mac") && (!macConfig || typeof macConfig !== "object")) {
        throw new Error(`'mac' config is required for plugin '${id}' in ${manifestPath}`)
    }

    return {
        pluginDir,
        manifestPath,
        id,
        configKey,
        version: mustBeNonEmptyString(manifest.version, "version", manifestPath),
        displayName: mustBeNonEmptyString(manifest.displayName, "displayName", manifestPath),
        description: mustBeNonEmptyString(manifest.description, "description", manifestPath),
        category: mustBeNonEmptyString(manifest.category, "category", manifestPath),
        platforms,
        commands: readStringArray(manifest.commands, "commands", manifestPath, {
            required: true,
            nonEmpty: true,
        }),
        android: androidConfig
            ? {
                  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - pluginDir is discovered from the internal plugin root and the child directory is fixed.
                  sourceDir: path.join(pluginDir, "android"),
                  permissions: readStringArray(
                      androidConfig.permissions,
                      "android.permissions",
                      manifestPath
                  ),
                  dependencies: readStringArray(
                      androidConfig.dependencies,
                      "android.dependencies",
                      manifestPath
                  ),
                  className: mustBeNonEmptyString(androidConfig.className, "android.className", manifestPath),
              }
            : null,
        ios: iosConfig
            ? {
                  ...readAppleConfig(iosConfig, "ios", pluginDir, manifestPath),
                  querySchemes: readStringArray(iosConfig.querySchemes, "ios.querySchemes", manifestPath),
              }
            : null,
        mac: macConfig ? readAppleConfig(macConfig, "mac", pluginDir, manifestPath) : null,
    }
}

function discoverInternalPlugins(corePluginsRoot, log = () => {}) {
    if (!corePluginsRoot || !isDir(corePluginsRoot)) {
        log(`No internal plugin directory found at ${corePluginsRoot || "<empty>"}`, "info")
        return []
    }

    const plugins = []
    const entries = fs
        .readdirSync(corePluginsRoot, { withFileTypes: true })
        .sort((left, right) => left.name.localeCompare(right.name))

    for (const entry of entries) {
        if (!entry.isDirectory()) {
            continue
        }

        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - entry.name comes from readdirSync under the internal plugin root.
        const pluginDir = path.join(corePluginsRoot, entry.name)
        const parsed = parsePluginManifest(pluginDir)
        if (parsed) {
            plugins.push(parsed)
        }
    }

    return plugins
}

function resolveInternalPluginsRoot(packageRoot) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - These are fixed package-internal directories.
    const distPluginsPath = path.join(packageRoot, "dist", "native", "internal-plugins")
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - These are fixed package-internal directories.
    const srcPluginsPath = path.join(packageRoot, "src", "native", "internal-plugins")

    return fs.existsSync(distPluginsPath) ? distPluginsPath : srcPluginsPath
}

function resolvePluginConfig(WEBVIEW_CONFIG) {
    const pluginConfig = {}

    if (WEBVIEW_CONFIG.plugins != null) {
        if (typeof WEBVIEW_CONFIG.plugins !== "object" || Array.isArray(WEBVIEW_CONFIG.plugins)) {
            throw new Error("'WEBVIEW_CONFIG.plugins' must be an object with boolean values")
        }

        for (const [key, value] of Object.entries(WEBVIEW_CONFIG.plugins)) {
            if (typeof value !== "boolean") {
                throw new Error(`'WEBVIEW_CONFIG.plugins.${key}' must be boolean`)
            }
            pluginConfig[key] = value
        }
    }

    return pluginConfig
}

/**
 * catalyst-ai ships its native iOS module as a plugin (plugins/ai in the npm package). It is
 * composed only when the app opts in with WEBVIEW_CONFIG.ai.enabled, mirroring Android's
 * syncAIPackageIfEnabled. Returns the extra plugin roots plus the toggle to merge into the
 * plugin config; when the package is missing it warns and leaves the build untouched.
 */
function resolveAIPluginSource(WEBVIEW_CONFIG, projectRoot, log = () => {}) {
    if (WEBVIEW_CONFIG?.ai?.enabled !== true) {
        return { roots: [], toggles: {} }
    }

    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - fixed package-relative path under the app's node_modules.
    const aiPluginsRoot = path.join(projectRoot, "node_modules", "catalyst-ai", "plugins")
    if (!isDir(aiPluginsRoot)) {
        log(
            "ai.enabled=true but catalyst-ai not found in node_modules — skipping native AI plugin",
            "warning"
        )
        return { roots: [], toggles: {} }
    }

    return { roots: [aiPluginsRoot], toggles: { ai: true } }
}

module.exports = {
    resolveAIPluginSource,
    discoverInternalPlugins,
    parsePluginManifest,
    resolvePluginConfig,
    resolveInternalPluginsRoot,
}
