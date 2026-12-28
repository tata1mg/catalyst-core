import XCTest
import Foundation
import Network
@testable import CatalystCoreLogic

/// Loopback tests for the native-AI routes (/ai/stream, /ai/generate) using a stub supplier,
/// so the transport is covered without any inference library. Mirrors the pattern in
/// FrameworkServerUtilsLoopbackTests (skip outside CI if the sandbox cannot bind, fail on CI).
final class FrameworkServerUtilsNativeAITests: XCTestCase {

    private var server: FrameworkServerUtils!

    override func setUp() {
        super.setUp()
        server = FrameworkServerUtils.shared
    }

    override func tearDown() {
        server.setNativeAiSupplier(nil)
        server.setNativeSystemPrompt("")
        server.stopServer()
        server = nil
        super.tearDown()
    }

    // MARK: - Helpers

    private func requireRunningServer() throws {
        guard server.startServer() else { return try unavailable("startServer() returned false") }
        let deadline = Date().addingTimeInterval(10)
        while Date() < deadline {
            if server.isRunning(), Self.canConnect(port: server.getServerPort()) { return }
            Thread.sleep(forTimeInterval: 0.02)
        }
        try unavailable("not accepting connections")
    }

    private func unavailable(_ reason: String) throws {
        if ProcessInfo.processInfo.environment["CI"] != nil {
            XCTFail("Loopback server unavailable: \(reason)")
            throw XCTSkip("unavailable")
        }
        throw XCTSkip("Loopback server unavailable: \(reason)")
    }

    private static func canConnect(port: UInt16) -> Bool {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd != -1 else { return false }
        defer { close(fd) }
        var addr = sockaddr_in()
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")
        return withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        } == 0
    }

    private func url(_ path: String) throws -> URL {
        try XCTUnwrap(URL(string: "http://localhost:\(server.getServerPort())/framework-\(server.getSessionId())/ai/\(path)"))
    }

    private func post(_ path: String, json: [String: Any]) async throws -> URLRequest {
        var request = URLRequest(url: try url(path))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: json)
        return request
    }

    private func readFrames(_ request: URLRequest) async throws -> (HTTPURLResponse, [[String: Any]]) {
        let (bytes, response) = try await URLSession.shared.bytes(for: request)
        var frames: [[String: Any]] = []
        for try await line in bytes.lines where line.hasPrefix("data: ") {
            let payload = Data(line.dropFirst(6).utf8)
            frames.append(try XCTUnwrap(JSONSerialization.jsonObject(with: payload) as? [String: Any]))
        }
        return (try XCTUnwrap(response as? HTTPURLResponse), frames)
    }

    private func stubSupplier(tokens: [String], conversationId: String = "conv-1") -> NativeAISupplier {
        return { _, _, _ in
            (conversationId, AsyncThrowingStream { continuation in
                for token in tokens { continuation.yield(token) }
                continuation.finish()
            })
        }
    }

    // MARK: - /ai/stream

    func testStream_EmitsConversationIdTokensThenDone() async throws {
        try requireRunningServer()
        server.setNativeAiSupplier(stubSupplier(tokens: ["Hel", "lo \"quoted\" / ✓"]))

        let (response, frames) = try await readFrames(try await post("stream", json: ["prompt": "hi"]))

        XCTAssertEqual(response.statusCode, 200)
        XCTAssertTrue(response.value(forHTTPHeaderField: "Content-Type")?.contains("text/event-stream") ?? false)
        XCTAssertEqual(frames.count, 4)
        XCTAssertEqual(frames[0]["conversationId"] as? String, "conv-1")
        XCTAssertEqual(frames[1]["token"] as? String, "Hel")
        XCTAssertEqual(frames[2]["token"] as? String, "lo \"quoted\" / ✓")
        XCTAssertEqual(frames[3]["done"] as? Bool, true)
    }

    func testStream_PrependsSystemPromptAndForwardsGenConfigAndConversationId() async throws {
        try requireRunningServer()
        let seen = LockedBox<(String, [String: Any], String?)?>(nil)
        server.setNativeSystemPrompt("SYSTEM")
        server.setNativeAiSupplier { prompt, genConfig, convId in
            seen.value = (prompt, genConfig, convId)
            return ("c", AsyncThrowingStream { $0.finish() })
        }

        _ = try await readFrames(try await post("stream", json: [
            "prompt": "hello", "genConfig": ["temperature": 0.5], "conversationId": "prev",
        ]))

        let value = try XCTUnwrap(seen.value)
        XCTAssertEqual(value.0, "SYSTEM\n\nhello")
        XCTAssertEqual(value.1["temperature"] as? Double, 0.5)
        XCTAssertEqual(value.2, "prev")
    }

    func testStream_NoSupplier_EmitsNotReadyErrorFrame() async throws {
        try requireRunningServer()
        let (_, frames) = try await readFrames(try await post("stream", json: ["prompt": "hi"]))
        XCTAssertEqual(frames.first?["code"] as? String, NativeAIErrorCode.streamNotReady)
        XCTAssertNotNil(frames.first?["error"] as? String)
    }

    func testStream_EmptyPrompt_EmitsInvalidRequestFrame() async throws {
        try requireRunningServer()
        server.setNativeAiSupplier(stubSupplier(tokens: ["x"]))
        let (_, frames) = try await readFrames(try await post("stream", json: ["prompt": ""]))
        XCTAssertEqual(frames.first?["code"] as? String, NativeAIErrorCode.invalidRequestBody)
    }

    func testStream_SupplierThrows_EmitsErrorFrameWithEngineCode() async throws {
        try requireRunningServer()
        server.setNativeAiSupplier { _, _, _ in throw NativeAIError(message: "model exploded", code: "AI-006") }
        let (_, frames) = try await readFrames(try await post("stream", json: ["prompt": "hi"]))
        XCTAssertEqual(frames.first?["error"] as? String, "model exploded")
        XCTAssertEqual(frames.first?["code"] as? String, "AI-006")
    }

    func testStream_MidStreamFailure_EmitsTokensThenError() async throws {
        try requireRunningServer()
        server.setNativeAiSupplier { _, _, _ in
            ("c", AsyncThrowingStream { continuation in
                continuation.yield("partial")
                continuation.finish(throwing: NativeAIError(message: "context window exceeded"))
            })
        }
        let (_, frames) = try await readFrames(try await post("stream", json: ["prompt": "hi"]))
        XCTAssertEqual(frames.map { $0.keys.sorted().joined(separator: ",") }, ["conversationId", "token", "code,error"])
    }

    func testStream_TokenArrivingAfterGap_StillDelivered() async throws {
        // Short gap only: the 30s connection-timeout exemption (cancelConnectionTimeout) is not exercised here.
        try requireRunningServer()
        server.setNativeAiSupplier { _, _, _ in
            ("c", AsyncThrowingStream { continuation in
                Task<Void, Never> {
                    try? await Task.sleep(nanoseconds: 300_000_000)
                    continuation.yield("late")
                    continuation.finish()
                }
            })
        }
        let (_, frames) = try await readFrames(try await post("stream", json: ["prompt": "hi"]))
        XCTAssertEqual(frames.last?["done"] as? Bool, true)
    }

    func testStream_ClientDisconnect_TerminatesUpstreamStream() async throws {
        try requireRunningServer()
        let terminated = expectation(description: "token stream terminated after client disconnect")
        server.setNativeAiSupplier { _, _, _ in
            ("c", AsyncThrowingStream { continuation in
                continuation.onTermination = { _ in terminated.fulfill() }
                Task<Void, Never> {
                    while !Task.isCancelled {
                        if case .terminated = continuation.yield("tick") { break }
                        try? await Task.sleep(nanoseconds: 20_000_000)
                    }
                }
            })
        }

        let (bytes, _) = try await URLSession.shared.bytes(for: try await post("stream", json: ["prompt": "hi"]))
        var iterator = bytes.lines.makeAsyncIterator()
        _ = try await iterator.next()
        bytes.task.cancel()

        await fulfillment(of: [terminated], timeout: 10)
    }

    // MARK: - Body framing

    func testStream_BodyArrivingInSeparateWriteFromHeaders_IsAssembled() async throws {
        try requireRunningServer()
        server.setNativeAiSupplier(stubSupplier(tokens: ["ok"]))

        let body = #"{"prompt":"split"}"#
        let head = "POST /framework-\(server.getSessionId())/ai/stream HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: \(body.utf8.count)\r\n\r\n"
        let reply = try Self.rawExchange(port: server.getServerPort(), writes: [head, body], pauseBetween: 0.2)

        XCTAssertTrue(reply.contains("200 OK"))
        XCTAssertTrue(reply.contains("\"token\":\"ok\""))
        XCTAssertTrue(reply.contains("\"done\":true"))
    }

    func testPost_OversizedContentLength_Returns413() async throws {
        try requireRunningServer()
        let head = "POST /framework-\(server.getSessionId())/ai/stream HTTP/1.1\r\nContent-Length: 99999999\r\n\r\n"
        let reply = try Self.rawExchange(port: server.getServerPort(), writes: [head], pauseBetween: 0)
        XCTAssertTrue(reply.contains("413"))
    }

    func testStream_ThirtySecondAudioSizedBodyOver1MB_Returns200() async throws {
        try requireRunningServer()
        server.setNativeAiSupplier(stubSupplier(tokens: ["transcribed"]))

        // Realistic 16 kHz mono 16-bit PCM WAV base64 fixture sizes (~1.024 MB for 24s, ~1.28 MB for 30s).
        for byteCount in [1_024_000, 1_280_000] {
            let payload = String(repeating: "A", count: byteCount)
            let body = #"{"prompt":"\#(payload)"}"#
            let head = "POST /framework-\(server.getSessionId())/ai/stream HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: \(body.utf8.count)\r\n\r\n"
            let reply = try Self.rawExchange(port: server.getServerPort(), writes: [head, body], pauseBetween: 0.02)

            XCTAssertTrue(reply.contains("200 OK"), "failed for byteCount=\(byteCount)")
            XCTAssertTrue(reply.contains("\"token\":\"transcribed\""))
            XCTAssertTrue(reply.contains("\"done\":true"))
        }

        // Exact boundary + 1 still returns 413 Payload Too Large.
        let overLimitHead = "POST /framework-\(server.getSessionId())/ai/stream HTTP/1.1\r\nContent-Length: \((20 * 1024 * 1024) + 1)\r\n\r\n"
        let overReply = try Self.rawExchange(port: server.getServerPort(), writes: [overLimitHead], pauseBetween: 0)
        XCTAssertTrue(overReply.contains("413"))
    }

    func testPost_NonAIRoute_OverSmallLimitRejected413BeforeBuffering() async throws {
        try requireRunningServer()
        let unknownHead = "POST /unknown/upload HTTP/1.1\r\nHost: localhost\r\nContent-Length: 2097152\r\n\r\n"
        let unknownReply = try Self.rawExchange(port: server.getServerPort(), writes: [unknownHead], pauseBetween: 0)
        XCTAssertTrue(unknownReply.contains("413"), "Expected 413 on unknown route >64KB, got: \(unknownReply)")

        let statusHead = "POST /framework-\(server.getSessionId())/status HTTP/1.1\r\nHost: localhost\r\nContent-Length: 100000\r\n\r\n"
        let statusReply = try Self.rawExchange(port: server.getServerPort(), writes: [statusHead], pauseBetween: 0)
        XCTAssertTrue(statusReply.contains("413"), "Expected 413 on non-AI status route >64KB, got: \(statusReply)")
    }

    func testPost_TotalPendingBodyBudget_RejectsOverflowWith503AndReleasesAfterCompletion() async throws {
        try requireRunningServer()
        server.setNativeAiSupplier(stubSupplier(tokens: ["budget-ok"]))
        server.maxTotalPendingBodyBytes = 1024
        defer { server.maxTotalPendingBodyBytes = FrameworkServerUtils.defaultMaxTotalPendingBodyBytes }

        // Open request 1 and hold it mid-body so it reserves 700 bytes of the 1024-byte budget.
        let body1 = #"{"prompt":""# + String(repeating: "a", count: 700 - #"{"prompt":""}"#.utf8.count) + #""}"#
        let head1 = "POST /framework-\(server.getSessionId())/ai/generate HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: \(body1.utf8.count)\r\n\r\n"
        let splitIdx = body1.index(body1.startIndex, offsetBy: 12)
        let firstPart = String(body1[..<splitIdx])
        let secondPart = String(body1[splitIdx...])

        let fd1 = try Self.openSocket(port: server.getServerPort())
        defer { close(fd1) }
        try Self.sendChunk(fd1, head1 + firstPart)
        try await Task.sleep(nanoseconds: 150_000_000)

        // Second overlapping request declaring 500 bytes exceeds 1024 (700 + 500 = 1200) -> 503 immediately.
        let head2 = "POST /framework-\(server.getSessionId())/ai/generate HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n"
        let reply2 = try Self.rawExchange(port: server.getServerPort(), writes: [head2], pauseBetween: 0)
        XCTAssertTrue(reply2.contains("503"), "Expected 503 when total pending budget exceeded, got: \(reply2)")

        // Complete request 1 -> returns 200 and releases its reservation.
        try Self.sendChunk(fd1, secondPart)
        let reply1 = Self.readAll(fd1)
        XCTAssertTrue(reply1.contains("HTTP/1.1 200") && reply1.contains("\"budget-ok\""), "First request should finish cleanly, got: \(reply1)")

        // Now a 500-byte request fits in budget again and succeeds.
        let body3 = #"{"prompt":""# + String(repeating: "b", count: 500 - #"{"prompt":""}"#.utf8.count) + #""}"#
        let head3 = "POST /framework-\(server.getSessionId())/ai/generate HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: \(body3.utf8.count)\r\n\r\n"
        let reply3 = try Self.rawExchange(port: server.getServerPort(), writes: [head3, body3], pauseBetween: 0.02)
        XCTAssertTrue(reply3.contains("HTTP/1.1 200") && reply3.contains("\"budget-ok\""), "Follow-up request after release should pass, got: \(reply3)")
    }

    func testPost_ClientClosesBeforeSendingDeclaredBody_Returns400() async throws {
        try requireRunningServer()
        server.setNativeAiSupplier(stubSupplier(tokens: ["must not run"]))
        let head = "POST /framework-\(server.getSessionId())/ai/stream HTTP/1.1\r\nContent-Length: 50\r\n\r\n"
        let reply = try Self.rawExchange(
            port: server.getServerPort(), writes: [head, "{\"prompt\":\"x\"}"], pauseBetween: 0.1, halfCloseAfterWrites: true
        )
        XCTAssertTrue(reply.contains("400"))
        XCTAssertFalse(reply.contains("must not run"))
    }

    private static func openSocket(port: UInt16) throws -> Int32 {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd != -1 else { throw XCTSkip("socket() failed") }
        var tv = timeval(tv_sec: 5, tv_usec: 0)
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
        var addr = sockaddr_in()
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")
        let connected = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard connected == 0 else {
            close(fd)
            throw XCTSkip("connect() failed")
        }
        return fd
    }

    private static func sendChunk(_ fd: Int32, _ chunk: String) throws {
        _ = chunk.withCString { send(fd, $0, strlen($0), 0) }
    }

    private static func readAll(_ fd: Int32) -> String {
        var received = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while true {
            let bytesRead = recv(fd, &buffer, buffer.count, 0)
            if bytesRead <= 0 { break }
            received.append(buffer, count: bytesRead)
        }
        return String(decoding: received, as: UTF8.self)
    }

    /// Writes each chunk on a plain TCP socket (with a pause between), then reads until the server closes.
    private static func rawExchange(
        port: UInt16, writes: [String], pauseBetween: TimeInterval, halfCloseAfterWrites: Bool = false
    ) throws -> String {
        let fd = try openSocket(port: port)
        defer { close(fd) }

        for chunk in writes {
            try sendChunk(fd, chunk)
            if pauseBetween > 0 { Thread.sleep(forTimeInterval: pauseBetween) }
        }

        if halfCloseAfterWrites { shutdown(fd, SHUT_WR) }

        return readAll(fd)
    }

    // MARK: - OPTIONS preflight / generate / URL

    func testPreflight_ReturnsCORSForPost() async throws {
        try requireRunningServer()
        var request = URLRequest(url: try url("stream"))
        request.httpMethod = "OPTIONS"
        let (_, response) = try await URLSession.shared.data(for: request)
        let http = try XCTUnwrap(response as? HTTPURLResponse)
        XCTAssertEqual(http.statusCode, 200)
        XCTAssertTrue(http.value(forHTTPHeaderField: "Access-Control-Allow-Methods")?.contains("POST") ?? false)
        XCTAssertNotNil(http.value(forHTTPHeaderField: "Access-Control-Allow-Origin"))
    }

    func testGenerate_ReturnsAggregatedJSON() async throws {
        try requireRunningServer()
        server.setNativeAiSupplier(stubSupplier(tokens: ["a", "b", "c"], conversationId: "g1"))

        let (data, response) = try await URLSession.shared.data(for: try await post("generate", json: ["prompt": "hi"]))

        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(json["output"] as? String, "abc")
        XCTAssertEqual(json["conversationId"] as? String, "g1")
        XCTAssertEqual(json["tokenCount"] as? Int, 3)
    }

    func testGenerate_NoSupplier_Returns503() async throws {
        try requireRunningServer()
        let (data, response) = try await URLSession.shared.data(for: try await post("generate", json: ["prompt": "hi"]))
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 503)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(json["code"] as? String, NativeAIErrorCode.streamNotReady)
    }

    // MARK: - Loopback-only AI routes, Content-Length validation

    func testIsLoopbackPeer_AcceptsLocalAddressesOnly() throws {
        func endpoint(_ host: NWEndpoint.Host) -> NWEndpoint { .hostPort(host: host, port: 5000) }
        XCTAssertTrue(FrameworkServerUtils.isLoopbackPeer(endpoint(.ipv4(try XCTUnwrap(IPv4Address("127.0.0.1"))))))
        XCTAssertTrue(FrameworkServerUtils.isLoopbackPeer(endpoint(.ipv6(try XCTUnwrap(IPv6Address("::1"))))))
        XCTAssertTrue(FrameworkServerUtils.isLoopbackPeer(endpoint(.ipv6(try XCTUnwrap(IPv6Address("::ffff:127.0.0.1"))))))
        XCTAssertFalse(FrameworkServerUtils.isLoopbackPeer(endpoint(.ipv4(try XCTUnwrap(IPv4Address("192.168.1.20"))))))
        XCTAssertFalse(FrameworkServerUtils.isLoopbackPeer(endpoint(.ipv6(try XCTUnwrap(IPv6Address("fe80::1"))))))
        XCTAssertFalse(FrameworkServerUtils.isLoopbackPeer(.unix(path: "/tmp/x")))
    }

    func testContentLength_ParsesValidAbsentAndRejectsMalformed() {
        func length(_ headers: String) -> Int?? { .some(FrameworkServerUtils.contentLength(inHeaders: Data(headers.utf8))) }
        XCTAssertEqual(length("POST / HTTP/1.1\r\nContent-Length: 12"), .some(12))
        XCTAssertEqual(length("POST / HTTP/1.1\r\ncontent-length:7"), .some(7))
        XCTAssertEqual(length("GET / HTTP/1.1\r\nHost: x"), .some(0))
        XCTAssertEqual(length("POST / HTTP/1.1\r\nContent-Length: abc"), .some(nil))
        XCTAssertEqual(length("POST / HTTP/1.1\r\nContent-Length: -5"), .some(nil))
    }

    func testPost_MalformedContentLength_Returns400() async throws {
        try requireRunningServer()
        let head = "POST /framework-\(server.getSessionId())/ai/stream HTTP/1.1\r\nContent-Length: nope\r\n\r\n"
        let reply = try Self.rawExchange(port: server.getServerPort(), writes: [head], pauseBetween: 0)
        XCTAssertTrue(reply.contains("400"))
    }

    func testNativeAIStreamURL_NilWhenStopped_AndNamesSessionWhenRunning() throws {
        server.stopServer()
        XCTAssertNil(server.nativeAIStreamURL())
        try requireRunningServer()
        let url = try XCTUnwrap(server.nativeAIStreamURL())
        XCTAssertTrue(url.hasSuffix("/framework-\(server.getSessionId())/ai/stream"))
        XCTAssertTrue(url.contains("localhost:\(server.getServerPort())"))
    }
}

private final class LockedBox<T>: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: T
    init(_ initial: T) { stored = initial }
    var value: T {
        get { lock.lock(); defer { lock.unlock() }; return stored }
        set { lock.lock(); defer { lock.unlock() }; stored = newValue }
    }
}
