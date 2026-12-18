//
//  NativeBridge.swift
//  iosnativeWebView
//
//  Created by Mayank Mahavar on 19/03/25.
//
import Foundation
import WebKit
import UIKit
import AVFoundation
import os
import UserNotifications
import CatalystCoreLogic

private let logger = Logger(subsystem: Bundle.main.bundleIdentifier ?? "com.app", category: "NativeBridge")

class NativeBridge: NSObject, BridgeCommandHandlerDelegate, BridgeFileHandlerDelegate, BridgeDelegateHandlerDelegate {
    weak var webView: WKWebView?
    private weak var viewController: UIViewController?
    private weak var webViewModel: WebViewModel?
    private var cameraManager: NativeCameraManager?
    private var messageHandlerProxy: WeakScriptMessageHandler?
    private var isRegistered = false

    // Protocol-based notification handler (injected at runtime)
    private var notificationHandler: NotificationHandlerProtocol = NullNotificationHandler.shared
    private var networkStatusListenerId: UUID?

    // Transition manager — snapshot overlay pattern for native page transitions
    private var transitionManager: TransitionManager?

    // Lazy initialization for non-critical handlers
    private lazy var imageHandler: ImageHandler = {
        logWithTimestamp("🔧 ImageHandler initialized (lazy)")
        return ImageHandler()
    }()

    private lazy var filePickerHandler: FilePickerHandler = {
        logWithTimestamp("🔧 FilePickerHandler initialized (lazy)")
        return FilePickerHandler()
    }()

    // JavaScript communication interface - critical, initialize immediately
    private let jsInterface: BridgeJavaScriptInterface

    // Native command handler - lazy init since it depends on image/file handlers
    private lazy var commandHandler: BridgeCommandHandler = {
        logWithTimestamp("🔧 BridgeCommandHandler initialized (lazy)")
        let handler = BridgeCommandHandler(
            viewController: viewController!,
            imageHandler: imageHandler,
            filePickerHandler: filePickerHandler
        )
        handler.setDelegate(self)
        handler.setNotificationHandler(notificationHandler)
        // Recognised text is only delivered to the app's own page: if the web view has navigated elsewhere since recognition started, the
        // transcript must not reach that page (the bridge callbacks are evaluated in whatever document is loaded).
        handler.isSpeechPageTrusted = { [weak self] in
            guard let self else { return false }
            return PluginBridgeOriginPolicy.isAllowed(
                isMainFrame: true,
                sourceURL: self.webView?.url,
                trustedURL: self.trustedOriginURL,
                allowedUrlRules: self.allowedUrlRules
            )
        }
        if let wv = webView { handler.setWebView(wv) }
        return handler
    }()

    // File operations handler - lazy init
    private lazy var fileHandler: BridgeFileHandler = {
        logWithTimestamp("🔧 BridgeFileHandler initialized (lazy)")
        let handler = BridgeFileHandler(viewController: viewController!)
        handler.setDelegate(self)
        return handler
    }()

    // Delegate handler - lazy init
    private lazy var delegateHandler: BridgeDelegateHandler = {
        logWithTimestamp("🔧 BridgeDelegateHandler initialized (lazy)")
        let handler = BridgeDelegateHandler(filePickerHandler: filePickerHandler)
        imageHandler.delegate = handler
        filePickerHandler.delegate = handler
        handler.setDelegate(self)
        return handler
    }()

    /// The page the app loaded, plus explicit origin-prefix entries from `WEBVIEW_CONFIG.accessControl.allowedUrls`.
    var trustedOriginURL: URL?
    var allowedUrlRules: [String] = []

    /// Bridge commands that open the microphone, run speech recognition, or access the camera.
    static let restrictedOriginCommands: Set<String> = [
        "requestMicrophonePermission",
        "startSpeechRecognition",
        "stopSpeechRecognition",
        "getSpeechRecognitionSupport",
        "openCamera",
        "requestCameraPermission",
    ]

    init(webView: WKWebView, viewController: UIViewController, cameraManager: NativeCameraManager? = nil) {
        let initStart = CFAbsoluteTimeGetCurrent()

        self.webView = webView
        self.viewController = viewController
        self.cameraManager = cameraManager

        // Only initialize critical JS interface immediately
        self.jsInterface = BridgeJavaScriptInterface(webView: webView)

        super.init()

        // Wire camera events back through the bridge
        cameraManager?.rewireEvents { [weak self] eventName, payload in
            if let payload {
                self?.sendJSONCallback(eventName: eventName, data: payload)
            } else {
                self?.sendCallback(eventName: eventName)
            }
        }
        cameraManager?.rewireError { [weak self] message in
            self?.sendErrorCallback(eventName: "ON_CAMERA_ERROR", error: message, code: "CAMERA_ERROR")
        }

        // Wire transition manager
        let tm = TransitionManager(webView: webView)
        tm.onEvent = { [weak self] eventName in
            self?.sendCallback(eventName: eventName)
        }
        self.transitionManager = tm

        setupNotificationNavigationHandler()

        let initTime = (CFAbsoluteTimeGetCurrent() - initStart) * 1000
        logWithTimestamp("⚡️ NativeBridge initialized (took \(String(format: "%.2f", initTime))ms, handlers deferred)")
    }

    deinit {
        unregister()
        logger.debug("NativeBridge deallocated")
    }

    /// Inject WebViewModel at runtime (called from WebView setup)
    @MainActor
    func setWebViewModel(_ viewModel: WebViewModel) {
        self.webViewModel = viewModel

        // Set up callback for safe area updates
        viewModel.onSafeAreaUpdate = { [weak self] insets in
            self?.sendSafeAreaUpdate(insets)
        }

        logger.debug("WebViewModel set and safe area callback registered")
    }

    /// Inject notification handler at runtime (called from WebView setup)
    func setNotificationHandler(_ handler: NotificationHandlerProtocol) {
        self.notificationHandler = handler
        setupNotificationNavigationHandler()

        // If commandHandler is already initialized, update it too
        // (Using @_borrowed to check without triggering lazy initialization)
        if case .some = Mirror(reflecting: self).children.first(where: { $0.label == "commandHandler" })?.value as? BridgeCommandHandler {
            commandHandler.setNotificationHandler(handler)
        }

        logger.info("Notification handler injected")
    }

    private func setupNotificationNavigationHandler() {
        notificationHandler.setNavigationHandler { [weak self] (url: URL) in
            DispatchQueue.main.async {
                guard let webView = self?.webView else {
                    logger.error("WebView not available for notification navigation")
                    return
                }
                let request = URLRequest(url: url)
                webView.load(request)
                logger.info("Navigating to notification URL: \(url.absoluteString)")
            }
        }
    }

    // Register the JavaScript interface with the WebView
    func register() {
        guard !isRegistered else { return }
        let registerStart = CFAbsoluteTimeGetCurrent()

        guard let userContentController = webView?.configuration.userContentController else {
            return
        }
        let proxy = WeakScriptMessageHandler(delegate: self)
        userContentController.add(proxy, name: "NativeBridge")
        messageHandlerProxy = proxy
        isRegistered = true

        let registerTime = (CFAbsoluteTimeGetCurrent() - registerStart) * 1000
        logWithTimestamp("✅ NativeBridge registered (took \(String(format: "%.2f", registerTime))ms)")
    }

    // Unregister to prevent memory leaks
    func unregister() {
        guard isRegistered else { return }
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "NativeBridge")
        messageHandlerProxy = nil
        isRegistered = false

        if let listenerId = networkStatusListenerId {
            NetworkMonitor.shared.removeListener(listenerId)
            networkStatusListenerId = nil
        }

        transitionManager?.cleanup()
        transitionManager = nil
    }

    private func startNetworkMonitoringIfNeeded() {
        guard networkStatusListenerId == nil else { return }

        networkStatusListenerId = NetworkMonitor.shared.addListener { [weak self] status in
            self?.sendNetworkStatusUpdate(status)
        }
    }

    private func sendNetworkStatusUpdate(_ status: NetworkStatus) {
        var payload: [String: Any] = ["online": status.isOnline]
        if let type = status.type {
            payload["type"] = type
        }

        sendJSONCallback(eventName: "NETWORK_STATUS_CHANGED", data: payload)
    }

    private func sendCurrentNetworkStatus() {
        startNetworkMonitoringIfNeeded()
        let status = NetworkMonitor.shared.currentStatus
        sendNetworkStatusUpdate(status)
    }

    // MARK: - JavaScript Interface Delegation

    // Delegate JavaScript methods to the dedicated interface
    internal func sendCallback(eventName: String, data: String = "") {
        jsInterface.sendCallback(eventName: eventName, data: data)
    }

    // MARK: - BridgeCommandHandlerDelegate

    internal func sendStringCallback(eventName: String, data: String) {
        jsInterface.sendStringCallback(eventName: eventName, data: data)
    }

    internal func sendJSONCallback(eventName: String, data: [String: Any]) {
        jsInterface.sendJSONCallback(eventName: eventName, data: data)
    }

    internal func sendErrorCallback(eventName: String, error: String, code: String) {
        jsInterface.sendErrorCallback(eventName: eventName, error: error, code: code)
    }

    // MARK: - BridgeFileHandlerDelegate

    // File handler delegate methods are already implemented above in BridgeCommandHandlerDelegate
    // since both use the same sendJSONCallback, sendErrorCallback, and sendCallback methods
}

// MARK: - WKScriptMessageHandler
extension NativeBridge: WKScriptMessageHandler {
    private func shouldDropRestrictedCommand(_ command: String, for message: PluginBridgeMessage) -> Bool {
        guard Self.restrictedOriginCommands.contains(command),
              !PluginBridgeOriginPolicy.isAllowed(
                  isMainFrame: message.isMainFrame,
                  sourceURL: message.sourceURL,
                  trustedURL: trustedOriginURL,
                  allowedUrlRules: allowedUrlRules
              ) else {
            return false
        }
        logger.warning("Ignored \(command) from an origin that is not the app's own page")
        return true
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        handleScriptMessage(message)
    }

    internal func handleScriptMessage(_ message: PluginBridgeMessage) {
        // Check origin before emitting any validation error callback so an external page or iframe cannot even probe
        // microphone/speech bridge schemas.
        if let rawCommand = (message.body as? [String: Any])?["command"] as? String,
           shouldDropRestrictedCommand(rawCommand, for: message) {
            return
        }

        // Use the new BridgeMessageValidator
        let validationResult = BridgeMessageValidator.validate(message: message)

        guard validationResult.isValid else {
            // Handle validation error
            if let error = validationResult.error {
                sendErrorCallback(eventName: error.eventName, error: error.message, code: error.code)
            }
            return
        }

        guard let command = validationResult.command else {
            sendErrorCallback(eventName: "BRIDGE_ERROR", error: "Missing command in validated message", code: "VALIDATION_ERROR")
            return
        }

        // Commands for microphone, speech, or camera only run on the app's own main-frame page
        // (second check covers JSON-string bodies).
        if shouldDropRestrictedCommand(command, for: message) {
            return
        }

        let params = validationResult.params
        logger.debug("Received validated command: \(command)")

        // Execute commands with proper error handling
        let callId = "\(command):\(UUID().uuidString)"
        CatalystPerf.bridgeCallReceived(callId: callId, method: command)
        executeCommand(command, params: params)
        CatalystPerf.bridgeCallDispatched(callId: callId)
    }

    // MARK: - Command Execution

    // Secure command execution with comprehensive error handling. All
    // native functionality is accessed through this controlled entry
    // point: a flat dispatch `switch` over every JS-callable command —
    // the branch count is the command count, not incidental complexity.
    // swiftlint:disable:next cyclomatic_complexity
    private func executeCommand(_ command: String, params: Any?) {
        switch command {
        case "openCamera":
            // Pass raw params - command handler will extract options
            let optionsString = delegateHandler.extractStringParam(from: params)
            commandHandler.openCamera(options: optionsString)
        case "requestCameraPermission":
            // Pass raw params - command handler will extract config
            let configString = delegateHandler.extractStringParam(from: params)
            commandHandler.requestCameraPermission(config: configString)
        case "getSpeechRecognitionSupport":
            commandHandler.getSpeechRecognitionSupport(config: delegateHandler.extractStringParam(from: params))
        case "startSpeechRecognition":
            commandHandler.startSpeechRecognition(config: delegateHandler.extractStringParam(from: params))
        case "stopSpeechRecognition":
            commandHandler.stopSpeechRecognition()
        case "requestMicrophonePermission":
            let configString = delegateHandler.extractStringParam(from: params)
            commandHandler.requestMicrophonePermission(config: configString)
        case "getDeviceInfo":
            commandHandler.getDeviceInfo()
        case "getNetworkStatus":
            sendCurrentNetworkStatus()
        case "logger":
            commandHandler.logger()
        case "pickFile":
            let optionsString = delegateHandler.extractStringParam(from: params)
            commandHandler.pickFile(options: optionsString)
        case "openFileWithIntent":
            fileHandler.openFileWithIntent(params: params)
        case "exportCatalystTrace":
            guard CatalystConstants.Bridge.isTraceExportEnabled() else {
                sendErrorCallback(eventName: "BRIDGE_ERROR", error: "Unsupported command: exportCatalystTrace", code: "UNSUPPORTED_COMMAND")
                return
            }
            fileHandler.exportCatalystTrace(params: params)
        case "openInBrowser":
            let urlString = delegateHandler.extractStringParam(from: params)
            commandHandler.openInBrowser(url: urlString)
        case "requestHapticFeedback":
            let feedbackType = delegateHandler.extractFeedbackType(from: params)
            commandHandler.requestHapticFeedback(feedbackType: feedbackType)
        case "googleSignIn":
            commandHandler.googleSignIn(params: params)

        // Notification commands (handled via protocol)
        case "requestNotificationPermission":
            commandHandler.requestNotificationPermission()
        case "checkNotificationPermissionStatus":
            commandHandler.checkNotificationPermissionStatus()
        case "scheduleLocalNotification":
            let config = delegateHandler.extractStringParam(from: params)
            commandHandler.scheduleLocalNotification(config)
        case "cancelLocalNotification":
            let notificationId = delegateHandler.extractStringParam(from: params)
            commandHandler.cancelLocalNotification(notificationId)
        case "registerForPushNotifications":
            commandHandler.registerForPushNotifications()
        case "subscribeToTopic":
            let config = delegateHandler.extractStringParam(from: params)
            commandHandler.subscribeToTopic(config)
        case "unsubscribeFromTopic":
            let config = delegateHandler.extractStringParam(from: params)
            commandHandler.unsubscribeFromTopic(config)
        case "getSubscribedTopics":
            commandHandler.getSubscribedTopics()
        // Video stream commands
        case "startVideoStream":
            handleStartVideoStream(params: params)
        case "stopVideoStream":
            logger.info("📹 stopVideoStream received")
            if cameraManager == nil { logger.error("📹 stopVideoStream — cameraManager is nil") }
            cameraManager?.stop()
        case "flipVideoStream":
            logger.info("📹 flipVideoStream received")
            if cameraManager == nil { logger.error("📹 flipVideoStream — cameraManager is nil") }
            cameraManager?.flip()
        case "sendVideoStreamCommand":
            handleVideoStreamCommand(params: params)
        case "setVideoStreamZoom":
            handleSetVideoStreamZoom(params: params)
        case "setVideoStreamTorch":
            handleSetVideoStreamTorch(params: params)
        case "setVideoStreamFps":
            handleSetVideoStreamFps(params: params)
        case "getSafeArea":
            getSafeArea()
        case "setScreenSecure":
            commandHandler.setScreenSecure(params: params)
        case "getScreenSecure":
            commandHandler.getScreenSecure()
        case "clearWebData":
            commandHandler.clearWebData()

        // Transition commands
        case "startTransition":
            let optionsString = delegateHandler.extractStringParam(from: params)
            handleStartTransition(optionsString: optionsString)
        case "commitTransition":
            DispatchQueue.main.async { [weak self] in self?.transitionManager?.commitTransition() }
        case "cancelTransition":
            DispatchQueue.main.async { [weak self] in self?.transitionManager?.cancelTransition() }

        default:
            // This should never happen due to validation, but keeping for safety
            logger.error("Unexpected command reached execution: \(command)")
        }
    }

    // MARK: - Video Stream Helpers

    /// JS always sends params as JSON.stringify(options) — a String — because Android requires it.
    /// Parse it into a dictionary here rather than removing the stringify on the JS side.
    private func jsonStringToDict(_ params: Any?) -> [String: Any]? {
        // Fast path: WKWebView decoded it already (unlikely for video stream commands but handle gracefully)
        if let d = params as? [String: Any] { return d }
        if let d = (params as? NSDictionary) as? [String: Any] { return d }
        // Normal path: params is a JSON string from JSON.stringify()
        guard let str = params as? String,
              let data = str.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data),
              let dict = obj as? [String: Any] else { return nil }
        return dict
    }

    private func handleStartVideoStream(params: Any?) {
        logger.info("📹 startVideoStream received — raw params type: \(type(of: params))")
        guard let cam = cameraManager else {
            logger.error("📹 startVideoStream — cameraManager is nil")
            return
        }
        var facing = "back"
        var autoZoom = false
        var initialZoom: Float = 1.0
        var scanFormat = "all"
        var fpsMin: Int?
        var fpsMax: Int?

        if let dict = jsonStringToDict(params) {
            logger.info("📹 startVideoStream — dict keys: \(dict.keys.sorted().joined(separator: ", "))")
            facing     = dict["facing"]   as? String ?? facing
            autoZoom   = dict["autoZoom"] as? Bool   ?? autoZoom
            scanFormat = dict["format"]   as? String ?? scanFormat
            // zoom options are nested under 'zoom' key: { auto: Bool, initial: Float }
            if let zoomDict = dict["zoom"] as? [String: Any] {
                autoZoom    = (zoomDict["auto"]    as? NSNumber)?.boolValue  ?? autoZoom
                initialZoom = (zoomDict["initial"] as? NSNumber)?.floatValue ?? initialZoom
            }
            if let fps = dict["fps"] as? [String: Any] {
                fpsMin = fps["min"] as? Int
                fpsMax = fps["max"] as? Int
            }
        } else {
            let paramsType = type(of: params)
            logger.warning("📹 startVideoStream — could not parse params (type=\(paramsType)), using defaults")
        }

        let fpsMinStr = String(describing: fpsMin)
        let fpsMaxStr = String(describing: fpsMax)
        logger.info(
            """
            📹 startVideoStream — starting with facing=\(facing) autoZoom=\(autoZoom) \
            initialZoom=\(initialZoom) format=\(scanFormat) fpsMin=\(fpsMinStr) fpsMax=\(fpsMaxStr)
            """
        )
        cam.start(facing: facing, autoZoom: autoZoom, initialZoom: initialZoom,
                  scanFormat: scanFormat, fpsMin: fpsMin, fpsMax: fpsMax)
    }

    private func handleVideoStreamCommand(params: Any?) {
        guard let cam = cameraManager,
              let dict = jsonStringToDict(params),
              let type = dict["type"] as? String else {
            logger.error("📹 handleVideoStreamCommand — guard failed: cameraManager=\(self.cameraManager != nil) params=\(String(describing: params))")
            return
        }

        switch type {
        case "zoom":
            if let value = dict["value"] as? NSNumber {
                cam.setZoom(multiplier: value.floatValue)
            }
        case "torch":
            if let value = dict["value"] as? Bool {
                cam.setTorch(value)
            }
        case "fps":
            let fpsDict = dict["value"] as? [String: Any]
            let min = fpsDict?["min"] as? Int
            let max = fpsDict?["max"] as? Int
            cam.setFps(min: min, max: max)
        default:
            logger.warning("Unknown videoStream command type: \(type)")
        }
    }

    private func handleSetVideoStreamZoom(params: Any?) {
        logger.info("📹 setVideoStreamZoom received — raw params: \(String(describing: params))")
        guard let cam = cameraManager else {
            logger.error("📹 setVideoStreamZoom — cameraManager is nil")
            return
        }
        guard let raw = params as? String, let multiplier = Float(raw) else {
            logger.error("📹 setVideoStreamZoom — expected String number, got: \(String(describing: params))")
            return
        }
        logger.info("📹 setVideoStreamZoom — multiplier=\(multiplier)x")
        cam.setZoom(multiplier: multiplier)
    }

    private func handleSetVideoStreamTorch(params: Any?) {
        logger.info("📹 setVideoStreamTorch received — raw params: \(String(describing: params))")
        guard let cam = cameraManager else {
            logger.error("📹 setVideoStreamTorch — cameraManager is nil")
            return
        }
        // JS sends JSON.stringify({on: bool})
        guard let dict = jsonStringToDict(params), let on = dict["on"] as? Bool else {
            logger.error("📹 setVideoStreamTorch — expected JSON string {on: Bool}, got: \(String(describing: params))")
            return
        }
        logger.info("📹 setVideoStreamTorch — on=\(on)")
        cam.setTorch(on)
    }

    private func handleSetVideoStreamFps(params: Any?) {
        logger.info("📹 setVideoStreamFps received — raw params: \(String(describing: params))")
        guard let cam = cameraManager else {
            logger.error("📹 setVideoStreamFps — cameraManager is nil")
            return
        }
        // JS sends JSON.stringify({min, max})
        guard let dict = jsonStringToDict(params) else {
            logger.error("📹 setVideoStreamFps — expected JSON string {min, max}, got: \(String(describing: params))")
            return
        }
        let min = dict["min"] as? Int
        let max = dict["max"] as? Int
        logger.info("📹 setVideoStreamFps — min=\(String(describing: min)) max=\(String(describing: max))")
        cam.setFps(min: min, max: max)
    }

    // MARK: - Transition Helpers

    private func handleStartTransition(optionsString: String?) {
        let options: [String: Any]
        if let str = optionsString,
           let data = str.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            options = obj
        } else {
            options = [:]
        }

        let type      = options["type"]      as? String ?? "slide"
        let direction = options["direction"] as? String ?? "left"
        let duration  = min(max((options["duration"] as? Int ?? 300), 0), 2000)
        let defaultTimeout = max(duration * 3, 800)
        let timeout   = min(max((options["timeout"] as? Int ?? defaultTimeout), 100), 10000)

        DispatchQueue.main.async { [weak self] in
            self?.transitionManager?.startTransition(
                type: type,
                direction: direction,
                duration: duration,
                timeout: timeout
            )
        }
    }

    // MARK: - Safe Area Methods

    /// Get current safe area insets and send via callback
    /// Matches Android's NativeBridge.getSafeArea()
    private func getSafeArea() {
        Task { @MainActor in
            guard let viewModel = self.webViewModel else {
                logger.error("WebViewModel not set, cannot get safe area")
                sendErrorCallback(eventName: "ON_SAFE_AREA_INSETS_UPDATED", error: "WebViewModel not initialized", code: "VIEWMODEL_NOT_SET")
                return
            }

            let insets = viewModel.safeAreaInsets
            let data = insets.toDict()

            #if DEBUG
            logger.debug("📐 getSafeArea() called, returning: \(data)")
            #endif

            sendJSONCallback(eventName: "ON_SAFE_AREA_INSETS_UPDATED", data: data)
        }
    }

    /// Send safe area update notification to WebView
    /// Called when safe area insets change (e.g., post-layout calculation)
    /// Matches Android's MainActivity.notifySafeAreaUpdate()
    private func sendSafeAreaUpdate(_ insets: SafeAreaInsets) {
        let data = insets.toDict()

        #if DEBUG
        logger.info("🔄 Sending safe area update to WebView: \(data)")
        #endif

        sendJSONCallback(eventName: "ON_SAFE_AREA_INSETS_UPDATED", data: data)
    }
}
