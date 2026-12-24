import Contacts
import XCTest
@testable import ContactsSupport

final class ContactsSupportTests: XCTestCase {
    private func assertJSON(_ actual: [String: Any], _ expected: [String: Any], line: UInt = #line) {
        XCTAssertEqual(actual as NSDictionary, expected as NSDictionary, line: line)
    }

    func testMapsEveryField() {
        let contact = CNMutableContact()
        contact.namePrefix = "Dr."
        contact.givenName = "Asha"
        contact.middleName = "M"
        contact.familyName = "Example"
        contact.nameSuffix = "Jr."
        contact.nickname = "Ash"
        contact.organizationName = "Example Labs"
        contact.jobTitle = "Engineer"
        contact.birthday = DateComponents(year: 1990, month: 5, day: 12)
        contact.emailAddresses = [CNLabeledValue(label: CNLabelWork, value: "asha@example.com")]
        contact.phoneNumbers = [
            CNLabeledValue(label: CNLabelPhoneNumberMobile, value: CNPhoneNumber(stringValue: "+91 98765 43210"))
        ]
        contact.contactRelations = [
            CNLabeledValue(label: CNLabelContactRelationMother, value: CNContactRelation(name: "Meera Example"))
        ]
        let address = CNMutablePostalAddress()
        address.street = "1 Test Street"
        address.city = "Pune"
        address.state = "MH"
        address.postalCode = "411001"
        address.country = "India"
        contact.postalAddresses = [CNLabeledValue(label: CNLabelHome, value: address)]

        assertJSON(ContactMapper.json(contact), [
            "id": contact.identifier,
            "displayName": "Dr. Asha M Example Jr.",
            "namePrefix": "Dr.", "givenName": "Asha", "middleName": "M", "familyName": "Example", "nameSuffix": "Jr.",
            "nickname": "Ash", "organization": "Example Labs", "jobTitle": "Engineer",
            "birthday": ["year": 1990, "month": 5, "day": 12],
            "emails": [["label": "work", "value": "asha@example.com"]],
            "phones": [["label": "mobile", "value": "+91 98765 43210"]],
            "relations": [["label": "mother", "name": "Meera Example"]],
            "addresses": [[
                "label": "home", "street": "1 Test Street", "city": "Pune", "region": "MH",
                "postalCode": "411001", "country": "India",
            ]],
        ])
    }

    func testEmptyFieldsAreNullAndListsAreEmpty() {
        let contact = CNMutableContact()
        let json = ContactMapper.json(contact)
        for key in ["displayName", "givenName", "nickname", "organization", "jobTitle", "birthday"] {
            XCTAssertEqual(json[key] as? NSNull, NSNull(), key)
        }
        for key in ["emails", "phones", "relations", "addresses"] {
            XCTAssertEqual((json[key] as? [Any])?.count, 0, key)
        }
    }

    func testDisplayNameFallsBackWhenThereIsNoName() {
        let contact = CNMutableContact()
        contact.phoneNumbers = [CNLabeledValue(label: nil, value: CNPhoneNumber(stringValue: "555 0100"))]
        XCTAssertEqual(ContactMapper.json(contact)["displayName"] as? String, "555 0100")
        contact.organizationName = "Example Cafe"
        XCTAssertEqual(ContactMapper.json(contact)["displayName"] as? String, "Example Cafe")
    }

    func testBirthdayWithoutAYear() {
        let contact = CNMutableContact()
        contact.birthday = DateComponents(month: 2, day: 29)
        assertJSON(ContactMapper.json(contact)["birthday"] as! [String: Any], ["year": NSNull(), "month": 2, "day": 29])
    }

    func testLabels() {
        XCTAssertEqual(ContactMapper.label(CNLabelPhoneNumberHomeFax), "home fax")
        XCTAssertEqual(ContactMapper.label(CNLabelContactRelationYoungerSister), "younger sister")
        XCTAssertEqual(ContactMapper.label("Holiday home"), "Holiday home")
        XCTAssertNil(ContactMapper.label(nil))
    }

    func testPagesCarryEveryContactOnceAndEndWithTheTotal() {
        let contacts = (0..<250).map { ["id": "\($0)"] as [String: Any] }
        let events = ContactPages.events(contacts, permission: "limited")
        XCTAssertEqual(events.map(\.name), ["onPage", "onPage", "onPage", "onSuccess"])
        let ids = events.dropLast().flatMap { ($0.data["contacts"] as! [[String: Any]]).map { $0["id"] as! String } }
        XCTAssertEqual(ids, (0..<250).map(String.init))
        assertJSON(events.last!.data, ["total": 250, "permission": "limited"])
        XCTAssertEqual(ContactPages.events([], permission: nil).map(\.name), ["onSuccess"])
    }
}
