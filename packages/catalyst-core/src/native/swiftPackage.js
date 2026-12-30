"use strict"

// Plugin dependencies as lines of a Package.swift, for the iOS and the Mac project.

function formatSwiftPackageRequirement(dependency) {
    if (dependency.requirement.type === "from") return `from: "${dependency.requirement.version}"`
    if (dependency.requirement.type === "exact") return `exact: "${dependency.requirement.version}"`
    throw new Error(`Unsupported Swift package requirement type: ${dependency.requirement.type}`)
}

function formatSwiftPackageEntries(dependencies) {
    return dependencies.map((d) =>
        // Local packages (requirement.type "path") are addressed by directory, not URL + version.
        d.requirement.type === "path"
            ? `        .package(path: ${JSON.stringify(d.url)})`
            : `        .package(url: "${d.url}", ${formatSwiftPackageRequirement(d)})`
    )
}

function formatSwiftProductEntries(dependencies) {
    return dependencies.flatMap((d) =>
        d.products.map((p) => `                .product(name: "${p}", package: "${d.package}")`)
    )
}

module.exports = { formatSwiftPackageEntries, formatSwiftProductEntries }
