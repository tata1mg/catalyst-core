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
        "registerForPushNotifications", "subscribeToTopic", "unsubscribeFromTopic", "getSubscribedTopics",
        "openCamera", "googleSignIn", "openFileWithIntent", "requestHapticFeedback",
        "setScreenSecure", "getScreenSecure", "clearWebData", "logger",
    ]

    /// The list for this Mac. Without a trackpad that can move, useHapticFeedback reports that it is not supported.
    private static var available: [String] {
        let list = MacHaptics.isSupported ? commands : commands.filter { $0 != "requestHapticFeedback" }
        return CatalystConstants.Bridge.isTraceExportEnabled() ? list + ["exportCatalystTrace"] : list
    }

    private let appURL: URL
    private var plugins: PluginBridge?
    private weak var window: NSWindow?
    private weak var webView: WKWebView?
    private var page: BridgeJavaScriptInterface?
    private var speech: SpeechRecognitionManager?
    private let files = MacFiles()
    var cameraAccess = MacCamera.Access()
    private let google = MacGoogleSignIn()
    private weak var host: NSViewController?
    private var camera: MacCamera?
    private var isScreenSecure = false
    private var watchesNetwork = false
    /// What was in a notification is for the app's own page, not for a website the window was taken to.
    private(set) lazy var notifications = MacNotifications { [weak self] event, data in
        guard let self, isTrusted(webView?.url) else { return }
        page?.sendJSONCallback(eventName: event, data: data)
    }

    init(appURL: URL) {
        self.appURL = appURL
    }

    func register(in controller: WKUserContentController) {
        controller.add(WeakScriptMessageHandler(delegate: self), name: "NativeBridge")
        controller.addUserScript(WKUserScript(
            source: ShellCapabilities.scriptSource(platform: CatalystConstants.platform, commands: Self.available),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
        if CatalystConstants.Bridge.isTraceExportEnabled() {
            controller.addUserScript(WKUserScript(
                source: "window.__CATALYST_PROFILER_ENABLED = true;",
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            ))
        }
    }

    /// `host` is the view controller the page is in: plugins present from it. `open` loads the page of a notification.
    func connect(to webView: WKWebView, in host: NSViewController, open: @escaping (URL) -> Void) {
        self.webView = webView
        self.host = host
        page = BridgeJavaScriptInterface(webView: webView)
        let plugins = PluginBridge(
            webView: webView,
            viewController: host,
            trustedOrigin: appURL,
            allowedUrlRules: ConfigConstants.allowedUrls
        )
        plugins.register()
        self.plugins = plugins
        if ConfigConstants.Notifications.enabled { notifications.start(open: open) }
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

    /// Counts the pages, so that a late answer can tell that its page is gone.
    private var pageNumber = 0

    /// Another page is in the window: what the last one was listening to is not for it.
    func pageChanged() {
        pageNumber += 1
        speech?.cleanup()
        speech = nil
        camera?.close()
        camera = nil
        google.cancel()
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
        guard message.frameInfo.isMainFrame, isTrusted(message.frameInfo.securityOrigin.originURL),
              let body = message.body as? [String: Any], let command = body["command"] as? String else { return }
        run(command, data: body["data"])
    }

    // One flat switch over every command, as in the iOS bridge.
    // swiftlint:disable:next cyclomatic_complexity
    private func run(_ command: String, data: Any?) {
        let text = (data as? String).flatMap { $0.isEmpty ? nil : $0 }
        switch command {
        case "getDeviceInfo": page?.sendJSONCallback(eventName: "ON_DEVICE_INFO_SUCCESS", data: DeviceInfoUtils.getDeviceInfo())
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
        case "registerForPushNotifications": notifications.registerForPush()
        case "subscribeToTopic", "unsubscribeFromTopic":
            notifications.setTopic(text, subscribed: command == "subscribeToTopic")
        case "getSubscribedTopics": notifications.sendTopics()
        case "openCamera": openCamera(text)
        case "googleSignIn": signIn(data)
        case "openFileWithIntent": openFile(text)
        case "requestHapticFeedback": playHaptic(text ?? "VIRTUAL_KEY")
        case "setScreenSecure": setScreenSecure(ScreenSecurePolicy.parseEnable(data))
        case "getScreenSecure": sendScreenSecure("ON_SCREEN_SECURE_STATUS")
        case "clearWebData": clearWebData()
        case "logger": page?.sendJSONCallback(eventName: "ON_LOGGER", data: ["message": "From native, with regards"])
        case "exportCatalystTrace" where CatalystConstants.Bridge.isTraceExportEnabled(): exportTrace(data)
        case "dragWindow": TitleBar.drag(window)
        case "zoomWindow": TitleBar.doubleClick(window)
        default:
            page?.sendErrorCallback(eventName: "BRIDGE_ERROR", error: "Unsupported command: \(command)", code: "UNSUPPORTED_COMMAND")
        }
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
            DispatchQueue.main.async { self?.sendCameraPermission(MediaPermissionPolicy.statusString(granted: granted)) }
        }
    }

    private func sendCameraPermission(_ status: String) {
        page?.sendJSONCallback(eventName: "CAMERA_PERMISSION_STATUS", data: [
            "status": status, "platform": CatalystConstants.platform,
        ])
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

// MARK: - Files, feedback and data

extension MacBridge {
    private func openFile(_ params: String?) {
        guard let webView else { return }
        files.open(params, in: webView) { [weak self] result in
            switch result {
            case .success(let file): self?.sendIntent(["message": "File opened successfully", "filename": file.lastPathComponent])
            case .failure(let failure):
                self?.page?.sendErrorCallback(eventName: "ON_INTENT_ERROR", error: failure.message, code: failure.code)
            }
        }
    }

    private func sendIntent(_ data: [String: Any], event: String = "ON_INTENT_SUCCESS") {
        page?.sendJSONCallback(eventName: event, data: data.merging([
            "timestamp": ISO8601DateFormatter().string(from: Date()),
            "platform": CatalystConstants.platform,
        ]) { value, _ in value })
    }

    private func playHaptic(_ type: String) {
        // Asked again: a trackpad can be unplugged.
        guard MacHaptics.isSupported else {
            page?.sendErrorCallback(
                eventName: "HAPTIC_FEEDBACK",
                error: "No trackpad with haptic feedback is attached",
                code: "HAPTIC_NOT_SUPPORTED"
            )
            return
        }
        MacHaptics.play(type)
        page?.sendJSONCallback(eventName: "HAPTIC_FEEDBACK", data: [
            "status": "success", "type": type.uppercased(), "platform": CatalystConstants.platform,
        ])
    }

    /// Keeps the window out of the captures macOS lets an app refuse, and its page out of the Dock when minimised.
    private func setScreenSecure(_ enable: Bool?) {
        guard let enable, let window else {
            page?.sendJSONCallback(eventName: "ON_SCREEN_SECURE_ERROR", data: [
                "success": false, "error": "Invalid params: expected {enable: bool}",
            ])
            return
        }
        isScreenSecure = enable
        window.sharingType = enable ? .none : .readOnly
        window.miniwindowImage = enable ? NSApp.applicationIconImage : nil
        sendScreenSecure("ON_SCREEN_SECURE_SET")
    }

    private func sendScreenSecure(_ event: String) {
        page?.sendJSONCallback(eventName: event, data: ["secure": isScreenSecure, "success": true])
    }

    /// Cookies, storage, caches and service workers of the app's web view, as on iOS.
    private func clearWebData() {
        webView?.configuration.websiteDataStore.removeData(
            ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(),
            modifiedSince: .distantPast
        ) { [weak self] in
            URLCache.shared.removeAllCachedResponses()
            self?.page?.sendJSONCallback(eventName: "ON_WEB_DATA_CLEARED", data: ["success": true])
        }
    }

    /// The profiler's trace, to where the person saves it. Debug builds with the profiler on.
    private func exportTrace(_ data: Any?) {
        guard let values = data as? [String: Any], let name = values["filename"] as? String,
              let trace = values["trace"] as? String, !name.isEmpty, !trace.isEmpty else {
            page?.sendErrorCallback(
                eventName: "ON_INTENT_ERROR",
                error: "Invalid Catalyst trace export payload",
                code: "INVALID_PARAMETERS"
            )
            return
        }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name.replacingOccurrences(of: "/", with: "-")
        panel.begin { [weak self] answer in
            guard answer == .OK, let url = panel.url else {
                self?.sendIntent(["message": "Trace export cancelled"], event: "ON_INTENT_CANCELLED")
                return
            }
            do {
                try trace.write(to: url, atomically: true, encoding: .utf8)
                self?.sendIntent(["message": "Catalyst trace exported", "filename": url.lastPathComponent])
            } catch {
                self?.page?.sendErrorCallback(
                    eventName: "ON_INTENT_ERROR",
                    error: "Failed to export Catalyst trace",
                    code: "TRACE_EXPORT_ERROR"
                )
            }
        }
    }
}

// MARK: - Camera and sign-in

extension MacBridge {
    private func openCamera(_ options: String?) {
        guard camera == nil, let host else { return cameraFailed("The camera is in use") }
        guard cameraAccess.isAttached() else { return cameraFailed("The camera is unavailable: none is attached") }
        let asked = pageNumber
        cameraAccess.ask { [weak self] granted in
            DispatchQueue.main.async {
                // The page may have left while macOS was asking.
                guard let self, self.camera == nil, self.pageNumber == asked else { return }
                guard granted else {
                    self.sendCameraPermission("DENIED")
                    return self.cameraFailed("Camera permission denied")
                }
                let camera = MacCamera(options: options, cameras: MacCamera.cameras) { [weak self] outcome in
                    self?.camera = nil
                    self?.sendPhoto(outcome)
                }
                self.camera = camera
                self.window?.makeKeyAndOrderFront(nil)
                host.presentAsSheet(camera)
            }
        }
    }

    private func sendPhoto(_ outcome: MacCamera.Outcome) {
        switch outcome {
        case .failed(let message): cameraFailed(message)
        case .cancelled: page?.sendCallback(eventName: "ON_CAMERA_CAPTURE", data: "Cancelled")
        case .photo(let data):
            // Without the size limit of the phones: their local file server is not needed, and not there, on a Mac.
            page?.sendJSONCallback(eventName: "ON_CAMERA_CAPTURE", data: [
                "fileName": "photo_\(Int(Date().timeIntervalSince1970 * 1000)).jpg",
                "fileSrc": "data:image/jpeg;base64,\(data.base64EncodedString())",
                "size": data.count,
                "mimeType": "image/jpeg",
                "transport": "BASE64",
                "source": "camera",
                "timestamp": ISO8601DateFormatter().string(from: Date()),
                "platform": CatalystConstants.platform,
            ])
        }
    }

    private func cameraFailed(_ message: String) {
        page?.sendErrorCallback(eventName: "ON_CAMERA_ERROR", error: message, code: "CAMERA_ERROR")
    }

    private func signIn(_ params: Any?) {
        google.start(params, in: window) { [weak self] result in
            switch result {
            case .success(let person): self?.page?.sendJSONCallback(eventName: "ON_GOOGLE_SIGN_IN_SUCCESS", data: person)
            case .failure(.cancelled):
                self?.page?.sendErrorCallback(
                    eventName: "ON_GOOGLE_SIGN_IN_CANCELLED",
                    error: "User cancelled Google sign-in",
                    code: "OPERATION_CANCELLED"
                )
            case .failure(.refused(let message)):
                self?.page?.sendErrorCallback(eventName: "ON_GOOGLE_SIGN_IN_ERROR", error: message, code: "GOOGLE_SIGN_IN_ERROR")
            }
        }
    }
}
