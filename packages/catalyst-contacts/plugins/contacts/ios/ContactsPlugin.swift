import Contacts
import ContactsUI
import ObjectiveC
import UIKit

final class ContactsPlugin: CatalystPlugin {
    func handle(command: String, data: Any?, bridge: PluginBridgeContext) {
        switch command {
        case "pick":
            ContactPicker.present(bridge: bridge)
        case "readAll":
            readAll(bridge: bridge)
        default:
            bridge.contactsError(code: "UNSUPPORTED_COMMAND", message: "Unsupported command: \(command)")
        }
    }

    private func readAll(bridge: PluginBridgeContext) {
        let store = CNContactStore()
        // Asks only the first time. After that it answers at once with what the person chose.
        store.requestAccess(for: .contacts) { _, _ in
            guard let permission = Self.currentPermission() else {
                // iOS never asks again after a refusal: only Settings can change it.
                bridge.contactsError(
                    code: "PERMISSION_DENIED",
                    message: "Contacts permission denied",
                    permission: "blocked"
                )
                return
            }

            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    var contacts: [[String: Any]] = []
                    let request = CNContactFetchRequest(keysToFetch: ContactMapper.keysToFetch)
                    try store.enumerateContacts(with: request) { contact, _ in
                        contacts.append(ContactMapper.json(contact))
                    }
                    bridge.sendContacts(contacts, permission: permission)
                } catch {
                    bridge.contactsError(code: "CONTACTS_READ_FAILED", message: error.localizedDescription)
                }
            }
        }
    }

    /// Nil when the app may not read contacts.
    private static func currentPermission() -> String? {
        let status = CNContactStore.authorizationStatus(for: .contacts)
        if #available(iOS 18.0, *), status == .limited { return "limited" }
        return status == .authorized ? "granted" : nil
    }
}

/// The system picker runs outside the app, so it needs no permission.
private final class ContactPicker: NSObject, CNContactPickerDelegate {
    private static var retainKey: UInt8 = 0
    private let bridge: PluginBridgeContext

    private init(bridge: PluginBridgeContext) {
        self.bridge = bridge
    }

    static func present(bridge: PluginBridgeContext) {
        // The bridge's own viewController is not on screen, and a picker presented from it never shows.
        // UIKit also ignores a second presentation, which would leave the caller waiting forever.
        guard let host = bridge.webView?.window?.rootViewController, host.presentedViewController == nil else {
            bridge.contactsError(code: "PICKER_UNAVAILABLE", message: "Another screen is already open")
            return
        }

        let delegate = ContactPicker(bridge: bridge)
        let picker = CNContactPickerViewController()
        picker.delegate = delegate
        // The picker holds its delegate weakly, and PluginBridge drops the plugin once handle() returns.
        objc_setAssociatedObject(picker, &retainKey, delegate, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
        host.present(picker, animated: true)
    }

    // Implementing the plural method is what turns on multiple selection.
    func contactPicker(_ picker: CNContactPickerViewController, didSelect contacts: [CNContact]) {
        bridge.sendContacts(contacts.map(ContactMapper.json), permission: nil)
    }

    func contactPickerDidCancel(_ picker: CNContactPickerViewController) {
        bridge.callback(eventName: "onCancel", data: nil)
    }
}

private extension PluginBridgeContext {
    func sendContacts(_ contacts: [[String: Any]], permission: String?) {
        for event in ContactPages.events(contacts, permission: permission) {
            callback(eventName: event.name, data: event.data)
        }
    }

    func contactsError(code: String, message: String, permission: String? = nil) {
        let payload: [String: Any] = [
            "code": code,
            "message": message,
            "permission": permission ?? NSNull(),
        ]
        callback(eventName: "onError", data: payload)
    }
}
