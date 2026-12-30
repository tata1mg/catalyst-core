import XCTest
@testable import CatalystCoreLogic

final class ScreenSecurePolicyTests: XCTestCase {
    func testReadsEveryShapeThePageSends() {
        XCTAssertEqual(ScreenSecurePolicy.parseEnable(["enable": true]), true)
        XCTAssertEqual(ScreenSecurePolicy.parseEnable("{\"enable\":false}"), false)
        XCTAssertEqual(ScreenSecurePolicy.parseEnable("true"), true)
        XCTAssertEqual(ScreenSecurePolicy.parseEnable("1"), true)
        XCTAssertEqual(ScreenSecurePolicy.parseEnable("False"), false)
        XCTAssertEqual(ScreenSecurePolicy.parseEnable("0"), false)
    }

    func testRejectsWhatIsNotAnAnswer() {
        XCTAssertNil(ScreenSecurePolicy.parseEnable(nil))
        XCTAssertNil(ScreenSecurePolicy.parseEnable(["enable": "yes"]))
        for text in ["no", "ture", "", "{\"enable\":\"no\"}"] { XCTAssertNil(ScreenSecurePolicy.parseEnable(text), text) }
    }
}
