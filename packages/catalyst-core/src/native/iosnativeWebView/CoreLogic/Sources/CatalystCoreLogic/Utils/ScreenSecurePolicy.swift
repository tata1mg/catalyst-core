import Foundation

/// What the page sent with setScreenSecure.
public enum ScreenSecurePolicy {
    /// `{"enable": true}` as an object or as JSON text, or a bare "true", "1", "false" or "0". Nil for anything else.
    public static func parseEnable(_ params: Any?) -> Bool? {
        if let values = params as? [String: Any] { return values["enable"] as? Bool }
        guard let text = params as? String else { return nil }
        if let data = text.data(using: .utf8),
           let values = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let enable = values["enable"] as? Bool {
            return enable
        }
        switch text.lowercased() {
        case "true", "1": return true
        case "false", "0": return false
        // Read as "off", a typing error would take the protection away without a word.
        default: return nil
        }
    }
}
