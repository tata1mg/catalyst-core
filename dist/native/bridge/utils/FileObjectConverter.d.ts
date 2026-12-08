/**
 * FileObjectConverter
 * Converts base64 and URL file data to JavaScript File objects
 * for direct use in FormData and POST API calls
 */
/**
 * Convert base64 data URI to File object (synchronous)
 * @param {string} base64String - Base64 data URI (e.g., "data:image/jpeg;base64,...")
 * @param {string} filename - Desired filename for the File object
 * @param {string} mimeType - MIME type (e.g., "image/jpeg")
 * @returns {File} JavaScript File object
 * @throws {Error} If base64 string is invalid or conversion fails
 */
export declare function base64ToFile(base64String: any, filename: any, mimeType: any): File;
/**
 * Fetch file from URL and convert to File object (asynchronous)
 * Used for Framework Server routes (localhost:8080)
 * @param {string} url - File URL (e.g., "http://localhost:8080/file/xyz")
 * @param {string} filename - Desired filename for the File object
 * @param {string} mimeType - MIME type (e.g., "image/jpeg")
 * @returns {Promise<File>} JavaScript File object
 * @throws {Error} If fetch fails or conversion fails
 */
export declare function urlToFile(url: any, filename: any, mimeType: any): Promise<File>;
/**
 * Check if a File object can be created from the given transport type
 * @param {string} transport - Transport type (BRIDGE_BASE64, FRAMEWORK_SERVER, CONTENT_PROVIDER)
 * @returns {boolean} True if File object can be created
 */
export declare function canCreateFileObject(transport: any): boolean;
/**
 * Get user-friendly error message for unsupported transport
 * @param {string} transport - Transport type
 * @returns {string} Error message
 */
export declare function getUnsupportedTransportMessage(transport: any): string;
