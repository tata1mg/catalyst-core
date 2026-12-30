import Foundation

/// What the server put in a push, read the same way for iOS and the Mac. Two forms, as on Android:
/// `data` next to the title and body the system shows, or `payload`, a whole notification as JSON for the app to show.
/// Firebase only carries text, so each may be JSON or, from APNs, an object.
public enum PushPayload {
    /// What /notification gets: the `data` of a notification, whether the app or a server sent it.
    public static func data(from userInfo: [AnyHashable: Any]) -> [String: Any] {
        if let own = userInfo["notificationData"] as? [String: Any] { return own }
        guard userInfo["aps"] != nil else { return [:] }
        if let payload = payload(in: userInfo) { return object(payload["data"]) ?? [:] }
        return object(userInfo["data"]) ?? [:]
    }

    /// The notification the app has to show itself. Nil when the system shows one, or there is none.
    public static func notification(from userInfo: [AnyHashable: Any]) -> NotificationConfig? {
        let aps = userInfo["aps"] as? [String: Any]
        guard aps?["alert"] == nil, let payload = payload(in: userInfo),
              let json = try? JSONSerialization.data(withJSONObject: payload) else { return nil }
        return NotificationConfig.fromPage(String(data: json, encoding: .utf8))
    }

    /// At the top, where Firebase puts it, or in `data`, where the iOS app looks.
    private static func payload(in userInfo: [AnyHashable: Any]) -> [String: Any]? {
        object(userInfo["payload"]) ?? object(object(userInfo["data"])?["payload"])
    }

    private static func object(_ value: Any?) -> [String: Any]? {
        if let object = value as? [String: Any] { return object }
        guard let text = value as? String else { return nil }
        return (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any]
    }
}
