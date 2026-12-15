export declare function resolveMode(provider: string | undefined): "local" | "native" | "cloud";
/** Engine to pin for the native provider: an explicit option wins, then the provider alias, then config. */
export declare function resolveNativeEngine(provider: string | undefined, explicitEngine: string | undefined, config: {
    engine?: string;
} | null | undefined): string | undefined;
