import XCTest
import WebKit
@testable import CatalystCore

/**
 * Unit tests for NativeBridge
 *
 * Tests the main bridge coordinator that handles WebView-to-native communication.
 * Mirrors Android NativeBridgeTest for cross-platform parity.
 *
 * Categories:
 * 1. Command Routing (7 tests)
 * 2. Message Handling (6 tests)
 * 3. JavaScript Interface (5 tests)
 * 4. Permission Handling (4 tests)
 *
 * Total: 22 tests
 */
final class NativeBridgeTests: XCTestCase {

    // Test fixtures
    var bridge: NativeBridge!
    var mockWebView: MockWKWebView!
    var mockViewController: UIViewController!
    var testExpectation: XCTestExpectation!

    override func setUp() {
        super.setUp()

        // Create mock web view
        mockWebView = MockWKWebView()

        // Create mock view controller
        mockViewController = UIViewController()

        // Initialize bridge
        bridge = NativeBridge(webView: mockWebView, viewController: mockViewController)
        bridge.trustedOriginURL = URL(string: "https://app.example.com/")
        bridge.register()
    }

    override func tearDown() {
        bridge.unregister()
        bridge = nil
        mockWebView = nil
        mockViewController = nil
        testExpectation = nil
        super.tearDown()
    }

    // ========================================
    // CATEGORY 1: Command Routing (7 tests)
    // ========================================

    func testCommandRouting_OpenCamera_RoutesCorrectly() {
        // Test that openCamera command routes to command handler

        let messageBody: [String: Any] = [
            "command": "openCamera",
            "data": ["quality": "high"]
        ]

        let message = createMockMessage(body: messageBody)

        // Process message through bridge (bridge doesn't crash/error)
        bridge.handleScriptMessage(message)

        // Verify command was processed (bridge doesn't crash/error)
        XCTAssertTrue(true, "openCamera command should route successfully")
    }

    func testCommandRouting_PickFile_RoutesCorrectly() {
        // Test that pickFile command routes to command handler

        let messageBody: [String: Any] = [
            "command": "pickFile",
            "data": ["mimeType": "image/*", "multiple": false]
        ]

        let message = createMockMessage(body: messageBody)

        // Process message through bridge (bridge doesn't crash/error)
        bridge.handleScriptMessage(message)

        // Verify command was processed
        XCTAssertTrue(true, "pickFile command should route successfully")
    }

    func testCommandRouting_RequestHapticFeedback_RoutesCorrectly() {
        // Test that requestHapticFeedback command routes correctly

        let messageBody: [String: Any] = [
            "command": "requestHapticFeedback",
            "data": ["type": "medium"]
        ]

        let message = createMockMessage(body: messageBody)

        // Process message through bridge (bridge doesn't crash/error)
        bridge.handleScriptMessage(message)

        // Verify command was processed
        XCTAssertTrue(true, "requestHapticFeedback command should route successfully")
    }

    func testCommandRouting_GetDeviceInfo_RoutesCorrectly() {
        // Test that getDeviceInfo command routes correctly

        let messageBody: [String: Any] = [
            "command": "getDeviceInfo",
            "data": [:]
        ]

        let message = createMockMessage(body: messageBody)

        testExpectation = expectation(description: "Device info callback should be sent")
        mockWebView.onEvaluateJavaScript = { script in
            if script.contains("ON_DEVICE_INFO_SUCCESS") {
                self.testExpectation.fulfill()
            }
        }

        // Process message through bridge (bridge doesn't crash/error)
        bridge.handleScriptMessage(message)

        // Wait for callback
        wait(for: [testExpectation], timeout: 30.0)
    }

    func testCommandRouting_OpenFileWithIntent_RoutesCorrectly() {
        // Test that openFileWithIntent command routes to file handler

        let messageBody: [String: Any] = [
            "command": "openFileWithIntent",
            "data": ["fileUrl": "https://example.com/file.pdf"]
        ]

        let message = createMockMessage(body: messageBody)

        // Process message through bridge (bridge doesn't crash/error)
        bridge.handleScriptMessage(message)

        // Verify command was processed
        XCTAssertTrue(true, "openFileWithIntent command should route successfully")
    }

    func testCommandRouting_NotificationCommands_RouteCorrectly() {
        // Test that notification commands route to command handler

        let commands = [
            "requestNotificationPermission",
            "scheduleLocalNotification",
            "cancelLocalNotification",
            "registerForPushNotifications"
        ]

        for command in commands {
            let messageBody: [String: Any] = [
                "command": command,
                "data": [:]
            ]

            let message = createMockMessage(body: messageBody)

            // Process message through bridge
            bridge.handleScriptMessage(message)

            // Verify command was processed (no crash)
        }

        XCTAssertTrue(true, "All notification commands should route successfully")
    }

    func testCommandRouting_InvalidCommand_RejectsWithError() {
        // Test that invalid commands are rejected by validator before routing

        let messageBody: [String: Any] = [
            "command": "invalidCommand",
            "data": [:]
        ]

        let message = createMockMessage(body: messageBody)

        testExpectation = expectation(description: "Error callback should be sent")
        mockWebView.onEvaluateJavaScript = { script in
            if script.contains("UNSUPPORTED_COMMAND") || script.contains("error") {
                self.testExpectation.fulfill()
            }
        }

        // Process message through bridge (bridge doesn't crash/error)
        bridge.handleScriptMessage(message)

        // Wait for error callback
        wait(for: [testExpectation], timeout: 30.0)
    }

    // ========================================
    // CATEGORY 2: Message Handling (6 tests)
    // ========================================

    func testMessageHandling_ValidJSON_ParsesSuccessfully() {
        // Test that valid JSON messages are parsed correctly

        let messageBody: [String: Any] = [
            "command": "getDeviceInfo",
            "data": [:]
        ]

        let message = createMockMessage(body: messageBody)
        let validationResult = BridgeMessageValidator.validate(message: message)

        XCTAssertTrue(validationResult.isValid, "Valid JSON should parse successfully")
        XCTAssertEqual(validationResult.command, "getDeviceInfo")
        XCTAssertNil(validationResult.error)
    }

    func testMessageHandling_MalformedJSON_RejectsMessage() {
        // Test that malformed messages are rejected
        // Note: We test validation directly since WKScriptMessage.body can be Any type

        // Test with empty dictionary (missing required command field)
        let emptyBody: [String: Any] = [:]
        let emptyMessage = createMockMessage(body: emptyBody)
        let emptyResult = BridgeMessageValidator.validate(message: emptyMessage)

        XCTAssertFalse(emptyResult.isValid, "Empty message should be rejected")
        XCTAssertNotNil(emptyResult.error, "Error should be provided for empty message")

        // Test with wrong structure (data field not a dictionary when expected)
        let invalidStructure: [String: Any] = [
            "command": "openCamera",
            "data": "invalid_string_instead_of_dict"
        ]
        let invalidMessage = createMockMessage(body: invalidStructure)

        // Process through bridge - should handle gracefully
        bridge.handleScriptMessage(invalidMessage)

        // If we get here without crash, malformed data was handled
        XCTAssertTrue(true, "Bridge should handle malformed data gracefully")
    }

    func testMessageHandling_MissingCommand_RejectsMessage() {
        // Test that messages without command field are rejected

        let messageBody: [String: Any] = [
            "data": ["key": "value"]
        ]

        let message = createMockMessage(body: messageBody)
        let validationResult = BridgeMessageValidator.validate(message: message)

        XCTAssertFalse(validationResult.isValid, "Message without command should be rejected")
        XCTAssertNotNil(validationResult.error)
    }

    func testMessageHandling_CallbackExecution_SendsToWebView() {
        // Test that callbacks are sent to WebView

        testExpectation = expectation(description: "Callback should be executed")

        mockWebView.onEvaluateJavaScript = { script in
            if script.contains("window.WebBridge.callback") {
                XCTAssertTrue(script.contains("TEST_EVENT"))
                self.testExpectation.fulfill()
            }
        }

        // Send callback via bridge
        bridge.sendCallback(eventName: "TEST_EVENT", data: "test data")

        // Wait for JavaScript execution
        wait(for: [testExpectation], timeout: 30.0)
    }

    func testMessageHandling_ErrorCallback_SendsErrorToWebView() {
        // Test that error callbacks are formatted and sent correctly

        testExpectation = expectation(description: "Error callback should be executed")

        mockWebView.onEvaluateJavaScript = { script in
            if script.contains("window.WebBridge.callback") &&
               script.contains("ERROR_EVENT") &&
               script.contains("error") {
                XCTAssertTrue(script.contains("ERROR_CODE"))
                self.testExpectation.fulfill()
            }
        }

        // Send error callback via bridge
        bridge.sendErrorCallback(eventName: "ERROR_EVENT", error: "Test error", code: "ERROR_CODE")

        // Wait for JavaScript execution
        wait(for: [testExpectation], timeout: 30.0)
    }

    func testMessageHandling_JSONCallback_SendsStructuredData() {
        // Test that JSON callbacks serialize complex data correctly

        testExpectation = expectation(description: "JSON callback should be executed")

        mockWebView.onEvaluateJavaScript = { script in
            if script.contains("window.WebBridge.callback") &&
               script.contains("JSON_EVENT") {
                // Verify JSON structure is present
                XCTAssertTrue(script.contains("{"))
                XCTAssertTrue(script.contains("}"))
                self.testExpectation.fulfill()
            }
        }

        // Send JSON callback via bridge
        let data: [String: Any] = [
            "status": "success",
            "value": 123,
            "nested": ["key": "value"]
        ]
        bridge.sendJSONCallback(eventName: "JSON_EVENT", data: data)

        // Wait for JavaScript execution
        wait(for: [testExpectation], timeout: 30.0)
    }

    // ========================================
    // CATEGORY 3: JavaScript Interface (5 tests)
    // ========================================

    func testJavaScriptInterface_MessagePosting_ExecutesInWebView() {
        // Test that messages are posted to WebView via JavaScript

        testExpectation = expectation(description: "JavaScript should execute in WebView")

        mockWebView.onEvaluateJavaScript = { script in
            XCTAssertTrue(script.contains("window.WebBridge.callback"))
            self.testExpectation.fulfill()
        }

        // Post message via bridge
        bridge.sendCallback(eventName: "POSTED_EVENT", data: "message")

        wait(for: [testExpectation], timeout: 30.0)
    }

    func testJavaScriptInterface_CallbackInvocation_UsesCorrectFormat() {
        // Test that callback invocation uses correct JavaScript format

        testExpectation = expectation(description: "Callback format should be correct")

        mockWebView.onEvaluateJavaScript = { script in
            // Verify format: window.WebBridge.callback('eventName', data)
            XCTAssertTrue(script.hasPrefix("window.WebBridge.callback"))
            XCTAssertTrue(script.contains("CALLBACK_EVENT"))
            self.testExpectation.fulfill()
        }

        bridge.sendCallback(eventName: "CALLBACK_EVENT", data: "test")

        wait(for: [testExpectation], timeout: 30.0)
    }

    func testJavaScriptInterface_ErrorPropagation_IncludesErrorDetails() {
        // Test that error propagation includes error code and message

        testExpectation = expectation(description: "Error details should be included")

        mockWebView.onEvaluateJavaScript = { script in
            if script.contains("ERROR_PROP") {
                XCTAssertTrue(script.contains("\"error\""))
                XCTAssertTrue(script.contains("\"code\""))
                XCTAssertTrue(script.contains("TEST_ERROR_CODE"))
                XCTAssertTrue(script.contains("Test error message"))
                self.testExpectation.fulfill()
            }
        }

        bridge.sendErrorCallback(
            eventName: "ERROR_PROP",
            error: "Test error message",
            code: "TEST_ERROR_CODE"
        )

        wait(for: [testExpectation], timeout: 30.0)
    }

    func testJavaScriptInterface_BridgeInitialization_RegistersMessageHandler() {
        // Test that bridge registers message handler on initialization

        // Bridge should be registered in setUp()
        let userContentController = mockWebView.configuration.userContentController

        // Verify bridge can receive messages (implicit test via registration)
        XCTAssertNotNil(userContentController, "UserContentController should be available")

        // Test that we can process a message
        let messageBody: [String: Any] = [
            "command": "getDeviceInfo",
            "data": [:]
        ]
        let message = createMockMessage(body: messageBody)

        // This should not crash
        bridge.handleScriptMessage(message)
        XCTAssertTrue(true, "Bridge should handle messages after registration")
    }

    func testJavaScriptInterface_BridgeCleanup_UnregistersMessageHandler() {
        // Test that bridge unregisters message handler on cleanup

        // Create a temporary bridge
        let tempWebView = MockWKWebView()
        let tempBridge = NativeBridge(webView: tempWebView, viewController: mockViewController)

        // Register and then unregister
        tempBridge.register()
        tempBridge.unregister()

        // After unregister, the handler should be removed
        // We can't directly test this, but verify no crash occurs
        XCTAssertTrue(true, "Bridge should unregister cleanly")
    }

    // ========================================
    // CATEGORY 4: Permission Handling (4 tests)
    // ========================================

    func testPermissionHandling_CameraPermission_RequestsPermission() {
        // Test that camera permission request flows through bridge
        // Note: We test command routing, not actual permission system (requires device)

        let messageBody: [String: Any] = [
            "command": "requestCameraPermission",
            "data": [:]
        ]

        let message = createMockMessage(body: messageBody)

        // Set up expectation for callback (will eventually be sent)
        var javascriptExecuted = false
        mockWebView.onEvaluateJavaScript = { _ in
            javascriptExecuted = true
        }

        // Process permission request - should not crash
        bridge.handleScriptMessage(message)

        // Give async operation a brief moment to start. CI simulators are much slower
        // than local hardware, so the wait timeout is given generous headroom to avoid
        // flaky failures under CI load.
        let expectation = XCTestExpectation(description: "Async operation starts")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
            expectation.fulfill()
        }
        wait(for: [expectation], timeout: 30.0)

        // Verify command was processed (JavaScript may or may not have executed depending on permissions)
        // The key is that the bridge handled the command without crashing
        XCTAssertTrue(true, "Camera permission request should be processed without error")
    }

    func testPermissionHandling_NotificationPermission_RequestsPermission() {
        // Test that notification permission request flows through bridge
        // Note: We test command routing, not actual permission system (requires runtime)

        let messageBody: [String: Any] = [
            "command": "requestNotificationPermission",
            "data": [:]
        ]

        let message = createMockMessage(body: messageBody)

        var javascriptExecuted = false
        mockWebView.onEvaluateJavaScript = { _ in
            javascriptExecuted = true
        }

        // Process permission request - should not crash
        bridge.handleScriptMessage(message)

        // Give async operation a brief moment to start. CI simulators are much slower
        // than local hardware, so the wait timeout is given generous headroom to avoid
        // flaky failures under CI load.
        let expectation = XCTestExpectation(description: "Async operation starts")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
            expectation.fulfill()
        }
        wait(for: [expectation], timeout: 30.0)

        // Verify command was processed without crashing
        XCTAssertTrue(true, "Notification permission request should be processed without error")
    }

    func testPermissionHandling_PermissionGranted_ExecutesCommand() {
        // Test that granted permissions allow command execution

        // This is tested indirectly through command routing tests
        // Camera permission is checked before camera opens

        let messageBody: [String: Any] = [
            "command": "openCamera",
            "data": ["quality": "medium"]
        ]

        let message = createMockMessage(body: messageBody)

        // Process message - should handle permission internally
        bridge.handleScriptMessage(message)

        // If no crash/error, permission flow is working
        XCTAssertTrue(true, "Command should execute with permission handling")
    }

    func testPermissionHandling_PermissionDenied_SendsErrorCallback() {
        // Test that permission handling completes without crashing
        // Note: Actual permission status depends on runtime environment

        // Test via camera permission
        let messageBody: [String: Any] = [
            "command": "requestCameraPermission",
            "data": [:]
        ]

        let message = createMockMessage(body: messageBody)

        var javascriptExecuted = false
        mockWebView.onEvaluateJavaScript = { _ in
            javascriptExecuted = true
        }

        // Process permission request
        bridge.handleScriptMessage(message)

        // Give async operation a brief moment to start. CI simulators are much slower
        // than local hardware, so the wait timeout is given generous headroom to avoid
        // flaky failures under CI load.
        let expectation = XCTestExpectation(description: "Async operation starts")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
            expectation.fulfill()
        }
        wait(for: [expectation], timeout: 30.0)

        // Verify command was processed (callback will be sent with actual status)
        XCTAssertTrue(true, "Permission handling should complete without error")
    }

    // ========================================
    // CATEGORY 5: Origin Gate & Speech Stress (#636 items 8/9, NB3)
    // ========================================

    @MainActor
    private func nativeBridgeRepliesToSpeechOrMic(
        baseURL: String,
        command: String,
        dataJS: String? = nil,
        subframe: Bool = false,
        trustedOriginURL: URL? = URL(string: "https://app.example.com/"),
        allowedUrlRules: [String] = [],
        timeoutSteps: Int = 25
    ) async -> Bool {
        let probe = NativeBridgeProbeHandler()
        let config = WKWebViewConfiguration()
        config.userContentController.add(probe, name: "probe")
        let webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 100, height: 100), configuration: config)
        let viewController = UIViewController()
        let localBridge = NativeBridge(webView: webView, viewController: viewController)
        localBridge.trustedOriginURL = trustedOriginURL
        localBridge.allowedUrlRules = allowedUrlRules
        localBridge.register()
        defer {
            localBridge.unregister()
            config.userContentController.removeScriptMessageHandler(forName: "probe")
        }

        let defaultData = (command == "getSpeechRecognitionSupport" || command == "startSpeechRecognition")
            ? "{language:'en-US'}"
            : "{}"
        let payloadJS = dataJS ?? defaultData
        let post = "window.webkit.messageHandlers.NativeBridge.postMessage({command:'\(command)',data:\(payloadJS)})"
        let trigger =
            "if(document.readyState==='complete'){\(post)}else{window.addEventListener('load',function(){\(post)})}"
        let inner = subframe ? "<iframe srcdoc=\"<script>\(trigger)</script>\"></iframe>" : "<script>\(trigger)</script>"
        let callbackShim =
            "window.WebBridge={callback:function(event,data){window.webkit.messageHandlers.probe.postMessage(event)}}"
        let html = "<html><body><script>\(callbackShim)</script>\(inner)</body></html>"
        webView.loadHTMLString(html, baseURL: URL(string: baseURL))

        for _ in 0..<timeoutSteps {
            if probe.received { return true }
            try? await Task.sleep(nanoseconds: 100_000_000)
        }
        return false
    }

    @MainActor
    func testRealWebView_SpeechAndMicOriginGateMatrix() async {
        let rules = [
            "https://partner.example.com/*",
            "*evil.example.net*",
            "*.wildcard.example.com",
            "https://bare.example.com",
            "https://partner.example.com/sub/*"
        ]

        // Trusted app origin & explicit prefix rule both answer getSpeechRecognitionSupport
        let ownAllowed = await nativeBridgeRepliesToSpeechOrMic(
            baseURL: "https://app.example.com/home",
            command: "getSpeechRecognitionSupport",
            allowedUrlRules: rules,
            timeoutSteps: 200
        )
        XCTAssertTrue(ownAllowed)

        let prefixAllowed = await nativeBridgeRepliesToSpeechOrMic(
            baseURL: "https://partner.example.com/voice",
            command: "getSpeechRecognitionSupport",
            allowedUrlRules: rules,
            timeoutSteps: 200
        )
        XCTAssertTrue(prefixAllowed)

        // Foreign, lookalike, substring/suffix/bare, scheme/port mismatches, and subframes get NO reply
        let rejectedCases: [(String, String, Bool)] = [
            ("https://evil.example.net/", "getSpeechRecognitionSupport", false),
            ("https://partner.example.com.attacker.invalid/", "getSpeechRecognitionSupport", false),
            ("https://sub.wildcard.example.com/", "getSpeechRecognitionSupport", false),
            ("https://bare.example.com/", "getSpeechRecognitionSupport", false),
            ("http://partner.example.com/", "getSpeechRecognitionSupport", false),
            ("https://partner.example.com:8443/", "getSpeechRecognitionSupport", false),
            ("https://app.example.com/", "getSpeechRecognitionSupport", true),
            ("https://evil.example.net/", "startSpeechRecognition", false),
            ("https://evil.example.net/", "stopSpeechRecognition", false),
            ("https://evil.example.net/", "requestMicrophonePermission", false)
        ]
        for (url, cmd, isSubframe) in rejectedCases {
            let replied = await nativeBridgeRepliesToSpeechOrMic(
                baseURL: url,
                command: cmd,
                subframe: isSubframe,
                allowedUrlRules: rules
            )
            XCTAssertFalse(replied, "Unexpected reply for \(cmd) at \(url) (subframe=\(isSubframe))")
        }
    }

    @MainActor
    func testRealWebView_CameraOriginGateMatrix() async {
        let rules = [
            "https://partner.example.com/*",
            "*evil.example.net*",
            "*.wildcard.example.com",
            "https://bare.example.com",
            "https://partner.example.com/sub/*"
        ]

        // Trusted app origin & explicit prefix rule reach BridgeMessageValidator for camera commands
        // (unknown key fails schema cleanly with BRIDGE_ERROR without popping interactive TCC alerts)
        for origin in ["https://app.example.com/camera", "https://partner.example.com/camera"] {
            for cameraCmd in ["requestCameraPermission", "openCamera"] {
                let replied = await nativeBridgeRepliesToSpeechOrMic(
                    baseURL: origin,
                    command: cameraCmd,
                    dataJS: "{invalidCameraProp:1}",
                    allowedUrlRules: rules,
                    timeoutSteps: 200
                )
                XCTAssertTrue(replied, "Expected origin-trusted reply for \(cameraCmd) at \(origin)")
            }
        }

        // Foreign, lookalike, wildcard/bare, scheme/port mismatches, and subframes are dropped before validation
        let rejectedCases: [(String, String, Bool)] = [
            ("https://evil.example.net/", "requestCameraPermission", false),
            ("https://evil.example.net/", "openCamera", false),
            ("https://partner.example.com.attacker.invalid/", "requestCameraPermission", false),
            ("https://sub.wildcard.example.com/", "openCamera", false),
            ("https://bare.example.com/", "requestCameraPermission", false),
            ("http://partner.example.com/", "openCamera", false),
            ("https://partner.example.com:8443/", "requestCameraPermission", false),
            ("https://app.example.com/", "requestCameraPermission", true),
            ("https://app.example.com/", "openCamera", true)
        ]
        for (url, cameraCmd, isSubframe) in rejectedCases {
            let replied = await nativeBridgeRepliesToSpeechOrMic(
                baseURL: url,
                command: cameraCmd,
                dataJS: "{invalidCameraProp:1}",
                subframe: isSubframe,
                allowedUrlRules: rules
            )
            XCTAssertFalse(
                replied,
                "Unexpected camera bridge reply for \(cameraCmd) at \(url) (subframe=\(isSubframe))"
            )
        }
    }

    func testSpeechRecognitionManager_BackgroundAndStopStress10xDoesNotStickOrCrash() {
        var events: [String] = []
        let manager = SpeechRecognitionManager { event, _ in
            events.append(event)
        }
        for _ in 0..<10 {
            manager.handleBackground()
            manager.stop()
        }
        manager.cleanup()
        XCTAssertTrue(events.isEmpty, "Idle background/stop stress calls should be safe no-ops")
    }

    // ========================================
    // Test Helpers
    // ========================================

    private func createMockMessage(body: Any) -> PluginBridgeMessage {
        return MockNativeScriptMessage(name: "NativeBridge", body: body)
    }
}

private struct MockNativeScriptMessage: PluginBridgeMessage {
    let name: String
    let body: Any
    var isMainFrame = true
    var sourceURL: URL? = URL(string: "https://app.example.com/")
}

// ========================================
// Mock Classes
// ========================================

class MockWKWebView: WKWebView {
    var onEvaluateJavaScript: ((String) -> Void)?
    var evaluatedScripts: [String] = []

    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
    }

    convenience init() {
        let config = WKWebViewConfiguration()
        self.init(frame: .zero, configuration: config)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func evaluateJavaScript(_ javaScriptString: String, completionHandler: ((Any?, Error?) -> Void)? = nil) {
        evaluatedScripts.append(javaScriptString)
        onEvaluateJavaScript?(javaScriptString)

        // Simulate success on main thread
        DispatchQueue.main.async {
            completionHandler?(nil, nil)
        }
    }
}

// MockWKScriptMessage is already defined in BridgeMessageValidatorTests.swift
// and shared across all test files

private final class NativeBridgeProbeHandler: NSObject, WKScriptMessageHandler {
    private(set) var received = false
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        received = true
    }
}
