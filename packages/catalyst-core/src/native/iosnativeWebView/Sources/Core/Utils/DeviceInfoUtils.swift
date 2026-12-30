//
//  DeviceInfoUtils.swift
//  iosnativeWebView
//
//  Created by Catalyst Core
//

import Foundation
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif
import os
import CatalystCoreLogic

private let logger = Logger(subsystem: Bundle.main.bundleIdentifier ?? "com.app", category: "DeviceInfoUtils")

/// Utility class for retrieving device information
/// Provides device model, manufacturer, platform, screen dimensions, and OS version
class DeviceInfoUtils {

    /// Get comprehensive device information
    /// - Returns: Dictionary containing device information or error details
    static func getDeviceInfo() -> [String: Any] {
        logger.debug("Fetching device information")

        let screen = getScreenDimensions()

        // Basic device information
        var deviceInfo: [String: Any] = [
            "model": getDeviceModel(),
            "manufacturer": "Apple",
            "platform": CatalystConstants.platform,
            "systemVersion": getSystemVersion(),
            // Screen dimensions in actual pixels
            "screenWidth": screen.width,
            "screenHeight": screen.height,
            "screenDensity": screen.scale
        ]

        deviceInfo["appInfo"] = ConfigConstants.appInfo

        logger.debug("Device info retrieved successfully: \(deviceInfo.description)")
        return deviceInfo
    }

    /// Get device model name
    /// - Returns: Device model string (e.g., "iPhone", "iPad", "Mac")
    static func getDeviceModel() -> String {
        #if canImport(UIKit)
        return UIDevice.current.model
        #else
        return "Mac"
        #endif
    }

    /// Get system version
    /// - Returns: System version string (e.g., "17.0")
    static func getSystemVersion() -> String {
        #if canImport(UIKit)
        return UIDevice.current.systemVersion
        #else
        let version = ProcessInfo.processInfo.operatingSystemVersion
        return "\(version.majorVersion).\(version.minorVersion).\(version.patchVersion)"
        #endif
    }

    /// Get screen dimensions
    /// - Returns: Tuple containing width, height, and scale factor
    static func getScreenDimensions() -> (width: Int, height: Int, scale: CGFloat) {
        #if canImport(UIKit)
        let size = UIScreen.main.bounds.size
        let scale = UIScreen.main.scale
        #else
        // The screen of the window that has the keyboard focus.
        let size = NSScreen.main?.frame.size ?? .zero
        let scale = NSScreen.main?.backingScaleFactor ?? 1
        #endif
        return (width: Int(size.width * scale), height: Int(size.height * scale), scale: scale)
    }
}
