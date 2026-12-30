/** Options accepted when opening the native camera. */
export interface CameraOptions {
    /** Image quality: `"high"`, `"medium"` or `"low"`. */
    quality?: string;
    /** Image format: `"jpeg"` or `"png"`. */
    format?: string;
    /** Which camera to use: `"front"` or `"rear"`. */
    cameraDevice?: string;
    /** Flash behaviour: `"auto"`, `"on"` or `"off"`. */
    flashMode?: string;
    /** Whether to let the user edit the image after capture. */
    allowEditing?: boolean;
}
/** Configuration accepted when requesting camera permission. */
export interface CameraPermissionConfig {
    /** Ask the native side for a detailed permission payload. */
    includeDetails?: boolean;
    [key: string]: any;
}
/**
 * Camera Utility Module
 * Provides Promise-based camera operations with proper option validation
 */
declare class CameraUtils {
    /**
     * Open camera and capture image
     * @param {Object} options - Camera options
     * @param {string} options.quality - Image quality: 'high', 'medium', 'low'
     * @param {string} options.format - Image format: 'jpeg', 'png'
     * @param {string} options.cameraDevice - Camera device: 'front', 'rear'
     * @param {string} options.flashMode - Flash mode: 'auto', 'on', 'off'
     * @param {boolean} options.allowEditing - Allow image editing after capture
     * @param {Function} registerCallback - Callback registration function
     * @param {Function} unregisterCallback - Callback unregistration function
     * @returns {Promise<Object>} - Promise that resolves with camera result or rejects with error
     */
    static openCamera(options: CameraOptions, registerCallback: (event: string, handler: (data: any) => void) => void, unregisterCallback: (event: string) => void): Promise<any>;
    /**
     * Request camera permission
     * @param {Object} config - Permission configuration
     * @param {boolean} config.includeDetails - Include detailed permission info in response
     * @param {Function} registerCallback - Callback registration function
     * @param {Function} unregisterCallback - Callback unregistration function
     * @returns {Promise<Object>} - Promise that resolves with permission status or rejects with error
     */
    static requestCameraPermission(config: CameraPermissionConfig, registerCallback: (event: string, handler: (data: any) => void) => void, unregisterCallback: (event: string) => void): Promise<any>;
    /**
     * Validate camera options and set defaults
     * @param {Object} options - Raw camera options
     * @returns {Object} - Validated camera options with defaults
     */
    static validateCameraOptions(options: CameraOptions): CameraOptions;
    /**
     * Get default camera options
     * @returns {Object} - Default camera options
     */
    static getDefaultOptions(): {
        quality: string;
        format: string;
        allowEditing: boolean;
    };
    /**
     * Get default permission config
     * @returns {Object} - Default permission config
     */
    static getDefaultPermissionConfig(): {
        includeDetails: boolean;
    };
    /**
     * Validate camera quality
     * @param {string} quality - Quality string to validate
     * @returns {boolean} - True if valid quality
     */
    static isValidQuality(quality: string): boolean;
    /**
     * Validate camera format
     * @param {string} format - Format string to validate
     * @returns {boolean} - True if valid format
     */
    static isValidFormat(format: string): boolean;
    /**
     * Validate camera device
     * @param {string} device - Device string to validate
     * @returns {boolean} - True if valid device
     */
    static isValidDevice(device: string): boolean;
    /**
     * Validate flash mode
     * @param {string} flashMode - Flash mode string to validate
     * @returns {boolean} - True if valid flash mode
     */
    static isValidFlashMode(flashMode: string): boolean;
}
export default CameraUtils;
