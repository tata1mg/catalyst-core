import XCTest
@testable import CatalystCoreLogic

final class ScreenSecurePolicyTests: XCTestCase {
    func testReadsEveryShapeThePageSends() {
        XCTAssertEqual(ScreenSecurePolicy.parseEnable(["enable": true]), true)
        XCTAssertEqual(ScreenSecurePolicy.parseEnable("{\"enable\":false}"), false)
        XCTAssertEqual(ScreenSecurePolicy.parseEnable("true"), true)
        XCTAssertEqual(ScreenSecurePolicy.parseEnable("1"), true)
        XCTAssertEqual(ScreenSecurePolicy.parseEnable("no"), false)
    }

    func testRejectsWhatIsNotAnAnswer() {
        XCTAssertNil(ScreenSecurePolicy.parseEnable(nil))
        XCTAssertNil(ScreenSecurePolicy.parseEnable(["enable": "yes"]))
    }
}
