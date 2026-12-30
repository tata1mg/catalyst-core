@testable import CatalystCoreLogic
@testable import MacShell
import WebKit
import XCTest

/// An answer that comes when its page is gone must not reach the page that is there now.
@MainActor
final class LateAnswerTests: XCTestCase {
    override func setUp() async throws { _ = NSApplication.shared }

    // MARK: - Google

    /// Google's side: the pages that were opened, and the token requests that wait for an answer.
    private final class Google {
        var pages: [(url: URL, answer: (URL?, Error?) -> Void)] = []
        var exchanges: [CheckedContinuation<Data, Never>] = []

        /// The person signed in on page `index`.
        func signIn(_ index: Int) {
            let state = URLComponents(url: pages[index].url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "state" }?.value ?? ""
            pages[index].answer(URL(string: "com.googleusercontent.apps.ios:/oauth2callback?code=c&state=\(state)"), nil)
        }

        func sendToken(_ token: String, to index: Int) {
            exchanges[index].resume(returning: Data("{\"id_token\":\"\(token)\"}".utf8))
        }
    }

    func testAGoogleTokenOnlyReachesThePageThatAskedForIt() async {
        let google = Google()
        let signIn = MacGoogleSignIn()
        signIn.openPage = { url, _, done in
            google.pages.append((url, done))
            return {}
        }
        signIn.fetch = { _ in await withCheckedContinuation { google.exchanges.append($0) } }

        var first: [String] = []
        var second: [String] = []
        signIn.start(nil, in: nil) { first.append(Self.describe($0)) }
        google.signIn(0)
        await until { google.exchanges.count == 1 }

        // The page changes while Google answers, and the next one starts a sign-in of its own.
        signIn.cancel()
        signIn.start(nil, in: nil) { second.append(Self.describe($0)) }
        google.sendToken("old", to: 0)
        await settle()
        XCTAssertEqual(first, [])
        XCTAssertEqual(second, [])

        google.signIn(1)
        await until { google.exchanges.count == 2 }
        guard google.exchanges.count == 2 else { return }
        google.sendToken("new", to: 1)
        await until { !second.isEmpty }
        XCTAssertEqual(first, [])
        XCTAssertEqual(second, ["new"])
    }

    private static func describe(_ result: Result<[String: Any], GoogleOAuth.Failure>) -> String {
        switch result {
        case .success(let person): person["idToken"] as? String ?? ""
        case .failure(let failure): "\(failure)"
        }
    }

    // MARK: - Camera

    func testALateCameraAnswerIsNotForTheNextPage() async throws {
        let late = try await cameraEvents(pageChanges: true)
        XCTAssertEqual(late, [])
        // The same answer, with its page still there.
        let inTime = try await cameraEvents(pageChanges: false)
        XCTAssertEqual(inTime, ["CAMERA_PERMISSION_STATUS", "ON_CAMERA_ERROR"])
    }

    /// What the page hears when the person says no to the camera.
    private func cameraEvents(pageChanges: Bool) async throws -> [String] {
        let app = try XCTUnwrap(URL(string: ConfigConstants.url))
        let bridge = MacBridge(appURL: app)
        var answer: ((Bool) -> Void)?
        bridge.cameraAccess.isAttached = { true }
        bridge.cameraAccess.ask = { answer = $0 }

        let configuration = WKWebViewConfiguration()
        bridge.register(in: configuration.userContentController)
        let webView = WKWebView(frame: .zero, configuration: configuration)
        let host = NSViewController()
        host.view = webView
        bridge.connect(to: webView, in: host) { _ in }
        webView.loadHTMLString("<script>window.events = []; window.WebBridge = { callback: (name) => events.push(name) }</script>", baseURL: app)
        await until { !webView.isLoading && webView.url != nil }
        _ = try await webView.evaluateJavaScript("webkit.messageHandlers.NativeBridge.postMessage({ command: 'openCamera' }); 1")
        await until { answer != nil }

        if pageChanges { bridge.pageChanged() }
        try XCTUnwrap(answer)(false)
        await settle()
        return try await webView.evaluateJavaScript("events") as? [String] ?? []
    }

    // MARK: - Waiting

    private func until(_ condition: () -> Bool, line: UInt = #line) async {
        for _ in 0 ..< 500 where !condition() { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertTrue(condition(), "waited 5 seconds", line: line)
    }

    /// Long enough for an answer that should not come.
    private func settle() async { try? await Task.sleep(for: .milliseconds(300)) }
}
