import XCTest
@testable import CatalystCoreLogic

final class NotificationConfigTests: XCTestCase {
    func testReadsWhatThePageSends() throws {
        let config = try XCTUnwrap(NotificationConfig.fromPage("""
        {"title":"T","body":"B","sound":"urgent","style":"ACTION_BUTTONS","badge":3,"vibrate":false,"autoCancel":false,
         "largeImage":"https://a.test/i.png","data":{"id":7},"actions":[{"title":"Yes","action":"yes"},{"title":"No"}]}
        """))
        XCTAssertEqual(config.title, "T")
        XCTAssertEqual(config.channel, "urgent")
        XCTAssertEqual(config.style, "ACTION_BUTTONS")
        XCTAssertEqual(config.badge, 3)
        XCTAssertFalse(config.vibrate)
        XCTAssertFalse(config.autoCancel)
        XCTAssertEqual(config.data?["id"]?.value as? Int, 7)
        XCTAssertEqual(config.actions?.map(\.action), ["yes"])
    }

    func testNeedsOnlyATitleAndABody() throws {
        let config = try XCTUnwrap(NotificationConfig.fromPage("{\"title\":\"T\",\"body\":\"B\"}"))
        XCTAssertEqual([config.channel, config.style], ["default", "BASIC"])
        XCTAssertTrue(config.vibrate && config.autoCancel)
        XCTAssertNil(config.actions)
        for broken in [nil, "", "x", "{\"title\":\"T\"}"] { XCTAssertNil(NotificationConfig.fromPage(broken)) }
    }
}
