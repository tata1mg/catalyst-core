"use strict"

const fs = require("fs")
const path = require("path")
const { discoverInternalPlugins } = require("./internalPluginUtils.js")

// Both Apple shells: a plugin's `ios` and `mac` blocks have the same keys, and what is made of
// them differs only in the block that is read and in where the files go.
const LABELS = { ios: "iOS", mac: "Mac" }

function isDir(dirPath) {
    return fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory()
}

function ensureDir(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true })
    }
}

function sanitizeForPath(value) {
    return value.replace(/[^a-zA-Z0-9_-]/g, "_")
}

function mustBeNonEmptyString(value, fieldName, sourcePath) {
    if (typeof value !== "string" || !value.trim()) {
        throw new Error(`Invalid '${fieldName}' in ${sourcePath}`)
    }
    return value.trim()
}

function asUniqueSorted(values) {
    return [...new Set(values)].sort()
}

function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value)
}

function deepEqual(left, right) {
    return JSON.stringify(left) === JSON.stringify(right)
}

function mergeStructuredValues(existing, incoming, fieldName, platform) {
    if (existing === undefined) {
        return JSON.parse(JSON.stringify(incoming))
    }

    if (Array.isArray(existing) && Array.isArray(incoming)) {
        const merged = []
        const seen = new Set()
        for (const value of [...existing, ...incoming]) {
            const key = JSON.stringify(value)
            if (seen.has(key)) {
                continue
            }
            seen.add(key)
            merged.push(value)
        }
        return merged
    }

    if (isPlainObject(existing) && isPlainObject(incoming)) {
        const merged = { ...existing }
        for (const [key, value] of Object.entries(incoming)) {
            merged[key] = mergeStructuredValues(merged[key], value, `${fieldName}.${key}`, platform)
        }
        return merged
    }

    if (deepEqual(existing, incoming)) {
        return existing
    }

    throw new Error(
        `Conflicting values for '${fieldName}' while composing selected ${LABELS[platform]} plugins`
    )
}

function dependencyKey(dependency) {
    return dependency.url
}

function requirementKey(dependency) {
    return `${dependency.requirement.type}:${dependency.requirement.version}`
}

function packageKey(dependency) {
    return dependency.package
}

function resolveManifestPath(pluginDir, relativePath, fieldName) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - Containment and realpath checks are enforced immediately below.
    const resolvedPath = path.resolve(pluginDir, relativePath)
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - pluginDir comes from the internal plugin root.
    const normalizedPluginDir = fs.realpathSync(path.resolve(pluginDir))
    if (
        resolvedPath !== normalizedPluginDir &&
        !resolvedPath.startsWith(`${normalizedPluginDir}${path.sep}`)
    ) {
        throw new Error(`'${fieldName}' must stay within plugin directory: ${relativePath}`)
    }

    if (!fs.existsSync(resolvedPath)) {
        return resolvedPath
    }

    const realResolvedPath = fs.realpathSync(resolvedPath)
    if (
        realResolvedPath !== normalizedPluginDir &&
        !realResolvedPath.startsWith(`${normalizedPluginDir}${path.sep}`)
    ) {
        throw new Error(`'${fieldName}' resolves outside plugin directory: ${relativePath}`)
    }

    return realResolvedPath
}

function parsePluginToggleConfig(pluginConfig) {
    if (pluginConfig == null) {
        return {}
    }

    if (typeof pluginConfig !== "object" || Array.isArray(pluginConfig)) {
        throw new Error("'WEBVIEW_CONFIG.plugins' must be an object with boolean values")
    }

    const toggles = {}
    for (const [key, value] of Object.entries(pluginConfig)) {
        const normalizedKey = mustBeNonEmptyString(key, "plugins.<key>", "WEBVIEW_CONFIG")
        if (typeof value !== "boolean") {
            throw new Error(`'WEBVIEW_CONFIG.plugins.${normalizedKey}' must be boolean`)
        }
        toggles[normalizedKey] = value
    }

    return toggles
}

function selectPluginsByConfig(plugins, pluginConfig, log) {
    const toggles = parsePluginToggleConfig(pluginConfig)
    const matchedKeys = new Set()
    const enabled = []

    for (const plugin of plugins) {
        const selectorKeys = plugin.configKey ? [plugin.configKey, plugin.id] : [plugin.id]
        const matches = []

        for (const key of selectorKeys) {
            if (Object.prototype.hasOwnProperty.call(toggles, key)) {
                matches.push({ key, value: toggles[key] })
                matchedKeys.add(key)
            }
        }

        const uniqueValues = [...new Set(matches.map((entry) => entry.value))]
        if (uniqueValues.length > 1) {
            throw new Error(
                `Conflicting toggle values for plugin '${plugin.id}' across keys: ${matches
                    .map((entry) => `${entry.key}=${entry.value}`)
                    .join(", ")}`
            )
        }

        const isEnabled = matches.length === 0 ? false : matches[0].value
        if (isEnabled) {
            enabled.push(plugin)
        } else {
            log(`Plugin disabled by config: ${plugin.id}`, "info")
        }
    }

    const unknownKeys = Object.keys(toggles).filter((key) => !matchedKeys.has(key))
    if (unknownKeys.length > 0) {
        throw new Error(`Unknown plugin toggle key(s) in WEBVIEW_CONFIG.plugins: ${unknownKeys.join(", ")}`)
    }

    return enabled
}

function validatePlugins(plugins, platform) {
    const label = LABELS[platform]
    const pluginIds = new Set()
    const configKeys = new Set()
    const selectorKeys = new Map()
    const dependencies = new Map()

    for (const plugin of plugins) {
        if (pluginIds.has(plugin.id)) {
            throw new Error(`Duplicate plugin id detected: ${plugin.id}`)
        }
        pluginIds.add(plugin.id)

        if (plugin.configKey) {
            if (configKeys.has(plugin.configKey)) {
                throw new Error(`Duplicate configKey detected: ${plugin.configKey}`)
            }
            configKeys.add(plugin.configKey)
        }

        for (const [field, selector] of [
            ["id", plugin.id],
            ["configKey", plugin.configKey],
        ]) {
            if (!selector) {
                continue
            }
            const existing = selectorKeys.get(selector)
            if (existing && existing.pluginId !== plugin.id) {
                throw new Error(
                    `Plugin selector collision for '${selector}': '${existing.pluginId}' (${existing.field}) conflicts with '${plugin.id}' (${field})`
                )
            }
            selectorKeys.set(selector, { pluginId: plugin.id, field })
        }

        if (new Set(plugin.commands).size !== plugin.commands.length) {
            throw new Error(`Duplicate command(s) detected within plugin '${plugin.id}'`)
        }

        if (Object.prototype.hasOwnProperty.call(plugin[platform]?.infoPlist || {}, "CFBundleURLTypes")) {
            throw new Error(
                `Plugin '${plugin.id}' must use '${platform}.urlSchemes' instead of '${platform}.infoPlist.CFBundleURLTypes'`
            )
        }

        if (
            platform === "ios" &&
            Object.prototype.hasOwnProperty.call(plugin.ios?.infoPlist || {}, "LSApplicationQueriesSchemes")
        ) {
            throw new Error(
                `Plugin '${plugin.id}' must use 'ios.querySchemes' instead of 'ios.infoPlist.LSApplicationQueriesSchemes'`
            )
        }

        for (const dependency of plugin[platform]?.dependencies || []) {
            const existing = dependencies.get(dependencyKey(dependency))
            if (existing && requirementKey(existing.dependency) !== requirementKey(dependency)) {
                throw new Error(
                    `${label} dependency version conflict for '${dependency.url}': '${existing.dependency.requirement.type}:${existing.dependency.requirement.version}' in '${existing.pluginId}', '${dependency.requirement.type}:${dependency.requirement.version}' in '${plugin.id}'`
                )
            }
            if (existing && packageKey(existing.dependency) !== packageKey(dependency)) {
                throw new Error(
                    `${label} dependency package identity conflict for '${dependency.url}': '${existing.dependency.package}' in '${existing.pluginId}', '${dependency.package}' in '${plugin.id}'`
                )
            }
            if (!existing) {
                dependencies.set(dependencyKey(dependency), { dependency, pluginId: plugin.id })
            }
        }

        for (const resourcePath of plugin[platform]?.resources || []) {
            const resolvedPath = resolveManifestPath(
                plugin.pluginDir,
                resourcePath,
                `${platform}.resources for '${plugin.id}'`
            )
            if (!fs.existsSync(resolvedPath)) {
                throw new Error(`${label} resource path not found for plugin '${plugin.id}': ${resourcePath}`)
            }
        }
    }
}

function selectPluginsForPlatform(plugins, platform, log) {
    const selected = []

    for (const plugin of plugins) {
        if (plugin.platforms.includes(platform)) {
            selected.push(plugin)
            continue
        }
        log(`Plugin enabled but not supported on ${platform}: ${plugin.id}`, "info")
    }

    return selected
}

function walkFiles(rootDir, predicate, results = []) {
    if (!isDir(rootDir)) {
        return results
    }

    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - entry.name comes from readdirSync within the walked root.
        const fullPath = path.join(rootDir, entry.name)
        if (entry.isDirectory()) {
            walkFiles(fullPath, predicate, results)
            continue
        }
        if (predicate(entry.name, fullPath)) {
            results.push(fullPath)
        }
    }

    return results
}

function resolvePluginClassSourcePath({ className: declared, sourceDir }) {
    const className = declared.split(".").pop()
    const candidateName = `${className}.swift`
    const candidates = walkFiles(sourceDir, (name) => name === candidateName)
    return candidates[0] || null
}

function validateSelectedPluginSources(plugins, platform) {
    const label = LABELS[platform]
    for (const plugin of plugins) {
        if (!plugin[platform]) {
            throw new Error(`${label} config missing for selected plugin '${plugin.id}'`)
        }
        if (!isDir(plugin[platform].sourceDir)) {
            throw new Error(`${label} source directory missing for selected plugin '${plugin.id}'`)
        }

        const codeFiles = walkFiles(plugin[platform].sourceDir, (name) => name.endsWith(".swift"))
        if (codeFiles.length === 0) {
            throw new Error(`No ${label} source files found for selected plugin '${plugin.id}'`)
        }

        if (!resolvePluginClassSourcePath(plugin[platform])) {
            throw new Error(
                `Declared class '${plugin[platform].className}' for selected plugin '${plugin.id}' was not found under ${plugin[platform].sourceDir}`
            )
        }
    }
}

function collectDependencies(plugins, platform) {
    const label = LABELS[platform]
    const dependenciesByUrl = new Map()

    for (const plugin of plugins) {
        for (const dependency of plugin[platform]?.dependencies || []) {
            const existing = dependenciesByUrl.get(dependency.url)
            if (!existing) {
                dependenciesByUrl.set(dependency.url, {
                    url: dependency.url,
                    package: dependency.package,
                    requirement: dependency.requirement,
                    products: [...dependency.products],
                })
                continue
            }

            if (requirementKey(existing) !== requirementKey(dependency)) {
                throw new Error(
                    `${label} dependency version conflict for '${dependency.url}' while composing selected plugins`
                )
            }
            if (packageKey(existing) !== packageKey(dependency)) {
                throw new Error(
                    `${label} dependency package identity conflict for '${dependency.url}' while composing selected plugins`
                )
            }

            existing.products = asUniqueSorted([...existing.products, ...dependency.products])
        }
    }

    return [...dependenciesByUrl.values()].sort((left, right) => left.url.localeCompare(right.url))
}

function normalizeResourceRelativePath(plugin, absolutePath) {
    const relativePath = path.relative(plugin.pluginDir, absolutePath)
    // A mac block may name the resources of the iPhone app.
    for (const folder of ["ios", "mac"]) {
        for (const prefix of [`${folder}${path.sep}resources${path.sep}`, `${folder}${path.sep}`]) {
            if (relativePath.startsWith(prefix)) return relativePath.slice(prefix.length)
        }
    }
    return relativePath
}

function validateBundleRelativePath(pluginId, bundleRelativePath) {
    const normalizedPath = path.posix.normalize(bundleRelativePath)
    const expectedPrefix = `PluginResources/${sanitizeForPath(pluginId)}`

    if (
        path.posix.isAbsolute(normalizedPath) ||
        normalizedPath === ".." ||
        normalizedPath.startsWith("../")
    ) {
        throw new Error(`Invalid bundled resource path for plugin '${pluginId}': ${bundleRelativePath}`)
    }

    if (normalizedPath !== expectedPrefix && !normalizedPath.startsWith(`${expectedPrefix}/`)) {
        throw new Error(
            `Bundled resource path escaped managed directory for plugin '${pluginId}': ${bundleRelativePath}`
        )
    }

    return normalizedPath
}

function collectResources(plugins, platform) {
    const resources = []

    for (const plugin of plugins) {
        for (const resourcePath of plugin[platform]?.resources || []) {
            const resolvedPath = resolveManifestPath(
                plugin.pluginDir,
                resourcePath,
                `${platform}.resources for '${plugin.id}'`
            )
            const entries = fs.statSync(resolvedPath).isDirectory()
                ? walkFiles(resolvedPath, () => true)
                : [resolvedPath]

            for (const entryPath of entries) {
                const normalizedRelativePath = normalizeResourceRelativePath(plugin, entryPath)
                const candidateBundleRelativePath = path
                    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - The resulting path is checked by validateBundleRelativePath below.
                    .join("PluginResources", sanitizeForPath(plugin.id), normalizedRelativePath)
                    .split(path.sep)
                    .join("/")
                const bundleRelativePath = validateBundleRelativePath(plugin.id, candidateBundleRelativePath)

                resources.push({
                    pluginId: plugin.id,
                    sourcePath: entryPath,
                    bundleRelativePath,
                })
            }
        }
    }

    return resources.sort((left, right) => left.bundleRelativePath.localeCompare(right.bundleRelativePath))
}

function collectInfoPlist(plugins, platform) {
    let infoPlist = {}
    for (const plugin of plugins) {
        infoPlist = mergeStructuredValues(
            infoPlist,
            plugin[platform]?.infoPlist || {},
            `${platform}.infoPlist for '${plugin.id}'`,
            platform
        )
    }
    return infoPlist
}

function collectEntitlements(plugins, platform) {
    let entitlements = {}
    for (const plugin of plugins) {
        entitlements = mergeStructuredValues(
            entitlements,
            plugin[platform]?.entitlements || {},
            `${platform}.entitlements for '${plugin.id}'`,
            platform
        )
    }
    return entitlements
}

function collectUrlSchemes(plugins, platform) {
    const entries = []
    for (const plugin of plugins) {
        for (const entry of plugin[platform]?.urlSchemes || []) {
            entries.push({
                name: entry.name || plugin.id,
                schemes: asUniqueSorted(entry.schemes),
            })
        }
    }
    return entries
}

function collectIosQuerySchemes(plugins) {
    return asUniqueSorted(plugins.flatMap((plugin) => plugin.ios?.querySchemes || []))
}

function copyPluginSources(plugins, platform, projectPath, log) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - The destination path components are fixed.
    const internalRoot = path.join(projectPath, "Sources", "Core", "Plugins", "Internal")
    fs.rmSync(internalRoot, { recursive: true, force: true })
    ensureDir(internalRoot)

    let copiedCount = 0
    for (const plugin of plugins) {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - plugin.id is sanitized before being used as a path component.
        const pluginOutputDir = path.join(internalRoot, sanitizeForPath(plugin.id))
        const codeFiles = walkFiles(plugin[platform].sourceDir, (name) => name.endsWith(".swift"))

        for (const sourcePath of codeFiles) {
            // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - sourcePath is produced by walking plugin[platform].sourceDir.
            const targetPath = path.join(
                pluginOutputDir,
                path.relative(plugin[platform].sourceDir, sourcePath)
            )
            ensureDir(path.dirname(targetPath))
            fs.copyFileSync(sourcePath, targetPath)
            copiedCount++
        }
    }

    log(`Copied ${copiedCount} ${LABELS[platform]} plugin source file(s)`, "info")
}

function formatSwiftDictionary(entries, emptyLiteral = "[:]") {
    return entries.length === 0 ? emptyLiteral : `[\n${entries.join(",\n")}\n    ]`
}

function generatePluginRegistryFiles(plugins, platform, projectPath) {
    const pluginFactories = {}
    const pluginToCommands = {}

    for (const plugin of plugins) {
        pluginFactories[plugin.id] = plugin[platform].className
        pluginToCommands[plugin.id] = asUniqueSorted(plugin.commands)
    }

    const factoryEntries = Object.keys(pluginFactories)
        .sort()
        .map((pluginId) => `        ${JSON.stringify(pluginId)}: { ${pluginFactories[pluginId]}() }`)

    const commandEntries = Object.keys(pluginToCommands)
        .sort()
        .map((pluginId) => {
            const commands = pluginToCommands[pluginId]
            const commandSet = commands.length
                ? `Set([${commands.map((value) => JSON.stringify(value)).join(", ")}])`
                : "[]"
            return `        ${JSON.stringify(pluginId)}: ${commandSet}`
        })

    const indexContent = `import Foundation

enum GeneratedPluginIndex {
    static let pluginFactories: [String: () -> CatalystPlugin] = ${formatSwiftDictionary(factoryEntries)}
    static let pluginToCommands: [String: Set<String>] = ${formatSwiftDictionary(commandEntries)}
}
`

    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - The destination path components are fixed.
    const pluginsDir = path.join(projectPath, "Sources", "Core", "Plugins")
    ensureDir(pluginsDir)
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - The generated filename is fixed.
    fs.writeFileSync(path.join(pluginsDir, "GeneratedPluginIndex.swift"), indexContent)
}

/** The composition both platforms share: validate, select, copy the sources and write the registry. */
function composePlugins(
    platform,
    { corePluginsRoot, externalPluginRoots = [], projectPath, pluginConfig, log }
) {
    // externalPluginRoots: plugin directories shipped by npm packages (e.g. catalyst-ai's
    // plugins/ai), same manifest format as the internal plugins. They flow through the same
    // validation/toggle/dependency/entitlement path, so a clash with an internal plugin id fails loudly.
    const discovered = [
        ...discoverInternalPlugins(corePluginsRoot, log),
        ...externalPluginRoots.flatMap((root) => discoverInternalPlugins(root, log)),
    ]
    validatePlugins(discovered, platform)
    const enabled = selectPluginsByConfig(discovered, pluginConfig, log)
    const selected = selectPluginsForPlatform(enabled, platform, log)
    validateSelectedPluginSources(selected, platform)
    const parts = {
        dependencies: collectDependencies(selected, platform),
        infoPlist: collectInfoPlist(selected, platform),
        urlSchemes: collectUrlSchemes(selected, platform),
        entitlements: collectEntitlements(selected, platform),
        resources: collectResources(selected, platform),
    }
    copyPluginSources(selected, platform, projectPath, log)
    generatePluginRegistryFiles(selected, platform, projectPath)

    log(`Plugin composition complete (${selected.length} enabled ${LABELS[platform]} plugin(s))`, "success")
    return {
        selected,
        unsupported: enabled.filter((plugin) => !selected.includes(plugin)),
        pluginCount: selected.length,
        commandCount: selected.reduce((total, plugin) => total + plugin.commands.length, 0),
        ...parts,
    }
}

function composeIosPlugins({ iosProjectPath, ...options }) {
    const {
        selected,
        dependencies,
        pluginCount,
        commandCount,
        infoPlist,
        urlSchemes,
        entitlements,
        resources,
    } = composePlugins("ios", { ...options, projectPath: iosProjectPath })
    return {
        pluginCount,
        commandCount,
        iosDependencies: dependencies,
        infoPlist,
        urlSchemes,
        querySchemes: collectIosQuerySchemes(selected),
        entitlements,
        resources,
    }
}

/**
 * The plugins of a Mac app. `unsupported` names the enabled ones without a `mac` block.
 * `projectPath` receives the same tree as an iOS project: Sources/Core/Plugins.
 */
function composeMacPlugins(options) {
    const { dependencies, infoPlist, urlSchemes, entitlements, resources, unsupported } = composePlugins(
        "mac",
        options
    )
    return {
        dependencies,
        infoPlist,
        urlSchemes,
        entitlements,
        resources,
        unsupported: unsupported.map((plugin) => plugin.id),
    }
}

module.exports = { composeIosPlugins, composeMacPlugins }
