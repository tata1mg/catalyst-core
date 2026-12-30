/**
 * Asks the native shell (Android or iOS) for microphone permission, so the page can record with getUserMedia({ audio }).
 *
 * Resolves "GRANTED" once the app holds it, and rejects when the user refuses. Resolves null when there is nothing to ask
 * or nobody answers: a plain browser (it prompts by itself), a page where WebBridge is not set up, or a shell built before
 * the command existed (Android reports that at once; an iOS shell announces its commands in `window.CatalystShell.capabilities`, and one without the entry is not waited for). In those cases
 * getUserMedia decides.
 */
export declare const requestMicrophonePermission: () => Promise<string | null>;
