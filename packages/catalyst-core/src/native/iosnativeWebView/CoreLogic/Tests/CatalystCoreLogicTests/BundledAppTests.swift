import XCTest
@testable import CatalystCoreLogic

final class BundledAppTests: XCTestCase {
    private var root: URL!
    private var app: BundledApp!

    override func setUpWithError() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("bundled-\(UUID().uuidString)")
        root = folder.appendingPathComponent("bundled")
        let assets = root.appendingPathComponent("assets")
        try FileManager.default.createDirectory(at: assets, withIntermediateDirectories: true)
        try Data("<script>window.__SAFE_AREA_INITIAL__ = {\"top\":0}</script>".utf8)
            .write(to: root.appendingPathComponent("index.html"))
        try Data("0123456789".utf8).write(to: assets.appendingPathComponent("song.mp3"))
        try Data("let a = 1".utf8).write(to: assets.appendingPathComponent("my level.js"))
        try Data("secret".utf8).write(to: folder.appendingPathComponent("outside.txt"))
        app = BundledApp(root: root)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: root.deletingLastPathComponent())
    }

    private func get(_ path: String, _ headers: [String: String] = [:], method: String = "GET") -> BundledApp.Response {
        var request = URLRequest(url: URL(string: "catalyst-app://localhost\(path)")!)
        request.httpMethod = method
        headers.forEach { request.setValue($1, forHTTPHeaderField: $0) }
        return app.respond(to: request, safeArea: ["top": 59, "bottom": 34])
    }

    private let page = ["Accept": "text/html,application/xhtml+xml,*/*;q=0.8"]

    func testPagesGetIndexHtmlWithTheSafeArea() {
        for path in ["/", "/levels/4", "/index.html"] {
            let response = get(path, page)
            XCTAssertEqual(response.status, 200, path)
            XCTAssertEqual(response.headers["Content-Type"], "text/html; charset=utf-8")
            XCTAssertEqual(
                String(decoding: response.body, as: UTF8.self),
                "<script>window.__SAFE_AREA_INITIAL__ = {\"top\":59,\"right\":0,\"bottom\":34,\"left\":0}</script>"
            )
        }
    }

    func testFilesGetTheirType() {
        let script = get("/assets/my%20level.js?v=2")
        XCTAssertEqual(script.status, 200)
        XCTAssertEqual(script.headers["Content-Type"], "text/javascript; charset=utf-8")
        XCTAssertEqual(String(decoding: script.body, as: UTF8.self), "let a = 1")
        XCTAssertEqual(get("/assets/song.mp3").headers["Content-Type"], "audio/mpeg")
        XCTAssertEqual(BundledApp.mimeType(of: "taw.webmanifest"), "application/manifest+json")
        XCTAssertEqual(BundledApp.mimeType(of: "notes"), "application/octet-stream")
    }

    func testAMissingFileIsNotAPage() {
        XCTAssertEqual(get("/assets/gone.js", ["Accept": "*/*"]).status, 404)
        XCTAssertEqual(get("/levels/4", page, method: "POST").status, 404)
        XCTAssertEqual(get("/assets", ["Accept": "*/*"]).status, 404)
    }

    func testNothingOutsideTheFolderIsRead() {
        XCTAssertEqual(get("/%2e%2e%2foutside.txt", ["Accept": "*/*"]).status, 404)
        XCTAssertEqual(get("/assets/..%2f..%2foutside.txt", ["Accept": "*/*"]).status, 404)
    }

    func testRanges() {
        func part(_ range: String) -> String {
            let response = get("/assets/song.mp3", ["Range": range])
            let body = String(decoding: response.body, as: UTF8.self)
            return "\(response.status) \(response.headers["Content-Range"] ?? "-") \(body)"
        }
        XCTAssertEqual(part("bytes=0-1"), "206 bytes 0-1/10 01")
        XCTAssertEqual(part("bytes=4-"), "206 bytes 4-9/10 456789")
        XCTAssertEqual(part("bytes=-3"), "206 bytes 7-9/10 789")
        XCTAssertEqual(part("bytes=8-99"), "206 bytes 8-9/10 89")
        XCTAssertEqual(part("bytes=10-"), "200 - 0123456789")
        XCTAssertEqual(part("bytes=-"), "200 - 0123456789")
    }

    func testHeadHasNoBody() {
        let response = get("/assets/song.mp3", method: "HEAD")
        XCTAssertEqual(response.headers["Content-Length"], "10")
        XCTAssertTrue(response.body.isEmpty)
    }

    func testOwnsOnlyItsOwnAddress() {
        XCTAssertTrue(BundledApp.owns(URL(string: "catalyst-app://localhost/day")!))
        XCTAssertFalse(BundledApp.owns(URL(string: "https://localhost/day")!))
        XCTAssertFalse(BundledApp.owns(URL(string: "catalyst://retry")!))
    }
}
