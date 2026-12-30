import XCTest
@testable import CatalystCoreLogic

final class PushPayloadTests: XCTestCase {
    private let alert: [String: Any] = ["alert": ["title": "T", "body": "B"]]

    private func data(_ userInfo: [AnyHashable: Any]) -> NSDictionary { PushPayload.data(from: userInfo) as NSDictionary }

    func testFindsTheDataOfEverySender() {
        XCTAssertEqual(data(["notificationData": ["id": 7]]), ["id": 7], "the app itself")
        XCTAssertEqual(data(["aps": alert, "data": ["id": 7]]), ["id": 7], "APNs")
        XCTAssertEqual(data(["aps": alert, "data": #"{"id":7}"#, "gcm.message_id": "1"]), ["id": 7], "Firebase")
        XCTAssertEqual(data(["aps": alert, "payload": #"{"title":"T","data":{"id":7}}"#]), ["id": 7], "payload")
        XCTAssertEqual(data(["aps": alert, "data": "x"]), [:])
        XCTAssertEqual(data(["aps": alert]), [:])
    }

    func testTheAppShowsOnlyWhatTheSystemDoesNot() throws {
        let payload = #"{"title":"T","body":"B","style":"ACTION_BUTTONS","actions":[{"title":"Yes","action":"yes"}]}"#
        let silent: [String: Any] = ["content-available": 1]
        for userInfo: [AnyHashable: Any] in [["aps": silent, "payload": payload], ["aps": silent, "data": ["payload": payload]]] {
            let config = try XCTUnwrap(PushPayload.notification(from: userInfo))
            XCTAssertEqual(config.title, "T")
            XCTAssertEqual(config.actions?.map(\.action), ["yes"])
        }
        XCTAssertNil(PushPayload.notification(from: ["aps": alert, "payload": payload]))
        XCTAssertNil(PushPayload.notification(from: ["aps": silent, "payload": #"{"title":"T"}"#]))
        XCTAssertNil(PushPayload.notification(from: ["aps": silent]))
    }
}
