export declare const getManifest: () => any;
export declare const getAssetManifest: () => any;
/**
 * Subresource Integrity hashes keyed by script URL, from the build's
 * `.vite/integrity.json`. Empty unless SCRIPT_INTEGRITY_ENABLE is true and the
 * build wrote the file.
 */
export declare const getIntegrityManifest: () => Record<string, string>;
