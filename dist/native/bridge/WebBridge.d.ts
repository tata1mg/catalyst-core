declare class WebBridge {
    /**
     * Registered callback handlers, keyed by native interface name.
     *
     * Declared without an initializer so it erases to nothing at compile time —
     * the constructor below remains the only thing that assigns it, exactly as
     * before this file was converted.
     */
    handlers: Map<string, (data: any) => void>;
    /** True once this instance has been attached to `window`. */
    initialized: boolean;
    /**
     * True while the bridge is attached but the app has not called
     * {@link WebBridge.init} itself. The hooks attach the bridge on their own
     * (see {@link WebBridge.ensureAttached}); this lets the app's first explicit
     * `init()` still get the result object rather than the "already
     * initialized" path.
     */
    attachedWithoutInit: boolean;
    constructor();
    /**
     * Log initialization info. Called by init(), and by ensureAttached() only
     * inside the native shell, so plain browsers stay quiet.
     */
    _logInitialization(): void;
    /**
     * Creates the bridge and attaches it to `window`. Callers have already
     * checked that `window` exists and has no bridge yet.
     */
    static _attach: () => WebBridge;
    /**
     * Attaches the bridge to `window` if it is not there yet. The hooks in
     * `catalyst-core/hooks` call this when they load, so an app does not have
     * to call {@link WebBridge.init} for them to reach the device.
     *
     * Does nothing during a server render, and nothing when the bridge is
     * already attached. Returns the attached bridge, or null on the server.
     */
    static ensureAttached: () => WebBridge | null;
    /**
     * Static method to initialize WebBridge on window object.
     *
     * Optional when the app uses the hooks from `catalyst-core/hooks`: they
     * attach the bridge themselves. Call it when you need its result
     * (`platform`, `getDeviceInfo`).
     */
    static init: () => any;
    /**
     * Main callback handler called by native platforms
     * @param {string} interfaceName - The callback interface name
     * @param {any} data - Data from native platform
     */
    callback: (interfaceName: any, data: any) => void;
    /**
     * Register a callback handler for a native interface
     * @param {string} interfaceName - The callback interface name (from NATIVE_CALLBACKS)
     * @param {function} callback - The callback function to execute
     * @returns {boolean} - Success status
     */
    register: (interfaceName: any, callback: any) => boolean;
    /**
     * Unregister a callback handler
     * @param {string} interfaceName - The callback interface name to unregister
     * @returns {boolean} - Success status
     */
    unregister: (interfaceName: any) => boolean;
    /**
     * Check if a callback interface is registered
     * @param {string} interfaceName - The callback interface name
     * @returns {boolean} - Registration status
     */
    isRegistered: (interfaceName: any) => boolean;
    /**
     * Get all registered callback interfaces
     * @returns {string[]} - Array of registered interface names
     */
    getRegisteredInterfaces: () => string[];
    /**
     * Get handler for a specific interface (for debugging)
     * @param {string} interfaceName - The callback interface name
     * @returns {function|null} - The registered handler or null
     */
    getHandler: (interfaceName: any) => (data: any) => void;
    /**
     * Clear all registered handlers
     */
    clearAll: () => void;
    /**
     * Debug method to log current state
     */
    debug: () => void;
    /**
     * Test callback functionality (for debugging)
     * @param {string} interfaceName - The callback interface to test
     * @param {any} testData - Test data to pass
     */
    testCallback: (interfaceName: any, testData?: string) => void;
    /**
     * Request haptic feedback
     * @param {string} feedbackType - Type of haptic feedback (VIRTUAL_KEY, LONG_PRESS, DEFAULT)
     * @returns {Promise<Object>} - Promise that resolves with haptic feedback result or rejects with error
     */
    requestHapticFeedback: (feedbackType?: string) => Promise<unknown>;
    /**
     * Open camera and capture image
     * @param {Object} options - Camera options (quality, format, cameraDevice, flashMode, allowEditing)
     * @returns {Promise<Object>} - Promise that resolves with camera result or rejects with error
     */
    openCamera: (options?: {}) => Promise<any>;
    /**
     * Request camera permission
     * @param {Object} config - Permission configuration (includeDetails)
     * @returns {Promise<Object>} - Promise that resolves with permission status or rejects with error
     */
    requestCameraPermission: (config?: {}) => Promise<any>;
    getDeviceInfoFromLegacyBridge: (parseDeviceInfo: any) => Promise<unknown>;
    getDeviceInfoFromPluginBridge: (parseDeviceInfo: any) => Promise<unknown>;
    shouldFallbackToLegacyDeviceInfo: (error: any) => boolean;
    /**
     * Get device information
     * @returns {Promise<Object>} - Promise that resolves with device info or rejects with error
     */
    getDeviceInfo: () => Promise<unknown>;
}
/** @docs export:catalyst-core/WebBridge:default */
export default WebBridge;
