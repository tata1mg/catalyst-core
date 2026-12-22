//
//  PluginBridgeOriginPolicy.swift
//
//  Decides whether a message to the plugin bridge came from the app's own page.
//  Plugins run native code (on-device AI, device info, ...), so only the page the app loaded may drive them:
//  not a subframe, and not a page the WebView was later navigated to (an external link, an ad iframe).
//

import Foundation

public enum PluginBridgeOriginPolicy {

    /// "scheme://host:port" with the scheme and host lowercased and the default port made explicit, so
    /// "https://App.example.com" and "https://app.example.com:443" compare equal. Nil for anything that is
    /// not an http(s) URL with a non-wildcard host and no userinfo.
    public static func normalizedOrigin(of url: URL?) -> String? {
        guard let url,
              url.user == nil,
              url.password == nil,
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let host = url.host?.lowercased(),
              !host.isEmpty,
              !host.contains("*") else {
            return nil
        }
        let port = url.port ?? (scheme == "https" ? 443 : 80)
        return "\(scheme)://\(host):\(port)"
    }

    /// Extracts an exact normalized origin from an explicit `accessControl.allowedUrls` prefix rule such as
    /// `"https://partner.example.com/*"` or `"http://localhost:8080/*"`.
    ///
    /// Substring (`*domain*`), suffix (`*.domain`), bare (`https://host`), wildcard-host (`https://*.domain/*`),
    /// wildcard-port (`http://localhost:*`), missing-slash (`https://host*`), and subpath (`https://host/sub/*`)
    /// rules return nil so lookalike hosts cannot widen the native origin gate.
    public static func allowedOrigin(fromPrefixRule rule: String) -> String? {
        let trimmed = rule.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.hasSuffix("/*") else { return nil }
        let prefix = String(trimmed.dropLast())
        guard !prefix.contains("*"),
              let components = URLComponents(string: prefix),
              components.user == nil,
              components.password == nil,
              components.query == nil,
              components.fragment == nil,
              components.path == "/" else {
            return nil
        }
        return normalizedOrigin(of: components.url)
    }

    /// True only for a main-frame message whose origin equals the trusted (app) origin or an explicit origin-prefix
    /// entry in `allowedUrlRules` (`"https://host/*"`). Fails closed: no trusted origin and no matching explicit prefix,
    /// no source origin, a subframe, or an unlisted origin all return false.
    public static func isAllowed(
        isMainFrame: Bool,
        sourceURL: URL?,
        trustedURL: URL?,
        allowedUrlRules: [String] = []
    ) -> Bool {
        guard isMainFrame, let source = normalizedOrigin(of: sourceURL) else {
            return false
        }
        if let trusted = normalizedOrigin(of: trustedURL), source == trusted {
            return true
        }
        return allowedUrlRules.contains { allowedOrigin(fromPrefixRule: $0) == source }
    }
}
