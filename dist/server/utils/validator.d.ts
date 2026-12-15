declare const handleError: (e: any) => void;
declare const validatePreInitServer: (fn: any) => any;
declare const validateMiddleware: (fn: any) => any;
declare const validateReducerFunction: (fn: any) => any;
declare const validateConfigFile: (obj: any) => any;
declare const validatePackageJson: (obj: any) => any;
declare const validateModuleAlias: (obj: any) => any;
declare const validateConfigureStore: (fn: any) => any;
declare const validateGetRoutes: (fn: any) => any;
declare const validateCustomDocument: (fn: any) => any;
/**
 * Safely call a function, catching and logging any errors — including a
 * rejected promise if `fn` is async. Used for user-defined hooks
 * (preServerInit, onRouteMatch, onFetcherError, onServerError, etc.) that
 * should never crash the SSR pipeline.
 *
 * Async by necessity: awaiting `fn`'s return value is the only way to catch
 * a rejection in the same try/catch as a synchronous throw. Existing call
 * sites that don't await safeCall(...) are unaffected — they already
 * treated its return value as fire-and-forget — but the rejection now
 * reaches the same structured-error path a sync throw does, instead of
 * surfacing as an unhandled promise rejection.
 */
declare const safeCall: (fn: any, ...args: any[]) => Promise<any>;
/**
 * Same as safeCall, but names the specific hook (e.g. "preServerInit") in the
 * error so it's identifiable rather than generic. Used at call sites that know
 * which hook they're invoking.
 */
declare const safeCallNamed: (hookName: any, fn: any, ...args: any[]) => Promise<any>;
/**
 * Hooks the app put on `export default { ... }` instead of exporting by name.
 * Every reader takes the named export, so these are silently never called.
 * Returns the hook names present on a plain-object default export that have
 * no named export of their own; [] when there is nothing to warn about.
 */
declare const ignoredDefaultHooks: (mod: any) => string[];
export { handleError, validateConfigFile, validateConfigureStore, validateCustomDocument, validateGetRoutes, validatePackageJson, validateReducerFunction, validateModuleAlias, validatePreInitServer, validateMiddleware, safeCall, safeCallNamed, ignoredDefaultHooks, };
