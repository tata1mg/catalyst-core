// swift-tools-version: 5.9
// The Mac app's shell: AppKit, WKWebView and the bridge.
//
// It does not build where it is. buildMac/project.js copies it into the app's
// .catalyst/mac folder together with what it shares with the iOS shell:
// CoreLogic/ (the UIKit-free package) and the files listed in SHARED_SOURCES,
// which land in Sources/MacShell/Shared.
import PackageDescription

let package = Package(
    name: "MacShell",
    platforms: [.macOS(.v14)],
    dependencies: [.package(path: "CoreLogic")],
    targets: [
        .executableTarget(
            name: "MacShell",
            dependencies: [.product(name: "CatalystCoreLogic", package: "CoreLogic")],
            path: "Sources/MacShell"
        )
    ]
)
