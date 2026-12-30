/**
 * NativeBridge Utility
 * Handles communication from Web to Native platforms
 * Supports both Android (window.NativeBridge) and iOS (webkit.messageHandlers)
 */
declare class NativeBridgeUtil {
    /**
     * Platform detection, resolved once at construction.
     *
     * Declared without initializers so they erase at compile time — the
     * constructor below stays the only thing that assigns them.
     *
     * These are a snapshot; `isAvailable()` re-detects live for callers that
     * must not read a stale value.
     */
    isAndroid: boolean;
    isIOS: boolean;
    isNativeEnvironment: boolean;
    constructor();
    /**
     * Detect if running on Android WebView
     */
    _detectAndroid(): boolean;
    /**
     * Detect if running on iOS WebView
     */
    _detectIOS(): boolean;
    /**
     * Log environment detection info for debugging
     */
    _logEnvironmentInfo(): void;
    /**
     * Validate command before execution
     */
    _validateCommand(command: any): void;
    /**
     * Execute command on Android platform
     */
    _executeAndroidCommand(command: any, data: any): boolean;
    /**
     * Execute command on iOS platform
     */
    _executeIOSCommand(command: any, data: any): boolean;
    /**
     * Main method to call native commands
     * @param {string} command - The command to execute (from NATIVE_COMMANDS)
     * @param {any} data - Optional data to pass to the native side
     * @returns {boolean} - Success status
     */
    call(command: any, data?: any): boolean;
    /**
     * Video stream methods
     */
    videoStream: {
        /**
         * Start native camera video stream
         * @param {Object} options - Stream options
         *   facing: 'back' | 'front'
         *   format: 'qr' | 'barcode' | 'all'  — format filter (default: 'all')
         *   zoom: { auto: true, initial: 1.0 }  — auto-zoom via ML Kit, initial is multiplier (1.0=1x)
         *   zoom: { auto: false, initial: 2.0 } — manual, starts at 2x
         */
        start: (options?: {}) => boolean;
        /**
         * Stop native camera video stream
         */
        stop: () => boolean;
        /**
         * Set zoom level multiplier (e.g. 1.0 = 1x, 2.0 = 2x)
         * @param {number} zoomPct - multiplier >= 1.0
         */
        setZoom: (zoomPct: any) => boolean;
        /**
         * Enable or disable torch (back camera only)
         * @param {boolean} on
         */
        setTorch: (on: any) => boolean;
        /**
         * Set target FPS range — triggers session restart
         * @param {number|null} min - minimum fps (e.g. 15), null to clear
         * @param {number|null} max - maximum fps (e.g. 30), null to clear
         */
        setFps: (min: any, max: any) => boolean;
        /**
         * Flip between front and back camera — restarts the native session internally
         * Torch resets to off after flip; ON_TORCH_CHANGED(false) fires automatically.
         */
        flip: () => boolean;
    };
    /**
     * Camera-specific methods for easier usage
     */
    camera: {
        /**
         * Open camera for photo capture
         * @param {string} options - JSON string of camera options
         */
        open: (options?: any) => boolean;
        /**
         * Request camera permission
         * @param {string} config - JSON string of permission config
         */
        requestPermission: (config?: any) => boolean;
    };
    /**
     * Microphone-specific methods
     */
    microphone: {
        /**
         * Request microphone (RECORD_AUDIO) permission so the page can record with getUserMedia
         * @param {string} config - JSON string of permission config
         */
        requestPermission: (config?: any) => boolean;
    };
    /**
     * Speech recognition by the platform's own recognizer, on-device only. Answers arrive as SPEECH_RECOGNITION_* callbacks.
     */
    speech: {
        /** @param {string} config - JSON string, e.g. {"language":"en-US"} */
        getSupport: (config?: any) => boolean;
        /** @param {string} config - JSON string, e.g. {"language":"en-US"} */
        start: (config?: any) => boolean;
        stop: () => boolean;
    };
    /**
     * File-specific methods for easier usage
     */
    file: {
        /**
         * Open file picker
         * @param {string|Object|null} options - MIME type string or options object with advanced config
         */
        pick: (options?: string | Record<string, any> | null) => boolean;
        /**
         * Open file with external app
         * @param {string} fileUrl - URL of the file to open
         * @param {string} mimeType - Optional MIME type
         */
        openWithIntent: (fileUrl: any, mimeType?: any) => boolean;
        /**
         * Open a URL in the system browser
         * @param {string} url - URL to open
         */
        openInBrowser: (url: any) => boolean;
    };
    /**
     * Network helpers
     */
    network: {
        /**
         * Request current network status from native side
         */
        getStatus: () => boolean;
    };
    /**
     * Haptic feedback methods
     */
    haptic: {
        /**
         * Request haptic feedback
         * @param {string} feedbackType - Type of haptic feedback
         */
        feedback: (feedbackType?: string) => boolean;
    };
    /**
     * Notification methods for local and push notifications
     */
    notification: {
        /**
         * Schedule a local notification
         * @param {Object} config - Notification configuration object
         */
        scheduleLocal: (config: any) => boolean;
        /**
         * Cancel a local notification
         * @param {string} notificationId - ID of the notification to cancel
         */
        cancelLocal: (notificationId: any) => boolean;
        /**
         * Request notification permission
         */
        requestPermission: () => boolean;
        /**
         * Register for push notifications
         */
        registerForPush: () => boolean;
        /**
         * Update badge count
         * @param {number} count - Badge count number
         */
        updateBadge: (count: any) => boolean;
        /**
         * Subscribe to push notification topic
         * @param {string} topic - Topic name to subscribe to
         */
        subscribeToTopic: (topic: any) => boolean;
        /**
         * Unsubscribe from push notification topic
         * @param {string} topic - Topic name to unsubscribe from
         */
        unsubscribeFromTopic: (topic: any) => boolean;
        /**
         * Get list of subscribed topics
         */
        getSubscribedTopics: () => boolean;
    };
    /**
     * Device info methods
     */
    device: {
        /**
         * Get device information
         * @returns {Promise} - Returns device info through callback
         */
        getDeviceInfo: () => boolean;
    };
    /**
     * Auth methods
     */
    auth: {
        /**
         * Trigger Google Sign-In (Credential Manager)
         * @param {Object} options - config (clientId, nonce, autoSelect, etc.)
         */
        googleSignIn: (options?: {}) => boolean;
    };
    /** Safe area methods
     */
    safeArea: {
        /**
         * Get current safe area insets
         * Returns insets through ON_SAFE_AREA_INSETS_UPDATED callback
         */
        get: () => boolean;
    };
    /**
     * Security methods
     */
    security: {
        /**
         * Enable or disable FLAG_SECURE (prevents screenshots / app-switcher caching)
         * @param {boolean} enable - true to secure, false to unsecure
         */
        setScreenSecure: (enable: any) => boolean;
        /**
         * Query current FLAG_SECURE status
         * Returns result through ON_SCREEN_SECURE_SET callback
         */
        getScreenSecure: () => boolean;
        /**
         * Clear all WebView data (cache, history, cookies, WebStorage)
         * Returns result through ON_WEB_DATA_CLEARED / ON_WEB_DATA_CLEAR_ERROR callback
         */
        clearWebData: () => boolean;
    };
    transition: {
        /**
         * Begin a native transition — native takes a snapshot/overlay of the current screen.
         * @param {Object} options
         *   type: 'slide' | 'fade'
         *   direction: 'left' | 'right' | 'up' | 'down'  (slide only)
         *   duration: number (ms, default 300)
         *   timeout: number (ms, safety timer — native force-fades overlay if commitTransition is never called)
         */
        start: (options?: {}) => boolean;
        /**
         * Commit the transition — native animates the snapshot overlay out, revealing the new page.
         */
        commit: () => boolean;
        /**
         * Cancel the transition — native removes the overlay immediately without animating.
         */
        cancel: () => boolean;
    };
    /**
     * Get environment info
     */
    getEnvironmentInfo(): {
        isAndroid: boolean;
        isIOS: boolean;
        isNativeEnvironment: boolean;
        platform: string;
    };
    /**
     * Check if native bridge is available — live check, never stale
     */
    isAvailable(): boolean;
    /**
     * Debug method to test native bridge connectivity
     */
    testConnection(): void;
}
declare const nativeBridge: NativeBridgeUtil;
export default nativeBridge;
export { NativeBridgeUtil };
