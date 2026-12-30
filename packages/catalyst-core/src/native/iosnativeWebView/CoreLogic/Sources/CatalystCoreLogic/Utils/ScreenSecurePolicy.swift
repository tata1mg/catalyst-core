import Foundation

/// What the page sent with setScreenSecure.
public enum ScreenSecurePolicy {
    /// `{"enable": true}` as an object or as JSON text, or a bare "true" or "1". Nil when it is neither.
    public static func parseEnable(_ params: Any?) -> Bool? {
        if let values = params as? [String: Any] { return values["enable"] as? Bool }
        guard let text = params as? String else { return nil }
        if let data = text.data(using: .utf8),
           let values = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let enable = values["enable"] as? Bool {
            return enable
        }
        return text.lowercased() == "true" || text == "1"
    }
}
