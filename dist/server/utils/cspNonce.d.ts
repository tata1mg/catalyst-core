export declare const isCspNonceEnabled: () => boolean;
/** Returns a new random nonce: 16 random bytes, base64-encoded. Call once per request. */
export declare const generateNonce: () => string;
export declare const isValidNonce: (value: unknown) => value is string;
/**
 * Puts the request's nonce on `res.locals.cspNonce`. Mounted before the app's
 * own middlewares, so a middleware in `addMiddlewares` can read it and set a
 * matching Content-Security-Policy header. An app that makes its own nonce
 * overwrites the value, and the renderer uses that one.
 */
export declare const cspNonceMiddleware: (_req: any, res: any, next: any) => void;
