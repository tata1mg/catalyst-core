@testable import CatalystCoreLogic
@testable import MacShell
import WebKit
import XCTest

/// openFile against a server on this Mac. "localhost" is on the allowlist; "127.0.0.1", the same server, is not.
@MainActor
final class MacFilesTests: XCTestCase {
    private var server: TestServer!
    private var opened: [URL] = []

    override func setUp() async throws {
        _ = NSApplication.shared
        server = try await TestServer()
        opened = []
        URLWhitelistManager.shared.testInitialize(enabled: true, allowedUrls: ["http://localhost:\(server.port)/*"])
    }

    override func tearDown() async throws {
        server.stop()
        URLWhitelistManager.shared.testInitialize(enabled: false, allowedUrls: [])
    }

    private func address(_ path: String, host: String = "localhost") -> String { "http://\(host):\(server.port)\(path)" }

    /// The error code, or nil when the file was handed to an app.
    private func open(_ path: String, type: String? = nil) async -> String? {
        let files = MacFiles()
        files.openDocument = { [weak self] file, done in
            self?.opened.append(file)
            done(nil)
        }
        let webView = WKWebView()
        let params = address(path) + (type.map { "|\($0)" } ?? "")
        let result: Result<URL, MacFiles.Failure> = await withCheckedContinuation { answer in
            files.open(params, in: webView) { answer.resume(returning: $0) }
        }
        if case .failure(let failure) = result { return failure.code }
        return nil
    }

    func testFollowsRedirectsToAllowedAddresses() async {
        server["/a"] = .redirect(to: address("/b"))
        server["/b"] = .redirect(to: address("/c.txt"))
        server["/c.txt"] = .init(headers: ["Content-Type: text/plain"])
        let code = await open("/a")
        XCTAssertNil(code)
        XCTAssertEqual(opened.map(\.lastPathComponent), ["c.txt"])
    }

    func testStopsAtTheFirstRedirectToAnotherAddress() async {
        server["/a"] = .redirect(to: address("/b"))
        server["/b"] = .redirect(to: address("/c", host: "127.0.0.1"))
        // Back on the allowlist: the last address alone does not show where the file has been.
        server["/c"] = .redirect(to: address("/d.txt"))
        server["/d.txt"] = .init(headers: ["Content-Type: text/plain"])
        let code = await open("/a")
        XCTAssertEqual(code, "WHITELIST_VIOLATION")
        XCTAssertEqual(opened, [])
        XCTAssertEqual(server.requests, ["localhost/a", "localhost/b"])
    }

    func testKeepsTheFileInItsOwnFolder() async {
        for (index, name) in ["../../up.txt", "/tmp/up.txt", "..", "a/../../up.txt", "%2e%2e%2f%2e%2e%2fup.txt"].enumerated() {
            server["/\(index)"] = .init(headers: ["Content-Type: text/plain", "Content-Disposition: attachment; filename=\"\(name)\""])
            opened = []
            let code = await open("/\(index)")
            XCTAssertNil(code, name)
            let folder = opened.first?.standardizedFileURL.deletingLastPathComponent()
            XCTAssertNotNil(folder.flatMap { UUID(uuidString: $0.lastPathComponent) }, "\(name) became \(opened)")
        }
    }

    func testDoesNotOpenPrograms() async {
        server["/a.command"] = .init(body: "#!/bin/sh")
        server["/tool"] = .init(headers: ["Content-Type: application/octet-stream"], body: "#!/bin/sh")
        let named = await open("/a.command")
        let typed = await open("/tool", type: "application/x-apple-diskimage")
        XCTAssertEqual([named, typed], ["UNSUPPORTED_FILE_TYPE", "UNSUPPORTED_FILE_TYPE"])
        XCTAssertEqual(opened, [])
    }

    /// Without an ending nothing says it is a program. It must not be one macOS would start either.
    func testAProgramWithoutAnEndingCannotRun() async throws {
        server["/tool"] = .init(headers: ["Content-Type: application/octet-stream"], body: "#!/bin/sh")
        let code = await open("/tool")
        XCTAssertNil(code)
        let file = try XCTUnwrap(opened.first)
        XCTAssertFalse(FileManager.default.isExecutableFile(atPath: file.path))
        XCTAssertNotEqual(try file.resourceValues(forKeys: [.contentTypeKey]).contentType, .unixExecutable)
    }
}
