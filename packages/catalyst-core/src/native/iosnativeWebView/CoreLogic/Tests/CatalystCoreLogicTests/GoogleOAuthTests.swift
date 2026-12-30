import CryptoKit
import XCTest
@testable import CatalystCoreLogic

final class GoogleOAuthTests: XCTestCase {
    private let flow = GoogleOAuth(clientId: "12-ab.apps.googleusercontent.com", serverClientId: "web.apps.googleusercontent.com")

    private func query(_ text: String?) -> [String: String] {
        var parts = URLComponents()
        parts.percentEncodedQuery = text
        return Dictionary(uniqueKeysWithValues: (parts.queryItems ?? []).map { ($0.name, $0.value ?? "") })
    }

    private func callback(_ query: String) throws -> URL {
        try XCTUnwrap(URL(string: "com.googleusercontent.apps.12-ab:/oauth2callback?\(query)"))
    }

    func testAsksGoogleTheWayItsSDKDoes() throws {
        let url = try XCTUnwrap(flow.authorizationURL(scopes: ["https://a.test/x", "email"], hint: "a+b@c.test", nonce: "n"))
        XCTAssertEqual(url.host, "accounts.google.com")
        let values = query(URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedQuery)
        XCTAssertEqual(values["redirect_uri"], "com.googleusercontent.apps.12-ab:/oauth2callback")
        XCTAssertEqual(values["scope"], "openid email profile https://a.test/x")
        XCTAssertEqual(values["audience"], "web.apps.googleusercontent.com")
        XCTAssertEqual(values["login_hint"], "a+b@c.test")
        XCTAssertEqual(values["nonce"], "n")
        let hash = GoogleOAuth.base64URL(Data(SHA256.hash(data: Data(flow.verifier.utf8))))
        XCTAssertEqual(values["code_challenge"], hash)
        XCTAssertFalse(url.absoluteString.contains(flow.verifier))
    }

    func testTakesACodeOnlyWithItsOwnState() throws {
        XCTAssertEqual(try flow.code(from: callback("state=\(flow.state)&code=4%2Fx")), "4/x")
        XCTAssertThrowsError(try flow.code(from: callback("state=other&code=4")))
        XCTAssertThrowsError(try flow.code(from: callback("state=\(flow.state)")))
        XCTAssertThrowsError(try flow.code(from: callback("state=\(flow.state)&error=access_denied"))) {
            XCTAssertEqual($0 as? GoogleOAuth.Failure, .cancelled)
        }
    }

    func testExchangesTheCodeWithTheVerifier() throws {
        let request = flow.tokenRequest(code: "4/x+y")
        XCTAssertEqual(request.httpMethod, "POST")
        let values = query(String(data: try XCTUnwrap(request.httpBody), encoding: .utf8))
        XCTAssertEqual(values["code"], "4/x+y")
        XCTAssertEqual(values["code_verifier"], flow.verifier)
        XCTAssertNil(values["client_secret"])
    }

    func testReadsThePersonFromTheIDToken() throws {
        let claims = GoogleOAuth.base64URL(Data(#"{"email":"a@b.test","name":"Zoë","picture":"https://p.test/1","nonce":"n"}"#.utf8))
        let answer = Data(#"{"id_token":"h.\#(claims).s","server_code":"sc","access_token":"at"}"#.utf8)
        let result = try GoogleOAuth.result(from: answer, nonce: "n")
        XCTAssertEqual(result as? [String: String], [
            "idToken": "h.\(claims).s", "provider": "google", "email": "a@b.test", "name": "Zoë",
            "photoUrl": "https://p.test/1", "serverAuthCode": "sc",
        ])
        XCTAssertThrowsError(try GoogleOAuth.result(from: answer, nonce: "other"))
    }

    func testSaysWhyGoogleRefused() {
        XCTAssertThrowsError(try GoogleOAuth.result(from: Data(#"{"error":"invalid_grant","error_description":"Bad"}"#.utf8))) {
            XCTAssertEqual($0 as? GoogleOAuth.Failure, .refused("Bad"))
        }
        XCTAssertThrowsError(try GoogleOAuth.result(from: Data("<html>".utf8)))
    }
}
