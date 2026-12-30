export declare function parseAIConfig(raw: string | undefined): Record<string, any>;
/**
 * Where the AI route is mounted. Anything that is not a plain, non-root path (a number, an object, "/", a pattern or a path
 * with spaces) falls back to "/ai": "/" would put the large-body parser in front of every route in the app, and a malformed
 * value can make app.use() throw at startup. The body parser and the router both use this one answer.
 */
export declare function resolveAIBasePath(raw: unknown): string;
export interface AIBodyParserOptions {
    installed?: boolean;
}
/** True when catalyst-ai/route resolves from the app workspace or cwd. */
export declare function isCatalystAIInstalled(searchPaths?: string[]): boolean;
/** { basePath, limit } for the AI body parser, or null when AI is disabled or unused. */
export declare function resolveAIBodyConfig(aiConfig: Record<string, any> | undefined, options?: AIBodyParserOptions): {
    basePath: string;
    limit: string;
} | null;
export declare function mountAIBodyParser(app: {
    use: (...args: any[]) => unknown;
}, aiConfig: Record<string, any> | undefined, options?: AIBodyParserOptions): void;
