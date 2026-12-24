import Foundation

/// The callbacks that carry a list of contacts to JS: `onPage` for each page, then `onSuccess` with the total.
enum ContactPages {
    /// Keeps each bridge message to some tens of kilobytes.
    static let pageSize = 100

    static func events(_ contacts: [[String: Any]], permission: String?) -> [(name: String, data: [String: Any])] {
        let pages = stride(from: 0, to: contacts.count, by: pageSize).map { start in
            (name: "onPage", data: ["contacts": Array(contacts[start..<min(start + pageSize, contacts.count)])] as [String: Any])
        }
        return pages + [(name: "onSuccess", data: ["total": contacts.count, "permission": permission ?? NSNull()])]
    }
}
