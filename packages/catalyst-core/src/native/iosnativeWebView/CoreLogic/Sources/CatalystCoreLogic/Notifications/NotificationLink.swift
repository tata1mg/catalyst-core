import Foundation

/// The page a click on a notification opens, on iOS and the Mac as on Android: /notification?action=...&data=...
public enum NotificationLink {
    /// `action` is the button that was clicked, nil for the notification itself. `data` is what it was sent with.
    public static func address(baseURL: String, action: String? = nil, data: [String: Any] = [:]) -> String {
        var query: [String] = []
        if let action { query.append("action=\(encode(action))") }
        if !data.isEmpty, JSONSerialization.isValidJSONObject(data),
           let json = try? JSONSerialization.data(withJSONObject: data, options: [.sortedKeys]) {
            query.append("data=\(encode(String(data: json, encoding: .utf8) ?? "{}"))")
        }
        return "\(baseURL)/notification" + (query.isEmpty ? "" : "?" + query.joined(separator: "&"))
    }

    /// Everything but letters, digits and "-._~": "&" and "+" in a value would end or change it.
    private static func encode(_ value: String) -> String {
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        return value.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
    }
}
