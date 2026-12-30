export interface SpeechSupportReply {
    available: boolean;
    onDevice: boolean;
    language: string;
    installed?: boolean;
    reason?: string;
}
export interface SpeechListener {
    /** The language this subscriber asks about. */
    language: () => string;
    onSupport: (reply: SpeechSupportReply) => void;
    onState: (state: string) => void;
    onPartial: (text: string) => void;
    onFinal: (text: string) => void;
    onError: (code: string, message: string) => void;
}
export declare const inApp: () => boolean;
/** Starts listening to the shell. Returns the function that stops (the subscriber leaving ends its own session). */
export declare function subscribe(listener: SpeechListener): () => void;
/**
 * Asks whether this language can be recognised on the device. A language already answered is replied to at once; one
 * already asked is not asked again (the reply reaches every subscriber). Returns false when the shell has no such command.
 */
export declare function requestSupport(listener: SpeechListener): boolean;
/** Starts a session owned by this subscriber. `false` = the shell has no such command; `"busy"` = another subscriber owns the session; `true` = started. */
export declare function startSession(listener: SpeechListener): boolean | "busy";
/** Ends the session if this subscriber owns it; the final text still arrives. */
export declare function stopSession(listener: SpeechListener): void;
/** The language replied to already, if any (a subscriber joining late). */
export declare function cachedSupport(language: string): SpeechSupportReply | undefined;
/** For tests: drop every subscriber and the shell registration. */
export declare function resetSpeechBus(): void;
