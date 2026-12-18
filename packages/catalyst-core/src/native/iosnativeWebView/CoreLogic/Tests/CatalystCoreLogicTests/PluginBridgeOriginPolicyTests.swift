import XCTest
@testable import CatalystCoreLogic

final class PluginBridgeOriginPolicyTests: XCTestCase {
    private let app = URL(string: "https://app.example.com/home?x=1")

    private func allowed(_ source: String?, main: Bool = true, trusted: URL? = nil, rules: [String] = []) -> Bool {
        PluginBridgeOriginPolicy.isAllowed(
            isMainFrame: main,
            sourceURL: source.flatMap(URL.init(string:)),
            trustedURL: trusted ?? app,
            allowedUrlRules: rules
        )
    }

    func testSameOriginDifferentPathIsAllowed() {
        XCTAssertTrue(allowed("https://app.example.com/other/page"))
    }

    func testHostCaseAndExplicitDefaultPortCompareEqual() {
        XCTAssertTrue(allowed("https://APP.example.com:443/"))
        XCTAssertTrue(allowed("http://localhost:80/", trusted: URL(string: "http://localhost")))
    }

    func testAnExplicitDefaultPortOnTheTrustedSideComparesEqualToNone() {
        let trusted = URL(string: "https://app.example:443/start")
        XCTAssertTrue(allowed("https://app.example/record", trusted: trusted))
        XCTAssertTrue(allowed("https://app.example:443/record", trusted: URL(string: "https://app.example/start")))
        XCTAssertFalse(allowed("https://app.example:8443/record", trusted: trusted))
        XCTAssertFalse(allowed("https://other.example/record", trusted: trusted))
    }

    func testDevServerOriginWithPort() {
        let dev = URL(string: "http://192.168.0.6:3005/")
        XCTAssertTrue(allowed("http://192.168.0.6:3005/some/route", trusted: dev))
        XCTAssertFalse(allowed("http://192.168.0.6:3006/", trusted: dev))
    }

    func testDifferentHostSchemeOrPortIsRejected() {
        XCTAssertFalse(allowed("https://evil.example.com/"))
        XCTAssertFalse(allowed("http://app.example.com/"))
        XCTAssertFalse(allowed("https://app.example.com:8443/"))
    }

    func testLookalikeHostsAreRejected() {
        XCTAssertFalse(allowed("https://app.example.com.evil.com/"))
        XCTAssertFalse(allowed("https://evilapp.example.com/"))
        XCTAssertFalse(allowed("https://sub.app.example.com/"))
    }

    func testSubframeIsRejectedEvenWhenSameOrigin() {
        XCTAssertFalse(allowed("https://app.example.com/", main: false))
    }

    func testFailsClosedWithoutOrigins() {
        XCTAssertFalse(allowed(nil))
        XCTAssertFalse(allowed("https://app.example.com/", trusted: URL(string: "not a url")))
        XCTAssertFalse(PluginBridgeOriginPolicy.isAllowed(isMainFrame: true, sourceURL: nil, trustedURL: nil))
    }

    func testNonHTTPSchemesAreNeverAllowed() {
        XCTAssertFalse(allowed("file:///etc/hosts"))
        XCTAssertFalse(allowed("about:blank"))
        XCTAssertFalse(allowed("javascript:alert(1)"))
        XCTAssertFalse(allowed("https://app.example.com/", trusted: URL(string: "file:///app/index.html")))
    }

    func testExplicitPrefixRulesFromAccessControlAllowExactOrigins() {
        let rules = [" https://Partner.Example.com/* ", "http://10.0.2.2:8080/*"]
        XCTAssertTrue(allowed("https://partner.example.com/checkout", rules: rules))
        XCTAssertTrue(allowed("https://partner.example.com:443/", rules: rules))
        XCTAssertTrue(allowed("http://10.0.2.2:8080/callback", rules: rules))
        // App's own origin stays allowed even when rules are empty or omit it
        XCTAssertTrue(allowed("https://app.example.com/home", rules: rules))
        // Different port/scheme or lookalike hosts are still rejected
        XCTAssertFalse(allowed("https://partner.example.com:8443/", rules: rules))
        XCTAssertFalse(allowed("http://partner.example.com/", rules: rules))
        XCTAssertFalse(allowed("https://partner.example.com.evil.com/", rules: rules))
        // Subframe never allowed even when the origin matches a rule
        XCTAssertFalse(allowed("https://partner.example.com/", main: false, rules: rules))
    }

    func testSubstringSuffixBareAndWildcardRulesAreIgnoredForOriginGate() {
        let unsafeRules = [
            "*partner.example.com*",
            "*.partner.example.com",
            "partner.example.com",
            "https://partner.example.com",
            "https://partner.example.com*",
            "https://*.partner.example.com/*",
            "http://localhost:*",
            "https://partner.example.com/sub/*",
            "https://user:pass@partner.example.com/*",
            "file:///tmp/*",
        ]
        XCTAssertFalse(allowed("https://partner.example.com/", rules: unsafeRules))
        XCTAssertFalse(allowed("https://sub.partner.example.com/", rules: unsafeRules))
        XCTAssertFalse(allowed("http://localhost:3005/", rules: unsafeRules))
        XCTAssertFalse(allowed("https://partner.example.com/sub/page", rules: unsafeRules))
    }

    func testExplicitPrefixRulesWorkEvenIfTrustedAppUrlIsNilButFailClosedOtherwise() {
        let rules = ["https://partner.example.com/*"]
        XCTAssertTrue(PluginBridgeOriginPolicy.isAllowed(
            isMainFrame: true,
            sourceURL: URL(string: "https://partner.example.com/"),
            trustedURL: nil,
            allowedUrlRules: rules
        ))
        XCTAssertFalse(PluginBridgeOriginPolicy.isAllowed(
            isMainFrame: true,
            sourceURL: URL(string: "https://other.example.com/"),
            trustedURL: nil,
            allowedUrlRules: rules
        ))
    }
}
