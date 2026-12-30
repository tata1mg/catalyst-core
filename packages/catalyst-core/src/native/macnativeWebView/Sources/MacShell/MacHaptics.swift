import AppKit
import IOKit

/// The trackpad's own feedback, under the names useHapticFeedback has. macOS has three patterns and plays them only
/// while a finger is on the trackpad; it does not report whether one was felt.
enum MacHaptics {
    /// Whether a trackpad that can move is attached. A mouse and an old trackpad cannot.
    static var isSupported: Bool {
        var iterator: io_iterator_t = 0
        guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("AppleMultitouchDevice"), &iterator)
            == KERN_SUCCESS else { return false }
        defer { IOObjectRelease(iterator) }
        while case let device = IOIteratorNext(iterator), device != 0 {
            defer { IOObjectRelease(device) }
            let value = IORegistryEntryCreateCFProperty(device, "ActuationSupported" as CFString, kCFAllocatorDefault, 0)
            if value?.takeRetainedValue() as? Bool == true { return true }
        }
        return false
    }

    @MainActor
    static func play(_ type: String) {
        let pattern: NSHapticFeedbackManager.FeedbackPattern
        switch type.uppercased() {
        case "HEAVY", "LONG_PRESS", "ERROR", "WARNING", "IMPACT": pattern = .levelChange
        case "MEDIUM", "SUCCESS": pattern = .generic
        default: pattern = .alignment
        }
        NSHapticFeedbackManager.defaultPerformer.perform(pattern, performanceTime: .now)
    }
}
