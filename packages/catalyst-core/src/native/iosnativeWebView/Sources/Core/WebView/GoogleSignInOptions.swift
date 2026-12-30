import Foundation

/// What the page passes to googleSignIn: a client id, or these keys as an object or JSON.
struct GoogleSignInOptions {
    let clientId: String?
    let nonce: String?
    let hint: String?
    let additionalScopes: [String]?
    let autoSelect: Bool
    let filterByAuthorizedAccounts: Bool

    static func from(params: Any?) -> GoogleSignInOptions {
        if let stringParam = params as? String, !stringParam.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            if let data = stringParam.data(using: .utf8),
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                return GoogleSignInOptions.fromDictionary(json)
            }

            let trimmed = stringParam.trimmingCharacters(in: .whitespacesAndNewlines)
            return GoogleSignInOptions(
                clientId: trimmed,
                nonce: nil,
                hint: nil,
                additionalScopes: nil,
                autoSelect: false,
                filterByAuthorizedAccounts: false
            )
        }

        if let dict = params as? [String: Any] {
            return GoogleSignInOptions.fromDictionary(dict)
        }

        return GoogleSignInOptions(
            clientId: nil,
            nonce: nil,
            hint: nil,
            additionalScopes: nil,
            autoSelect: false,
            filterByAuthorizedAccounts: false
        )
    }

    private static func fromDictionary(_ dict: [String: Any]) -> GoogleSignInOptions {
        func clean(_ value: String?) -> String? {
            guard let value = value?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty else { return nil }
            return value
        }

        let resolvedClientId = clean(dict["clientId"] as? String) ??
            clean(dict["webClientId"] as? String)

        let nonce = clean(dict["nonce"] as? String)
        let hint = clean(dict["hint"] as? String ?? dict["email"] as? String)
        var scopes: [String]?

        if let scopesArray = dict["additionalScopes"] as? [String] {
            let filtered = scopesArray.compactMap { clean($0) }
            scopes = filtered.isEmpty ? nil : filtered
        } else if let scopesString = clean(dict["additionalScopes"] as? String) {
            let splitScopes = scopesString.split(separator: ",").map { clean(String($0)) }.compactMap { $0 }
            scopes = splitScopes.isEmpty ? nil : splitScopes
        }

        return GoogleSignInOptions(
            clientId: resolvedClientId,
            nonce: nonce,
            hint: hint,
            additionalScopes: scopes,
            autoSelect: dict["autoSelect"] as? Bool ?? false,
            filterByAuthorizedAccounts: dict["filterByAuthorizedAccounts"] as? Bool ?? false
        )
    }
}
