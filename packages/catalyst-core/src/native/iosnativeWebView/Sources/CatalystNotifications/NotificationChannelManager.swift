import Foundation
import os
import UserNotifications
import CatalystCoreLogic

// MARK: - Channel Management

class NotificationChannelManager {
    static func setupChannels() {
        let center = UNUserNotificationCenter.current()

        // Create categories for action buttons
        var categories = Set<UNNotificationCategory>()

        // Default category (no actions)
        let defaultCategory = UNNotificationCategory(
            identifier: "DEFAULT",
            actions: [],
            intentIdentifiers: [],
            options: []
        )
        categories.insert(defaultCategory)

        // Action buttons category
        let actionCategory = UNNotificationCategory(
            identifier: "ACTION_BUTTONS",
            actions: createDefaultActions(),
            intentIdentifiers: [],
            options: [.customDismissAction]
        )
        categories.insert(actionCategory)

        center.setNotificationCategories(categories)

        let logger = Logger(subsystem: Bundle.main.bundleIdentifier ?? "com.app", category: "NotificationChannelManager")
        logger.info("Notification channels and categories configured")
    }

    private static func createDefaultActions() -> [UNNotificationAction] {
        return []
    }

    static func createActionsFromConfig(_ actions: [NotificationAction]) -> [UNNotificationAction] {
        return actions.map { actionConfig in
            UNNotificationAction(
                identifier: actionConfig.action,
                title: actionConfig.title,
                options: []
            )
        }
    }

    static func getChannelConfig(_ channelId: String) -> NotificationChannel {
        return NotificationChannel(rawValue: channelId) ?? .default
    }
}
