import XCTest
@testable import CatalystCoreLogic

final class NotificationLinkTests: XCTestCase {
    private func query(_ address: String) throws -> [String: String] {
        let items = try XCTUnwrap(URLComponents(string: address)).queryItems ?? []
        return Dictionary(uniqueKeysWithValues: items.map { ($0.name, $0.value ?? "") })
    }

    func testIsTheNotificationPage() {
        XCTAssertEqual(NotificationLink.address(baseURL: "https://shop.test"), "https://shop.test/notification")
        XCTAssertEqual(
            NotificationLink.address(baseURL: "https://shop.test", action: "reply"),
            "https://shop.test/notification?action=reply"
        )
    }

    func testKeepsTheDataWhole() throws {
        let data: [String: Any] = ["text": "a & b + c = 50% #1 ü?", "id": 7, "more": ["x": [1, 2]]]
        let address = NotificationLink.address(baseURL: "https://shop.test", action: "a&b", data: data)
        let values = try query(address)
        XCTAssertEqual(values["action"], "a&b")
        let json = try JSONSerialization.jsonObject(with: Data(XCTUnwrap(values["data"]).utf8)) as? NSDictionary
        XCTAssertEqual(json, data as NSDictionary)
        XCTAssertFalse(address.contains("+"))
        XCTAssertNotNil(URL(string: address))
    }

    func testLeavesOutWhatIsNotJSON() {
        XCTAssertEqual(NotificationLink.address(baseURL: "x:", data: ["d": Date()]), "x:/notification")
    }
}
