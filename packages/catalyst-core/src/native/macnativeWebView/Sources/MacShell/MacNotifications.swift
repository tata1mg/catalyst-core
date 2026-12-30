import CatalystCoreLogic
import Foundation
import UserNotifications

/// Local notifications, with the answers useNotification reads. Like the phones, only with
/// WEBVIEW_CONFIG.notifications.enabled. There is no push: it needs a provisioning profile.
@MainActor
final class MacNotifications: NSObject {
    private let send: (_ event: String, _ data: [String: Any]) -> Void
    private var onOpen: () -> Void = {}
    private var center: UNUserNotificationCenter { .current() }
    private var enabled: Bool { ConfigConstants.Notifications.enabled }

    init(send: @escaping (_ event: String, _ data: [String: Any]) -> Void) {
        self.send = send
    }

    func start(onOpen: @escaping () -> Void) {
        self.onOpen = onOpen
        center.delegate = self
    }

    func permission(ask: Bool, completion: @escaping (String) -> Void) {
        guard enabled else { return completion("DENIED") }
        Task {
            if ask { _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge]) }
            switch await center.notificationSettings().authorizationStatus {
            case .authorized, .provisional: completion("GRANTED")
            case .denied: completion("DENIED")
            default: completion(ask ? "DENIED" : "NOT_DETERMINED")
            }
        }
    }

    func schedule(_ json: String?) {
        let event = "LOCAL_NOTIFICATION_SCHEDULED"
        guard enabled else {
            return send(event, ["success": false, "error": "Notifications disabled in configuration"])
        }
        guard let data = json?.data(using: .utf8),
              let config = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let title = config["title"] as? String, let body = config["body"] as? String else {
            return send(event, ["success": false, "error": "Invalid configuration"])
        }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        if config["vibrate"] as? Bool ?? true { content.sound = .default }
        if let extra = config["data"] as? [String: Any] { content.userInfo = ["notificationData": extra] }
        let id = UUID().uuidString
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil)) { [weak self] error in
            DispatchQueue.main.async {
                if let error {
                    self?.send(event, ["success": false, "error": error.localizedDescription])
                } else {
                    self?.send(event, ["notificationId": id, "scheduled": true])
                }
            }
        }
    }

    func cancel(_ id: String?) {
        guard enabled, let id else {
            return send("LOCAL_NOTIFICATION_CANCELLED", ["success": false, "error": "Notifications disabled in configuration"])
        }
        center.removePendingNotificationRequests(withIdentifiers: [id])
        center.removeDeliveredNotifications(withIdentifiers: [id])
        send("LOCAL_NOTIFICATION_CANCELLED", ["notificationId": id, "success": true])
    }
}

extension MacNotifications: UNUserNotificationCenterDelegate {
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        let content = notification.request.content
        let extra = content.userInfo["notificationData"] as? [String: Any] ?? [:]
        await MainActor.run {
            send("NOTIFICATION_RECEIVED", ["title": content.title, "body": content.body, "data": extra, "foreground": true])
        }
        return [.banner, .sound]
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse
    ) async {
        let extra = response.notification.request.content.userInfo["notificationData"] as? [String: Any] ?? [:]
        await MainActor.run {
            onOpen()
            send("NOTIFICATION_TAPPED", ["data": extra])
        }
    }
}
