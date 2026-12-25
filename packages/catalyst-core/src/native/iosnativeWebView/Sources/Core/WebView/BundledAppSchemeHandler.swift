import CatalystCoreLogic
import WebKit

/// Gives the WebView the pages and files of a bundled app (see BundledApp).
@MainActor
final class BundledAppSchemeHandler: NSObject, WKURLSchemeHandler {
    private let app = BundledApp(root: Bundle.main.bundleURL.appendingPathComponent("bundled"))
    private let viewModel: WebViewModel

    init(viewModel: WebViewModel) {
        self.viewModel = viewModel
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else { return }
        // The first page is asked for before the window has told anyone its safe area.
        viewModel.calculateSafeAreaInsets()
        let safeArea = viewModel.safeAreaInsets.toDict().compactMapValues { $0 as? Int }
        let response = app.respond(to: urlSchemeTask.request, safeArea: safeArea)
        #if DEBUG
        if response.status == 404 { logWithTimestamp("Not in the bundled app: \(url.path)") }
        #endif
        urlSchemeTask.didReceive(HTTPURLResponse(
            url: url,
            statusCode: response.status,
            httpVersion: "HTTP/1.1",
            headerFields: response.headers
        )!)
        urlSchemeTask.didReceive(response.body)
        urlSchemeTask.didFinish()
    }

    // Every answer is complete before start returns, so there is nothing left to stop.
    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}
