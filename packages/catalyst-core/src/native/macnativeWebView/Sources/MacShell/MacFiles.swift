import AppKit
import CatalystCoreLogic
import UniformTypeIdentifiers
import WebKit

/// useIntent's openFile on a Mac: downloads the file and opens it in the app that owns its type. The web view does the
/// download, so a file behind a sign-in opens too.
@MainActor
final class MacFiles: NSObject {
    struct Failure: Error {
        let message: String
        let code: String
    }

    private struct Request {
        let mimeType: String?
        var file: URL?
        let completion: (Result<URL, Failure>) -> Void
    }

    private var requests: [WKDownload: Request] = [:]
    /// Hands a downloaded file to its app. Tests replace it, so that nothing opens.
    var openDocument: (URL, @escaping (Error?) -> Void) -> Void = { file, done in
        NSWorkspace.shared.open(file, configuration: NSWorkspace.OpenConfiguration()) { _, error in done(error) }
    }

    /// `params` is "url|type", as the page sends it on every platform.
    func open(_ params: String?, in webView: WKWebView, completion: @escaping (Result<URL, Failure>) -> Void) {
        let parts = (params ?? "").components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
        let url = URL(string: parts[0])
        if let failure = Self.refusal(of: url) { return completion(.failure(failure)) }
        guard let url else { return }
        let request = Request(mimeType: parts.count > 1 ? parts[1] : nil, completion: completion)
        webView.startDownload(using: URLRequest(url: url)) { [weak self] download in
            self?.requests[download] = request
            download.delegate = self
        }
    }

    /// Why a file may not come from this address, or nil.
    private static func refusal(of url: URL?) -> Failure? {
        guard let url, ["http", "https"].contains(url.scheme?.lowercased() ?? "") else {
            return Failure(message: "Only http and https files can be opened", code: "INVALID_URL_SCHEME")
        }
        guard URLWhitelistManager.shared.isUrlAllowed(url) else {
            return Failure(message: "Unable to process request. URL violates whitelisting protocols", code: "WHITELIST_VIOLATION")
        }
        return nil
    }

    /// A page may open documents, not start programs.
    nonisolated static func isProgram(_ file: URL) -> Bool {
        let type = UTType(filenameExtension: file.pathExtension) ?? .data
        let programs: [UTType] = [.executable, .application, .applicationBundle, .script, .shellScript, .package]
        let others = ["command", "tool", "terminal", "pkg", "mpkg", "dmg", "workflow", "fileloc", "inetloc", "jar", "prefpane"]
        return programs.contains { type.conforms(to: $0) } || others.contains(file.pathExtension.lowercased())
    }

    private func finish(_ download: WKDownload, _ result: Result<URL, Failure>) {
        requests.removeValue(forKey: download)?.completion(result)
    }

    private func open(_ file: URL, for download: WKDownload) {
        // As for any downloaded file, macOS asks before it runs something that hides in it.
        var values = URLResourceValues()
        values.quarantineProperties = [kLSQuarantineTypeKey as String: kLSQuarantineTypeOtherDownload]
        var marked = file
        try? marked.setResourceValues(values)
        openDocument(file) { [weak self] error in
            DispatchQueue.main.async {
                self?.finish(download, error.map {
                    .failure(Failure(message: "Failed to open the file: \($0.localizedDescription)", code: "OPEN_FILE_FAILED"))
                } ?? .success(file))
            }
        }
    }
}

extension MacFiles: WKDownloadDelegate {
    /// A server can send the download on to another address, more than once. Each is checked before it is asked.
    func download(
        _ download: WKDownload,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        decisionHandler: @escaping (WKDownload.RedirectPolicy) -> Void
    ) {
        if let failure = Self.refusal(of: request.url) {
            finish(download, .failure(failure))
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        func refuse(_ message: String, _ code: String) {
            finish(download, .failure(Failure(message: message, code: code)))
            completionHandler(nil)
        }
        if let status = (response as? HTTPURLResponse)?.statusCode, !(200 ..< 300).contains(status) {
            return refuse("Download failed: the server answered \(status)", "DOWNLOAD_ERROR")
        }
        var name = suggestedFilename
        if (name as NSString).pathExtension.isEmpty,
           let type = (requests[download]?.mimeType ?? response.mimeType).flatMap({ UTType(mimeType: $0) }),
           let ending = type.preferredFilenameExtension {
            name += ".\(ending)"
        }
        // A folder per file, in one that macOS empties: the other app gets the name the file has.
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = folder.appendingPathComponent(name)
        if Self.isProgram(file) { return refuse("\(name) is a program, not a document", "UNSUPPORTED_FILE_TYPE") }
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        } catch {
            return refuse("Failed to process downloaded file", "FILE_PROCESSING_ERROR")
        }
        requests[download]?.file = file
        completionHandler(file)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = requests[download]?.file else { return }
        open(file, for: download)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        finish(download, .failure(Failure(message: "Download failed: \(error.localizedDescription)", code: "DOWNLOAD_ERROR")))
    }
}
