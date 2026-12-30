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

function packageRequirementKey(dependency) {
    return `${dependency.requirement.type}:${dependency.requirement.version}`
}

/** Add a dependency to `map`, by url: one version of a package, with the products of everyone who needs it. */
function mergePackageDependency(map, dependency, sourceLabel, platform = "iOS") {
    const existing = map.get(dependency.url)
    if (!existing) {
        map.set(dependency.url, {
            url: dependency.url,
            package: dependency.package,
            requirement: dependency.requirement,
            products: [...new Set(dependency.products)],
        })
        return
    }
    if (packageRequirementKey(existing) !== packageRequirementKey(dependency)) {
        throw new Error(
            `${platform} package dependency conflict for '${dependency.url}' while processing ${sourceLabel}: '${existing.requirement.type}:${existing.requirement.version}' vs '${dependency.requirement.type}:${dependency.requirement.version}'`
        )
    }
    if (existing.package !== dependency.package) {
        throw new Error(
            `${platform} package identity conflict for '${dependency.url}' while processing ${sourceLabel}: '${existing.package}' vs '${dependency.package}'`
        )
    }
    existing.products = [...new Set([...existing.products, ...dependency.products])].sort()
}

/** Firebase Messaging, for push. One version for the iOS and the Mac app. */
const FIREBASE_MESSAGING = {
    url: "https://github.com/firebase/firebase-ios-sdk",
    package: "firebase-ios-sdk",
    requirement: { type: "from", version: "12.3.0" },
    products: ["FirebaseCore", "FirebaseMessaging"],
}

module.exports = {
    FIREBASE_MESSAGING,
    formatSwiftPackageEntries,
    formatSwiftProductEntries,
    mergePackageDependency,
}
