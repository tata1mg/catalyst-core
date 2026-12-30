import AppKit
import CatalystCoreLogic
import WebKit

/// The web view: where it may go, what it may ask for, and what the menu does to it.
@MainActor
final class PageController: NSObject {
    let webView: WKWebView
    private let startURL: URL
    private let bridge: MacBridge
    /// The window's view controller, so that sheets and plugins have one to present from.
    private let host = NSViewController()
    private var lastURL: URL
    private var retryTimer: Timer?
    /// Between a navigation the window agreed to and its first byte. What comes in between is a redirect of it.
    private var isLoading = false
    private var splash: MacSplash?
    private weak var window: NSWindow?

    init(startURL: URL) {
        self.startURL = startURL
        lastURL = startURL
        bridge = MacBridge(appURL: startURL)
        let configuration = WKWebViewConfiguration()
        bridge.register(in: configuration.userContentController)
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        host.view = webView
        bridge.connect(to: webView, in: host) { [weak self] url in self?.go(to: url) }
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        #if DEBUG
        webView.isInspectable = true
        #endif
    }

    func attach(to window: NSWindow) {
        self.window = window
        // A window takes the size of the view controller it is given.
        webView.frame = window.contentRect(forFrameRect: window.frame)
        window.contentViewController = host
        splash = MacSplash(over: webView)
        bridge.watchTitleBar(of: window)
    }

    /// The first page: the app's start page, or the one a link opened the app with.
    func load(_ link: URL? = nil) {
        go(to: link.flatMap { DeepLink.target(of: $0, appURL: startURL) } ?? startURL)
    }

    /// Brings the window to the front on a page of the app, whatever it was showing or loading.
    private func go(to url: URL) {
        window?.makeKeyAndOrderFront(nil)
        stopRetrying()
        lastURL = url
        var request = URLRequest(url: url)
        if !ConfigConstants.appInfo.isEmpty { request.setValue(ConfigConstants.appInfo, forHTTPHeaderField: "X-App-Info") }
        // The server renders the first page with its insets, as for the phones.
        for (edge, value) in bridge.safeArea { request.setValue(String(value), forHTTPHeaderField: "X-Safe-Area-\(edge.capitalized)") }
        webView.load(request)
    }

    // MARK: - Menu

    @objc func reload() {
        if retryTimer != nil || webView.url == nil {
            stopRetrying()
            webView.load(URLRequest(url: lastURL))
        } else {
            webView.reload()
        }
    }

    @objc func goBack() { webView.goBack() }
    @objc func goForward() { webView.goForward() }
    @objc func actualSize() { webView.pageZoom = 1 }
    @objc func zoomIn() { webView.pageZoom = min(webView.pageZoom * 1.1, 3) }
    @objc func zoomOut() { webView.pageZoom = max(webView.pageZoom / 1.1, 0.5) }

    /// The page hears "catalyst:settings" and can open its own dialog (preventDefault); otherwise the window goes to
    /// mac.settingsPath. The path was checked when the app was built and holds no quotes.
    @objc func openSettings() {
        window?.makeKeyAndOrderFront(nil)
        webView.evaluateJavaScript("""
        if (window.dispatchEvent(new CustomEvent("catalyst:settings", { cancelable: true })))
            window.location.assign("\(MacConfig.settingsPath)");
        """)
    }

    /// A link in one of mac.urlSchemes, while the app is open. The page hears "catalyst:open-url" and can go there
    /// itself (preventDefault), without a new load; otherwise the window goes there.
    func open(_ link: URL) {
        window?.makeKeyAndOrderFront(nil)
        guard let target = DeepLink.target(of: link, appURL: startURL) else { return }
        guard let current = webView.url, isAppOrigin(current), !webView.isLoading else {
            return go(to: target)
        }
        webView.callAsyncJavaScript("""
        const { pathname, search, hash } = new URL(target);
        const path = pathname + search + hash;
        if (window.dispatchEvent(new CustomEvent("catalyst:open-url", { cancelable: true, detail: { url, path } })))
            window.location.assign(target);
        """, arguments: ["url": link.absoluteString, "target": target.absoluteString], in: nil, in: .page)
    }

    // MARK: - Failed loads

    /// Shows the app's offline page and asks for the address again until it answers: the server of a local app may
    /// start after the app does.
    private func loadFailed() {
        if let offline = Bundle.main.url(forResource: "offline", withExtension: "html") {
            webView.loadFileURL(offline, allowingReadAccessTo: offline)
        } else {
            let host = lastURL.host ?? ""
            webView.loadHTMLString(
                "<meta name=color-scheme content='light dark'><body style='font:15px system-ui;display:grid;place-items:center;height:90vh'>Cannot reach \(host). Trying again.",
                baseURL: nil
            )
        }
        guard retryTimer == nil else { return }
        retryTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.retry() }
        }
    }

    private func retry() {
        URLSession.shared.dataTask(with: URLRequest(url: lastURL, timeoutInterval: 2)) { [weak self] _, response, _ in
            guard response != nil else { return }
            DispatchQueue.main.async {
                guard let self, self.retryTimer != nil else { return }
                self.reload()
            }
        }.resume()
    }

    private func stopRetrying() {
        retryTimer?.invalidate()
        retryTimer = nil
    }
}

// MARK: - Where the page may go

extension PageController: WKNavigationDelegate {
    private func isAppOrigin(_ url: URL) -> Bool {
        PluginBridgeOriginPolicy.normalizedOrigin(of: url) == PluginBridgeOriginPolicy.normalizedOrigin(of: startURL)
    }

    /// Whether an address belongs in the window. With accessControl on, its list decides, as on the phones.
    private func belongsInWindow(_ url: URL) -> Bool {
        isAppOrigin(url) || (URLWhitelistManager.shared.isAccessControlEnabled && URLWhitelistManager.shared.isUrlAllowed(url))
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else { return decisionHandler(.allow) }
        if action.shouldPerformDownload { return decisionHandler(.download) }
        if scheme == "catalyst" {
            // catalyst://retry, the button of the offline page.
            decisionHandler(.cancel)
            return reload()
        }
        if ["mailto", "tel", "sms"].contains(scheme) {
            decisionHandler(.cancel)
            NSWorkspace.shared.open(url)
            return
        }
        guard scheme == "http" || scheme == "https" else { return decisionHandler(.allow) }
        // A new window is answered in createWebViewWith.
        guard let frame = action.targetFrame else { return decisionHandler(.allow) }

        let restricted = URLWhitelistManager.shared.isAccessControlEnabled
        if !frame.isMainFrame {
            return decisionHandler(!restricted || belongsInWindow(url) ? .allow : .cancel)
        }
        // A clicked link to a website leaves for the default browser. A script, or a redirect from the app's own
        // page (signing in), may take the window along, unless accessControl says otherwise. WebKit reports the
        // redirect of a clicked link as another click.
        if !belongsInWindow(url), restricted || (action.navigationType == .linkActivated && !isLoading) {
            decisionHandler(.cancel)
            NSWorkspace.shared.open(url)
            return
        }
        lastURL = url
        isLoading = true
        decisionHandler(.allow)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor response: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        isLoading = false
        if webView.url?.scheme?.hasPrefix("http") == true { stopRetrying() }
        bridge.pageChanged()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        splash?.pageFinished()
        splash = nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        isLoading = false
        let error = error as NSError
        // Cancelled, or turned into a download: the page that was there still is.
        if error.code == NSURLErrorCancelled || error.domain == "WebKitErrorDomain" { return }
        loadFailed()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }
}

// MARK: - Downloads

extension PageController: WKDownloadDelegate {
    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.begin { answer in
            guard answer == .OK, let url = panel.url else { return completionHandler(nil) }
            // The panel has asked about replacing; WebKit refuses a file that exists.
            try? FileManager.default.removeItem(at: url)
            completionHandler(url)
        }
    }
}

// MARK: - What the page may ask for

extension PageController: WKUIDelegate {
    /// target="_blank" and window.open: the app's own pages open in the window, a website in the default browser.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        guard let url = action.request.url, ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return nil }
        if belongsInWindow(url) { webView.load(action.request) } else { NSWorkspace.shared.open(url) }
        return nil
    }

    /// getUserMedia. macOS asks the person itself, once, so WebKit's own question is skipped for the app's page.
    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        let trusted = MediaPermissionPolicy.isTrustedOrigin(
            origin: origin.originURL,
            appURL: startURL,
            allowedUrlRules: ConfigConstants.allowedUrls,
            isMainFrame: frame.isMainFrame
        )
        decisionHandler(trusted ? .grant : .deny)
    }

    /// navigator.geolocation, with WEBVIEW_CONFIG.location.enabled. macOS then asks the person. WebKit has this question
    /// from macOS 27 on; before that it refuses the page itself. Named by its selector for the SDKs without it.
    @objc(webView:requestGeolocationPermissionForOrigin:initiatedByFrame:decisionHandler:)
    func webView(
        _ webView: WKWebView,
        requestGeolocationPermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        let trusted = MediaPermissionPolicy.isTrustedOrigin(
            origin: origin.originURL,
            appURL: startURL,
            allowedUrlRules: ConfigConstants.allowedUrls,
            isMainFrame: frame.isMainFrame
        )
        decisionHandler(MacConfig.locationEnabled && trusted ? .grant : .deny)
    }

    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        present(panel) { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        ask(message, buttons: ["OK"]) { _ in completionHandler() }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        ask(message, buttons: ["OK", "Cancel"], completion: completionHandler)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        let field = NSTextField(string: defaultText ?? "")
        field.frame = NSRect(x: 0, y: 0, width: 260, height: 24)
        ask(prompt, buttons: ["OK", "Cancel"], accessory: field) { completionHandler($0 ? field.stringValue : nil) }
    }

    private func ask(_ message: String, buttons: [String], accessory: NSView? = nil, completion: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.accessoryView = accessory
        buttons.forEach { alert.addButton(withTitle: $0) }
        guard let window, window.isVisible else { return completion(alert.runModal() == .alertFirstButtonReturn) }
        alert.beginSheetModal(for: window) { completion($0 == .alertFirstButtonReturn) }
    }

    private func present(_ panel: NSOpenPanel, completion: @escaping (NSApplication.ModalResponse) -> Void) {
        guard let window, window.isVisible else { return panel.begin(completionHandler: completion) }
        panel.beginSheetModal(for: window, completionHandler: completion)
    }
}
