import AppKit

let appDelegate = MainActor.assumeIsolated { AppDelegate() }
MainActor.assumeIsolated {
    NSApplication.shared.delegate = appDelegate
    NSApplication.shared.setActivationPolicy(.regular)
    NSApplication.shared.run()
}
