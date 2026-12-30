import AppKit
import CatalystCoreLogic

/// One window with the page in it. Closing the window keeps the app and its page; the Dock icon brings it back.
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var window: NSWindow?
    private var page: PageController?
    private var link: URL?

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let url = URL(string: ConfigConstants.url + startPath) else {
            NSApp.terminate(nil)
            return
        }
        let page = PageController(startURL: url)
        let window = makeWindow()
        self.page = page
        self.window = window
        NSApp.mainMenu = MainMenu.make(page: page)
        page.attach(to: window)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate()
        page.load(link)
        link = nil
    }

    /// A link in one of mac.urlSchemes. The one that starts the app comes before the window is there.
    func application(_ application: NSApplication, open urls: [URL]) {
        // A plugin can have schemes too, such as the way back from a sign-in. Those are not pages.
        guard let url = urls.last(where: { MacConfig.urlSchemes.contains($0.scheme?.lowercased() ?? "") }) else { return }
        if let page { page.open(url) } else { link = url }
    }

    // MARK: - Push

    func application(_ application: NSApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        page?.bridge.notifications.registered(.success(deviceToken))
    }

    func application(_ application: NSApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        page?.bridge.notifications.registered(.failure(error))
    }

    func application(_ application: NSApplication, didReceiveRemoteNotification userInfo: [String: Any]) {
        page?.bridge.notifications.received(userInfo)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { window?.makeKeyAndOrderFront(nil) }
        return true
    }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    private var startPath: String {
        let path = ConfigConstants.initial_url
        return path.isEmpty || path.hasPrefix("/") ? path : "/\(path)"
    }

    private func makeWindow() -> NSWindow {
        var style: NSWindow.StyleMask = [.titled, .closable, .miniaturizable, .resizable]
        if MacConfig.titleBarOverlay { style.insert(.fullSizeContentView) }
        let window = NSWindow(
            contentRect: NSRect(origin: .zero, size: MacConfig.windowSize),
            styleMask: style,
            backing: .buffered,
            defer: false
        )
        window.title = MacConfig.appName
        window.contentMinSize = MacConfig.windowMinSize
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.collectionBehavior.insert(.fullScreenPrimary)
        if MacConfig.titleBarOverlay {
            window.titleVisibility = .hidden
            window.titlebarAppearsTransparent = true
        }
        // The first launch is centred; after that macOS keeps the size and place the person chose.
        if !window.setFrameUsingName("main") { window.center() }
        window.setFrameAutosaveName("main")
        return window
    }
}
