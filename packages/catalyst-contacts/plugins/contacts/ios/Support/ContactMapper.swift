import Contacts
import Foundation

/// Turns a CNContact into the package's JSON contact shape (see src/index.d.ts).
/// Kotlin equivalent: ContactMapper.kt.
enum ContactMapper {
    /// Everything the shape needs. Notes need a special entitlement and photos are large: neither is read.
    static let keysToFetch: [CNKeyDescriptor] = [
        CNContactFormatter.descriptorForRequiredKeys(for: .fullName),
        CNContactIdentifierKey as CNKeyDescriptor,
        CNContactNamePrefixKey as CNKeyDescriptor,
        CNContactGivenNameKey as CNKeyDescriptor,
        CNContactMiddleNameKey as CNKeyDescriptor,
        CNContactFamilyNameKey as CNKeyDescriptor,
        CNContactNameSuffixKey as CNKeyDescriptor,
        CNContactNicknameKey as CNKeyDescriptor,
        CNContactOrganizationNameKey as CNKeyDescriptor,
        CNContactJobTitleKey as CNKeyDescriptor,
        CNContactBirthdayKey as CNKeyDescriptor,
        CNContactEmailAddressesKey as CNKeyDescriptor,
        CNContactPhoneNumbersKey as CNKeyDescriptor,
        CNContactRelationsKey as CNKeyDescriptor,
        CNContactPostalAddressesKey as CNKeyDescriptor,
    ]

    static func json(_ contact: CNContact) -> [String: Any] {
        [
            "id": contact.identifier,
            "displayName": orNull(displayName(contact)),
            "namePrefix": orNull(contact.namePrefix),
            "givenName": orNull(contact.givenName),
            "middleName": orNull(contact.middleName),
            "familyName": orNull(contact.familyName),
            "nameSuffix": orNull(contact.nameSuffix),
            "nickname": orNull(contact.nickname),
            "organization": orNull(contact.organizationName),
            "jobTitle": orNull(contact.jobTitle),
            "birthday": birthday(contact.birthday) ?? NSNull(),
            "emails": contact.emailAddresses.map {
                ["label": orNull(label($0.label)), "value": $0.value as String] as [String: Any]
            },
            "phones": contact.phoneNumbers.map {
                ["label": orNull(label($0.label)), "value": $0.value.stringValue] as [String: Any]
            },
            "relations": contact.contactRelations.map {
                ["label": orNull(label($0.label)), "name": $0.value.name] as [String: Any]
            },
            "addresses": contact.postalAddresses.map {
                [
                    "label": orNull(label($0.label)),
                    "street": orNull($0.value.street),
                    "city": orNull($0.value.city),
                    "region": orNull($0.value.state),
                    "postalCode": orNull($0.value.postalCode),
                    "country": orNull($0.value.country),
                ] as [String: Any]
            },
        ]
    }

    /// The order Android uses for a contact without a name.
    private static func displayName(_ contact: CNContact) -> String? {
        [
            CNContactFormatter.string(from: contact, style: .fullName),
            contact.nickname,
            contact.organizationName,
            contact.phoneNumbers.first?.value.stringValue,
            contact.emailAddresses.first.map { $0.value as String },
        ]
        .compactMap { $0 }
        .first { !$0.isEmpty }
    }

    private static func birthday(_ date: DateComponents?) -> [String: Any]? {
        guard let month = date?.month, let day = date?.day else { return nil }
        return ["year": date?.year.map { $0 as Any } ?? NSNull(), "month": month, "day": day]
    }

    /// Apple's own labels look like `_$!<HomeFAX>!$_` and become "home fax". A label the person typed is kept as it is.
    static func label(_ raw: String?) -> String? {
        guard let raw, raw.hasPrefix("_$!<"), raw.hasSuffix(">!$_") else { return raw }
        return raw.dropFirst(4).dropLast(4)
            .replacingOccurrences(of: "([a-z])([A-Z])", with: "$1 $2", options: .regularExpression)
            .lowercased()
    }

    private static func orNull(_ value: String?) -> Any {
        guard let value, !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return NSNull() }
        return value
    }
}
