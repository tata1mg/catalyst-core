import CatalystCoreLogic
import Combine
import SwiftUI
import WebKit

/// What SplashView.swift watches of a load. The iPhone app's class of this name also keeps its insets and history.
@MainActor
public final class WebViewModel: ObservableObject {
    @Published var loadingProgress = 0.0
    @Published var isLoading = true
    @Published var hasFinishedInitialLoad = false
}

/// The splash screen of the iPhone app (WEBVIEW_CONFIG.splashScreen) over the web view, until the first page is there.
@MainActor
final class MacSplash {
    private let model = WebViewModel()
    private var progress: AnyCancellable?

    init?(over webView: WKWebView) {
        guard ConfigConstants.splashScreenEnabled else { return nil }
        // Without it the empty view would still take the clicks.
        let gone = Gone()
        let cover = NSHostingView(rootView: SplashView(webViewModel: model) { gone.cover?.removeFromSuperview() })
        gone.cover = cover
        cover.sizingOptions = []
        cover.frame = webView.bounds
        cover.autoresizingMask = [.width, .height]
        webView.addSubview(cover)
        progress = webView.publisher(for: \.estimatedProgress).sink { [model] in model.loadingProgress = $0 }
    }

    /// The first page, or the page that says the server is away, has loaded.
    func pageFinished() {
        guard progress != nil else { return }
        progress = nil
        model.loadingProgress = 1
        model.isLoading = false
        model.hasFinishedInitialLoad = true
    }

    private final class Gone { weak var cover: NSView? }
}
