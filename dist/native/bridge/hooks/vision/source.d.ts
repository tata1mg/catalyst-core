export interface PhotoLike {
    fileSrc: string;
    mimeType?: string;
}
export type ImageSource = string | Blob | PhotoLike;
export declare class VisionSourceError extends Error {
    code: string;
}
export declare const MAX_SOURCE_BYTES: number;
/**
 * Accepts a data: URL, a blob:/http(s) URL (including the iOS framework server's https://localhost file URLs),
 * a File/Blob, or a captured photo ({ fileSrc, mimeType }). Rejects anything that is not an image.
 */
export declare function toImageDataUrl(source: ImageSource, options?: {
    signal?: AbortSignal;
}): Promise<string>;
