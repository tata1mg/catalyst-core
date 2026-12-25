import Foundation
import UniformTypeIdentifiers

/// The web app inside a bundled build (WEBVIEW_CONFIG.bundled): answers every request to
/// catalyst-app://localhost from a folder in the app, the way the app's server would, so
/// nothing here touches the network.
///
/// What a game or a form saves belongs to this address, so it must never change
/// (nativeConfig.js BUNDLED_ORIGINS). WebKit keeps http and https for itself, so the scheme is
/// our own, and it counts localhost as a secure page, which sharing and the clipboard need.
public struct BundledApp {
    public static let scheme = "catalyst-app"

    public struct Response {
        public let status: Int
        public let headers: [String: String]
        public let body: Data
    }

    private let root: URL

    public init(root: URL) {
        self.root = root.standardizedFileURL
    }

    /// True for an address the bundled app answers itself.
    public static func owns(_ url: URL) -> Bool {
        url.scheme?.lowercased() == scheme
    }

    /// The answer to a request for one of the app's own files. A page address such as /levels/4
    /// gets index.html, whose router opens the page.
    ///
    /// - Parameter safeArea: the insets of this device, for a page.
    public func respond(to request: URLRequest, safeArea: [String: Int]) -> Response {
        let path = (request.url?.path ?? "").trimmingCharacters(in: ["/"])
        let isPage = request.value(forHTTPHeaderField: "Accept")?.contains("text/html") == true
        let isHead = request.httpMethod == "HEAD"
        guard isHead || request.httpMethod == "GET" else { return notFound }

        let response: Response
        if !path.isEmpty, path != Self.index, let file = read(path) {
            response = fileResponse(path, file, range: request.value(forHTTPHeaderField: "Range"))
        } else if isPage || path == Self.index, let html = read(Self.index) {
            let page = Self.withSafeArea(String(decoding: html, as: UTF8.self), safeArea)
            let headers = ["Content-Type": "text/html; charset=utf-8"]
            response = Response(status: 200, headers: headers, body: Data(page.utf8))
        } else {
            return notFound
        }
        return isHead ? Response(status: response.status, headers: response.headers, body: Data()) : response
    }

    /// The file at this path, or nil when there is none inside the app's own folder.
    private func read(_ path: String) -> Data? {
        let file = root.appendingPathComponent(path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/") else { return nil }
        return try? Data(contentsOf: file, options: .mappedIfSafe)
    }

    /// Audio and video ask for a range so that they can seek.
    private func fileResponse(_ path: String, _ file: Data, range: String?) -> Response {
        let mimeType = Self.mimeType(of: path)
        var headers = ["Content-Type": Self.isText(mimeType) ? "\(mimeType); charset=utf-8" : mimeType]
        guard let bytes = Self.range(range, length: file.count) else {
            headers["Content-Length"] = String(file.count)
            return Response(status: 200, headers: headers, body: file)
        }
        headers["Content-Length"] = String(bytes.count)
        headers["Accept-Ranges"] = "bytes"
        headers["Content-Range"] = "bytes \(bytes.lowerBound)-\(bytes.upperBound)/\(file.count)"
        return Response(status: 206, headers: headers, body: file.subdata(in: Range(bytes)))
    }

    private var notFound: Response {
        Response(status: 404, headers: ["Content-Type": "text/plain; charset=utf-8"], body: Data())
    }

    // MARK: - Helpers

    private static let index = "index.html"
    private static let safeAreaPattern = #"window\.__SAFE_AREA_INITIAL__ = \{[^}]*\}"#

    // Listed because the system's own table has gaps, and a browser refuses a script or a
    // stylesheet that comes with the wrong type.
    private static let mimeTypes = [
        "html": "text/html",
        "js": "text/javascript",
        "mjs": "text/javascript",
        "css": "text/css",
        "json": "application/json",
        "webmanifest": "application/manifest+json",
        "wasm": "application/wasm",
        "svg": "image/svg+xml",
        "webp": "image/webp",
        "avif": "image/avif",
        "woff": "font/woff",
        "woff2": "font/woff2",
        "ttf": "font/ttf",
        "otf": "font/otf",
        "glb": "model/gltf-binary",
        "gltf": "model/gltf+json"
    ]

    static func mimeType(of path: String) -> String {
        let name = (path as NSString).pathExtension.lowercased()
        return mimeTypes[name] ?? UTType(filenameExtension: name)?.preferredMIMEType ?? "application/octet-stream"
    }

    static func isText(_ mimeType: String) -> Bool {
        mimeType.hasPrefix("text/") || mimeType.hasSuffix("json") || mimeType.hasSuffix("xml")
    }

    /// The bytes a Range header (`bytes=0-`, `bytes=0-99`, `bytes=-99`) asks for in a file of
    /// `length` bytes.
    static func range(_ header: String?, length: Int) -> ClosedRange<Int>? {
        guard let header, header.hasPrefix("bytes=") else { return nil }
        let ends = header.dropFirst("bytes=".count).split(separator: "-", omittingEmptySubsequences: false)
        guard ends.count == 2 else { return nil }
        let from = Int(ends[0])
        let to = Int(ends[1])
        guard from != nil || to != nil else { return nil }
        let start = from ?? max(0, length - (to ?? 0))
        let end = from == nil ? length - 1 : min(to ?? length - 1, length - 1)
        return start <= end ? start...end : nil
    }

    /// The page with this device's safe area in it, as the server writes it.
    static func withSafeArea(_ html: String, _ safeArea: [String: Int]) -> String {
        guard let found = html.range(of: safeAreaPattern, options: .regularExpression) else { return html }
        let insets = ["top", "right", "bottom", "left"].map { "\"\($0)\":\(safeArea[$0] ?? 0)" }.joined(separator: ",")
        return html.replacingCharacters(in: found, with: "window.__SAFE_AREA_INITIAL__ = {\(insets)}")
    }
}
