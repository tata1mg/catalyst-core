import AppKit
import CatalystCoreLogic

/// Who the server sends a push through. APNs gives a Mac its token either way; Firebase turns it into one of its own.
@MainActor
protocol PushProvider {
    /// The word for it in the answer to the page, so that a server can tell the tokens apart.
    var name: String { get }
    func token(for deviceToken: Data) async throws -> String
    func subscribe(to topic: String) async throws
    func unsubscribe(from topic: String) async throws
}

struct PushError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

/// The server talks to Apple itself (mac.push "apns"). The token is the device token, as hexadecimal digits.
struct AppleProvider: PushProvider {
    let name = "apns"
    func token(for deviceToken: Data) -> String { deviceToken.map { String(format: "%02x", $0) }.joined() }
    func subscribe(to topic: String) throws { throw noTopics }
    func unsubscribe(from topic: String) throws { throw noTopics }
    private var noTopics: PushError { PushError("Topics need Firebase. mac.push is \"apns\", which sends to single devices") }
}

/// registerForPush and the topics of useNotification.
@MainActor
final class MacPush {
    private static let topicsKey = "catalyst.pushTopics"

    private let provider: PushProvider?
    private var waiting: [CheckedContinuation<Data, Error>] = []
    private var timeout: Task<Void, Never>?

    init() {
        switch MacConfig.push {
        case "apns": provider = AppleProvider()
        #if canImport(FirebaseMessaging)
        case "firebase": provider = FirebaseProvider()
        #endif
        default: provider = nil
        }
    }

    /// Why this app has no push, or nil when it was built with it.
    var unavailable: String? { provider == nil ? "Push is not set up in this app: \(MacConfig.pushOff)" : nil }

    private var ready: PushProvider {
        get throws {
            guard let provider else { throw PushError(unavailable ?? "") }
            return provider
        }
    }

    /// What the page gets. `environment` is APNs' own: a server that talks to Apple needs it to choose the address.
    func register() async throws -> [String: Any] {
        let provider = try ready
        let token = try await provider.token(for: deviceToken())
        return ["token": token, "success": true, "provider": provider.name, "environment": MacConfig.pushEnvironment]
    }

    /// Apple's token for this app on this Mac. macOS keeps it up to date, so it is asked for every time.
    private func deviceToken() async throws -> Data {
        try await withCheckedThrowingContinuation { continuation in
            waiting.append(continuation)
            guard waiting.count == 1 else { return }
            NSApp.registerForRemoteNotifications()
            // Without a connection to Apple there may be no answer at all.
            timeout = Task { [weak self] in
                guard (try? await Task.sleep(for: .seconds(30))) != nil else { return }
                self?.answer(.failure(PushError("Apple's push service did not answer within 30 seconds")))
            }
        }
    }

    /// From the app delegate: the token, or why there is none, such as a signature without the push entitlement.
    func answer(_ result: Result<Data, Error>) {
        timeout?.cancel()
        let all = waiting
        waiting = []
        all.forEach { $0.resume(with: result) }
    }

    // MARK: - Topics

    var topics: [String] {
        get throws {
            _ = try ready
            return UserDefaults.standard.stringArray(forKey: Self.topicsKey) ?? []
        }
    }

    func subscribe(to topic: String) async throws {
        // Firebase needs the token first, and only Apple's answer brings it.
        let provider = try ready
        if provider.name != "apns" { _ = try await register() }
        try await provider.subscribe(to: topic)
        UserDefaults.standard.set(try topics.filter { $0 != topic } + [topic], forKey: Self.topicsKey)
    }

    func unsubscribe(from topic: String) async throws {
        try await ready.unsubscribe(from: topic)
        UserDefaults.standard.set(try topics.filter { $0 != topic }, forKey: Self.topicsKey)
    }
}
