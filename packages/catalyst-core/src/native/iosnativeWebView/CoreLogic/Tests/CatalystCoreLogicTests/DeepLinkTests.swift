import XCTest
@testable import CatalystCoreLogic

final class DeepLinkTests: XCTestCase {
    private func target(_ link: String, app: String = "https://shop.test:8443/home?x=1") throws -> String? {
        DeepLink.target(of: try XCTUnwrap(URL(string: link)), appURL: try XCTUnwrap(URL(string: app)))?.absoluteString
    }

    func testIsAPageOfTheApp() throws {
        XCTAssertEqual(try target("shop://orders/12?from=mail#top"), "https://shop.test:8443/orders/12?from=mail#top")
        XCTAssertEqual(try target("shop:///orders/12"), "https://shop.test:8443/orders/12")
        XCTAssertEqual(try target("shop:orders/12"), "https://shop.test:8443/orders/12")
        XCTAssertEqual(try target("shop://"), "https://shop.test:8443/")
        XCTAssertEqual(try target("shop://search?q=a%20b%26c"), "https://shop.test:8443/search?q=a%20b%26c")
    }

    func testNeverLeavesTheApp() throws {
        for link in ["shop:////evil.test/x", "shop://evil.test//x", "shop://user:pw@evil.test:1/x"] {
            XCTAssertEqual(try target(link)?.hasPrefix("https://shop.test:8443/"), true, link)
        }
    }
}
