import CatalystCoreLogic
import Foundation
import UserNotifications

/// Notifications: the iPhone app's LocalNotificationHandler, with the answers useNotification reads. Like the phones,
/// only with WEBVIEW_CONFIG.notifications.enabled. MacPush has the token and the topics.
@MainActor
final class MacNotifications {
    private let send: (_ event: String, _ data: [String: Any]) -> Void
    private let handler = LocalNotificationHandler(baseURL: ConfigConstants.url)
    private let push = MacPush()
    private var center: UNUserNotificationCenter { .current() }
    private var enabled: Bool { ConfigConstants.Notifications.enabled }

    init(send: @escaping (_ event: String, _ data: [String: Any]) -> Void) {
        self.send = send
    }

    /// `open` gets the page of a clicked notification, as on the phones: /notification with the button and the data.
    /// The page that is there hears of it first. macOS repeats the click that started the app once this is set.
    func start(open: @escaping (URL) -> Void) {
        handler.onNotificationReceived = { [weak self] event, data in
            DispatchQueue.main.async { self?.send(event, data) }
        }
        handler.onDeepLinkRequested = { url in DispatchQueue.main.async { open(url) } }
        center.delegate = handler
        NotificationChannelManager.setupChannels()
    }

    func permission(ask: Bool, completion: @escaping (String) -> Void) {
        guard enabled else { return completion("DENIED") }
        Task {
            if ask { _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge]) }
            let status = await status()
            completion(ask && status == "NOT_DETERMINED" ? "DENIED" : status)
        }
    }

    private func status() async -> String {
        switch await center.notificationSettings().authorizationStatus {
        case .authorized, .provisional: "GRANTED"
        case .denied: "DENIED"
        default: "NOT_DETERMINED"
        }
    }

    func schedule(_ json: String?) {
        let event = "LOCAL_NOTIFICATION_SCHEDULED"
        guard enabled else { return send(event, ["success": false, "error": "Notifications disabled in configuration"]) }
        guard let config = NotificationConfig.fromPage(json) else {
            return send(event, ["success": false, "error": "Invalid configuration"])
        }
        Task {
            // macOS takes a notification it will not show without a word.
            guard await status() == "GRANTED" else {
                return send(event, ["success": false, "error": "Notification permission denied"])
            }
            let id = UUID().uuidString
            do {
                try await center.add(handler.createNotificationRequest(config, identifier: id))
                send(event, ["notificationId": id, "scheduled": true])
            } catch {
                send(event, ["success": false, "error": error.localizedDescription])
            }
        }
    }

    func cancel(_ id: String?) {
        let event = "LOCAL_NOTIFICATION_CANCELLED"
        guard enabled else {
            return send(event, ["notificationId": id ?? "", "success": false, "error": "Notifications disabled in configuration"])
        }
        guard let id else { return send(event, ["success": false, "error": "Missing notification ID"]) }
        center.removePendingNotificationRequests(withIdentifiers: [id])
        center.removeDeliveredNotifications(withIdentifiers: [id])
        send(event, ["notificationId": id, "success": true])
    }

    // MARK: - Push

    func registerForPush() {
        answer("PUSH_NOTIFICATION_TOKEN") { [self] in
            // Before the question to the person: it would be for nothing.
            if let reason = push.unavailable { throw PushError(reason) }
            if await status() == "NOT_DETERMINED" {
                _ = try await center.requestAuthorization(options: [.alert, .sound, .badge])
            }
            guard await status() == "GRANTED" else { throw PushError("Notification permission denied") }
            return try await push.register()
        }
    }

    func setTopic(_ json: String?, subscribed: Bool) {
        let values = json.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) } as? [String: Any]
        let topic = values?["topic"] as? String ?? ""
        let extra = ["topic": topic, "action": subscribed ? "subscribe" : "unsubscribe"]
        answer("TOPIC_SUBSCRIPTION_RESULT", with: extra) { [push] in
            guard !topic.isEmpty else { throw PushError("Topic name cannot be empty") }
            if subscribed { try await push.subscribe(to: topic) } else { try await push.unsubscribe(from: topic) }
            return ["success": true]
        }
    }

    func sendTopics() {
        answer("SUBSCRIBED_TOPICS_RESULT", with: ["topics": [String]()]) { [push] in
            ["topics": try push.topics, "success": true]
        }
    }

    private func answer(
        _ event: String,
        with extra: [String: Any] = [:],
        _ work: @escaping @MainActor () async throws -> [String: Any]
    ) {
        Task {
            var result: [String: Any]
            do {
                guard enabled else { throw PushError("Notifications disabled in configuration") }
                result = try await work()
            } catch {
                result = ["success": false, "error": error.localizedDescription]
            }
            send(event, extra.merging(result) { $1 })
        }
    }

    /// From the app delegate, which macOS tells.
    func registered(_ result: Result<Data, Error>) {
        // Apple's own words can be as little as "OSStatus error 13", for an app signed without the push entitlement.
        push.answer(result.mapError {
            PushError("Apple did not register this app for push. Is it signed with a profile that has push notifications? \($0.localizedDescription)")
        })
    }

    /// A push that arrived while the app runs. One with a title and body is shown by macOS and comes to the handler.
    func received(_ userInfo: [String: Any]) {
        guard enabled, let config = PushPayload.notification(from: userInfo) else { return }
        Task { try? await center.add(handler.createNotificationRequest(config, identifier: UUID().uuidString)) }
    }
}
