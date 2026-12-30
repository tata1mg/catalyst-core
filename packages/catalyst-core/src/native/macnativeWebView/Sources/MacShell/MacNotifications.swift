import CatalystCoreLogic
import Foundation
import UserNotifications

/// Local notifications: the iPhone app's LocalNotificationHandler, with the answers useNotification reads. Like the
/// phones, only with WEBVIEW_CONFIG.notifications.enabled. There is no push: it needs a provisioning profile.
@MainActor
final class MacNotifications {
    private let send: (_ event: String, _ data: [String: Any]) -> Void
    private let handler = LocalNotificationHandler(baseURL: ConfigConstants.url)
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
}
