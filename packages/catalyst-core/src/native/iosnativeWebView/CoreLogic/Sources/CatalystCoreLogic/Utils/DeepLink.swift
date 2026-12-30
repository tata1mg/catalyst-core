import Foundation

/// A link in the app's own scheme, as an address in the app: `shop://orders/12?from=mail` is `/orders/12?from=mail`.
public enum DeepLink {
    /// The page `link` stands for, always on `appURL`'s own origin.
    public static func target(of link: URL, appURL: URL) -> URL? {
        guard let parts = URLComponents(url: link, resolvingAgainstBaseURL: false),
              var target = URLComponents(url: appURL, resolvingAgainstBaseURL: false) else { return nil }
        // The part after "//" is the first folder. "///orders" and "shop:orders" are written too.
        let path = (parts.percentEncodedHost ?? "") + "/" + parts.percentEncodedPath
        target.percentEncodedPath = "/" + path.split(separator: "/").joined(separator: "/")
        target.percentEncodedQuery = parts.percentEncodedQuery
        target.percentEncodedFragment = parts.percentEncodedFragment
        return target.url
    }
}
