// swift-tools-version: 5.9
// Test harness only, like catalyst-ai's: the iOS build composes ios/*.swift into the app (see manifest.json).
// This compiles ios/Support so it can be tested with `swift test`, without a simulator.
import PackageDescription

let package = Package(
    name: "CatalystContactsSupport",
    platforms: [.iOS(.v17), .macOS(.v13)],
    targets: [
        .target(name: "ContactsSupport", path: "ios/Support"),
        .testTarget(
            name: "ContactsSupportTests",
            dependencies: ["ContactsSupport"],
            path: "Tests/ContactsSupportTests"
        ),
    ]
)
