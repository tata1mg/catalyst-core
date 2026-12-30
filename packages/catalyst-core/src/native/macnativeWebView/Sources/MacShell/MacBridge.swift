import AppKit
import AVFoundation
import CatalystCoreLogic
import WebKit

/// The bridge of the Mac app: the message handler, the callbacks and the command names of the iOS shell, for the
/// commands a Mac answers. The page learns the list before it runs (CatalystShell.commands), so a hook whose command is
/// missing uses its browser version, and a direct call fails at once instead of waiting for an answer.
@MainActor
final class MacBridge: NSObject {
    static let commands = [
        "getDeviceInfo", "getNetworkStatus", "getSafeArea", "openInBrowser",
        "requestMicrophonePermission", "requestCameraPermission",
        "getSpeechRecognitionSupport", "startSpeechRecognition", "stopSpeechRecognition",
        "requestNotificationPermission", "checkNotificationPermissionStatus",
        "scheduleLocalNotification", "cancelLocalNotification", "updateBadgeCount",
    ]

    private let appURL: URL
    private weak var window: NSWindow?
    private weak var webView: WKWebView?
    private var page: BridgeJavaScriptInterface?
    private var speech: SpeechRecognitionManager?
    private var watchesNetwork = false
    private lazy var notifications = MacNotifications { [weak self] event, data in
        self?.page?.sendJSONCallback(eventName: event, data: data)
    }

    init(appURL: URL) {
        self.appURL = appURL
    }

    func register(in controller: WKUserContentController) {
        controller.add(WeakScriptMessageHandler(delegate: self), name: "NativeBridge")
        controller.addUserScript(WKUserScript(
            source: ShellCapabilities.scriptSource(platform: CatalystConstants.platform, commands: Self.commands),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
    }

    func connect(to webView: WKWebView) {
        self.webView = webView
        page = BridgeJavaScriptInterface(webView: webView)
        if ConfigConstants.Notifications.enabled { notifications.start { [weak self] in self?.window?.makeKeyAndOrderFront(nil) } }
    }

    // MARK: - The page

    private func isTrusted(_ url: URL?) -> Bool {
        PluginBridgeOriginPolicy.isAllowed(
            isMainFrame: true,
            sourceURL: url,
            trustedURL: appURL,
            allowedUrlRules: ConfigConstants.allowedUrls
        )
    }

    /// Another page is in the window: what the last one was listening to is not for it.
    func pageChanged() {
        speech?.cleanup()
        speech = nil
        sendTitleBar()
    }

    // MARK: - Title bar

    /// What the title bar covers of the page. Zero in full screen and with a standard title bar.
    var safeArea: [String: Int] {
        var top = 0
        if MacConfig.titleBarOverlay, let window, !window.styleMask.contains(.fullScreen) {
            top = Int(window.frame.height - window.contentLayoutRect.height)
        }
        return ["top": top, "right": 0, "bottom": 0, "left": 0]
    }

    func watchTitleBar(of window: NSWindow) {
        self.window = window
        guard MacConfig.titleBarOverlay else { return }
        for name in [NSWindow.didEnterFullScreenNotification, NSWindow.didExitFullScreenNotification] {
            NotificationCenter.default.addObserver(forName: name, object: window, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self else { return }
                    self.sendTitleBar()
                    self.page?.sendJSONCallback(eventName: "ON_SAFE_AREA_INSETS_UPDATED", data: self.safeArea)
                }
            }
        }
    }

    /// Two CSS variables for a page drawn under the title bar.
    private func sendTitleBar() {
        guard MacConfig.titleBarOverlay, let window else { return }
        let height = safeArea["top"] ?? 0
        let buttons = height == 0 ? 0 : Int(window.standardWindowButton(.zoomButton).map { $0.convert($0.bounds, to: nil).maxX + 12 } ?? 0)
        page?.evaluateJavaScript(TitleBar.script(height: height, buttons: buttons))
    }
}

// MARK: - Commands

extension MacBridge: WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        // Only the app's own page drives native code: not a frame in it, and not a website it was taken to.
        guard message.frameInfo.isMainFrame, isTrusted(message.frameInfo.securityOrigin.url),
              let body = message.body as? [String: Any], let command = body["command"] as? String else { return }
        run(command, data: body["data"])
    }

    // One flat switch over every command, as in the iOS bridge.
    // swiftlint:disable:next cyclomatic_complexity
    private func run(_ command: String, data: Any?) {
        let text = (data as? String).flatMap { $0.isEmpty ? nil : $0 }
        switch command {
        case "getDeviceInfo": page?.sendJSONCallback(eventName: "ON_DEVICE_INFO_SUCCESS", data: deviceInfo())
        case "getNetworkStatus": sendNetworkStatus()
        case "getSafeArea": page?.sendJSONCallback(eventName: "ON_SAFE_AREA_INSETS_UPDATED", data: safeArea)
        case "openInBrowser": openInBrowser(text)
        case "requestMicrophonePermission":
            MicrophonePermission.request { [weak self] granted in
                self?.page?.sendStringCallback(
                    eventName: "MICROPHONE_PERMISSION_STATUS",
                    data: MediaPermissionPolicy.statusString(granted: granted)
                )
            }
        case "requestCameraPermission": requestCamera()
        case "getSpeechRecognitionSupport": speechManager().getSupport(language: SpeechRecognitionPolicy.parseLanguage(text))
        case "startSpeechRecognition": speechManager().start(language: SpeechRecognitionPolicy.parseLanguage(text))
        case "stopSpeechRecognition": speech?.stop()
        case "requestNotificationPermission", "checkNotificationPermissionStatus":
            notifications.permission(ask: command == "requestNotificationPermission") { [weak self] status in
                self?.page?.sendStringCallback(eventName: "NOTIFICATION_PERMISSION_STATUS", data: status)
            }
        case "scheduleLocalNotification": notifications.schedule(text)
        case "cancelLocalNotification": notifications.cancel(text)
        case "updateBadgeCount":
            let count = text.flatMap(Int.init) ?? 0
            NSApp.dockTile.badgeLabel = count > 0 ? String(count) : nil
        case "dragWindow": TitleBar.drag(window)
        case "zoomWindow": TitleBar.doubleClick(window)
        default:
            page?.sendErrorCallback(eventName: "BRIDGE_ERROR", error: "Unsupported command: \(command)", code: "UNSUPPORTED_COMMAND")
        }
    }

    private func deviceInfo() -> [String: Any] {
        let screen = window?.screen ?? NSScreen.main
        let scale = screen?.backingScaleFactor ?? 1
        let version = ProcessInfo.processInfo.operatingSystemVersion
        return [
            "model": "Mac",
            "manufacturer": "Apple",
            "platform": CatalystConstants.platform,
            "systemVersion": "\(version.majorVersion).\(version.minorVersion).\(version.patchVersion)",
            "screenWidth": Int((screen?.frame.width ?? 0) * scale),
            "screenHeight": Int((screen?.frame.height ?? 0) * scale),
            "screenDensity": scale,
            "appInfo": ConfigConstants.appInfo,
        ]
    }

    private func sendNetworkStatus() {
        if watchesNetwork {
            send(NetworkMonitor.shared.currentStatus)
        } else {
            watchesNetwork = true
            // Answers now and on every change after that.
            NetworkMonitor.shared.addListener { [weak self] status in self?.send(status) }
        }
    }

    private func send(_ status: NetworkStatus) {
        var data: [String: Any] = ["online": status.isOnline]
        if let type = status.type { data["type"] = type }
        page?.sendJSONCallback(eventName: "NETWORK_STATUS_CHANGED", data: data)
    }

    private func openInBrowser(_ address: String?) {
        guard let url = address.flatMap(URL.init(string:)), ["http", "https"].contains(url.scheme?.lowercased() ?? "") else {
            page?.sendErrorCallback(
                eventName: "ON_INTENT_ERROR",
                error: "Only http and https URLs can be opened in the browser",
                code: "INVALID_URL"
            )
            return
        }
        if NSWorkspace.shared.open(url) {
            page?.sendStringCallback(eventName: "ON_INTENT_SUCCESS", data: "")
        } else {
            page?.sendErrorCallback(eventName: "ON_INTENT_ERROR", error: "Failed to open URL", code: "OPEN_URL_FAILED")
        }
    }

    private func requestCamera() {
        AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
            DispatchQueue.main.async {
                self?.page?.sendJSONCallback(eventName: "CAMERA_PERMISSION_STATUS", data: [
                    "status": MediaPermissionPolicy.statusString(granted: granted),
                    "platform": CatalystConstants.platform,
                ])
            }
        }
    }

    private func speechManager() -> SpeechRecognitionManager {
        if let speech { return speech }
        let created = SpeechRecognitionManager { [weak self] event, payload in
            guard let self, self.isTrusted(self.webView?.url) else { return }
            self.page?.sendJSONCallback(eventName: event, data: payload)
        }
        speech = created
        return created
    }
}
