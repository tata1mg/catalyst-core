import Foundation
import Network

/// A small HTTP server on this Mac. It answers each path with what the test gave it, and remembers what it was asked.
final class TestServer: @unchecked Sendable {
    struct Answer {
        var status = "200 OK"
        var headers: [String] = []
        var body = "file"
        static func redirect(to address: String) -> Answer { Answer(status: "302 Found", headers: ["Location: \(address)"], body: "") }
    }

    private let listener: NWListener
    private let lock = NSLock()
    private var answers: [String: Answer] = [:]
    private var asked: [String] = []

    /// Host and path of every request, in order.
    var requests: [String] { lock.withLock { asked } }
    var port: UInt16 { listener.port?.rawValue ?? 0 }

    init() async throws {
        listener = try NWListener(using: .tcp)
        listener.newConnectionHandler = { [weak self] in self?.answer($0) }
        await withCheckedContinuation { (ready: CheckedContinuation<Void, Never>) in
            listener.stateUpdateHandler = { if case .ready = $0 { ready.resume() } }
            listener.start(queue: .global())
        }
    }

    func stop() { listener.cancel() }

    subscript(path: String) -> Answer? {
        get { lock.withLock { answers[path] } }
        set { lock.withLock { answers[path] = newValue } }
    }

    private func answer(_ connection: NWConnection) {
        connection.start(queue: .global())
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, _, _ in
            guard let self, let data else { return connection.cancel() }
            let lines = String(decoding: data, as: UTF8.self).components(separatedBy: "\r\n")
            let path = lines[0].split(separator: " ").dropFirst().first.map(String.init) ?? ""
            let host = lines.first { $0.lowercased().hasPrefix("host: ") }?.dropFirst(6).split(separator: ":").first ?? ""
            lock.withLock { self.asked.append("\(host)\(path)") }
            let answer = self[path] ?? Answer(status: "404 Not Found", body: "")
            let head = ["HTTP/1.1 \(answer.status)", "Content-Length: \(answer.body.utf8.count)", "Connection: close"] + answer.headers
            connection.send(
                content: Data((head.joined(separator: "\r\n") + "\r\n\r\n" + answer.body).utf8),
                completion: .contentProcessed { _ in connection.cancel() }
            )
        }
    }
}
