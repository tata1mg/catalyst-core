import CryptoKit
import Foundation

/// Google's sign-in for installed apps: an authorization code with PKCE, fetched in the system's browser window and
/// exchanged for the tokens. The parameters are the ones the GoogleSignIn SDK sends. The Mac app uses this and not the
/// SDK, which on macOS keeps its session in a keychain that only an app with a provisioning profile may open.
public struct GoogleOAuth {
    public enum Failure: Error, Equatable {
        case cancelled
        case refused(String)
    }

    /// The iOS client: Google hands its answer to this id written backwards, as a URL scheme.
    public let clientId: String
    /// The web client, which the ID token is made out to, so a server checks it as it does the phones'.
    public let serverClientId: String
    public let state: String
    let verifier: String

    public init(clientId: String, serverClientId: String) {
        self.clientId = clientId
        self.serverClientId = serverClientId
        state = Self.random()
        verifier = Self.random()
    }

    public var callbackScheme: String { clientId.split(separator: ".").reversed().joined(separator: ".").lowercased() }
    var redirectURI: String { "\(callbackScheme):/oauth2callback" }

    public func authorizationURL(scopes: [String] = [], hint: String? = nil, nonce: String? = nil) -> URL? {
        var all = ["openid", "email", "profile"]
        for scope in scopes where !all.contains(scope) { all.append(scope) }
        var values = [
            "client_id": clientId,
            "redirect_uri": redirectURI,
            "response_type": "code",
            "scope": all.joined(separator: " "),
            "state": state,
            "code_challenge": Self.base64URL(Data(SHA256.hash(data: Data(verifier.utf8)))),
            "code_challenge_method": "S256",
            "include_granted_scopes": "true",
            "audience": serverClientId,
        ]
        values["login_hint"] = hint
        values["nonce"] = nonce
        var address = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")
        address?.percentEncodedQuery = Self.form(values)
        return address?.url
    }

    /// The code in the address Google came back to. An answer to a question this app did not ask is refused.
    public func code(from callback: URL) throws -> String {
        let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let values = Dictionary(items.map { ($0.name, $0.value ?? "") }) { first, _ in first }
        guard values["state"] == state else { throw Failure.refused("Google sign-in returned an unexpected answer") }
        if let error = values["error"] { throw error == "access_denied" ? Failure.cancelled : Failure.refused(error) }
        guard let code = values["code"], !code.isEmpty else { throw Failure.refused("Google sign-in returned no code") }
        return code
    }

    public func tokenRequest(code: String) -> URLRequest {
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!) // swiftlint:disable:this force_unwrapping
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(Self.form([
            "client_id": clientId,
            "code": code,
            "code_verifier": verifier,
            "grant_type": "authorization_code",
            "redirect_uri": redirectURI,
            "audience": serverClientId,
        ]).utf8)
        return request
    }

    /// What useGoogleSignIn hands the page, with the keys of the iOS app, from Google's answer to `tokenRequest`.
    public static func result(from data: Data, nonce: String? = nil) throws -> [String: Any] {
        let answer = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        guard let idToken = answer["id_token"] as? String else {
            let reason = answer["error_description"] ?? answer["error"]
            throw Failure.refused(reason as? String ?? "No ID token returned from Google sign-in")
        }
        // Read for the name and the picture only: the token came straight from Google, and a server must verify it.
        let claims = claims(of: idToken)
        if let nonce, claims["nonce"] as? String != nonce {
            throw Failure.refused("Google sign-in returned an unexpected answer")
        }
        var result: [String: Any] = ["idToken": idToken, "provider": "google"]
        for (key, value) in [
            "email": claims["email"], "name": claims["name"], "photoUrl": claims["picture"],
            "serverAuthCode": answer["server_code"],
        ] {
            if let text = value as? String, !text.isEmpty { result[key] = text }
        }
        return result
    }

    static func claims(of token: String) -> [String: Any] {
        let parts = token.split(separator: ".")
        guard parts.count == 3 else { return [:] }
        var text = parts[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while text.count % 4 != 0 { text += "=" }
        return Data(base64Encoded: text).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
    }

    static func base64URL(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    /// 32 bytes from the system's secure generator.
    private static func random() -> String {
        base64URL(SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) })
    }

    private static func form(_ values: [String: String]) -> String {
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        return values.sorted { $0.key < $1.key }
            .map { "\($0.key)=\($0.value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")" }
            .joined(separator: "&")
    }
}
