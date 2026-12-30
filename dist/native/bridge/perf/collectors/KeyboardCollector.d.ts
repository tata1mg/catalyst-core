/**
 * KeyboardCollector.js
 *
 * Instruments: bugs #3, #12
 *   #3  keyboard sticky scroll   → keyboard-show → viewport-resize → scroll fires during session
 *                                   if sticky element recalcs during this window it causes thrash
 *   #12 search input no auto-focus → keyboard-show event should fire after route transition to search
 *                                    if it doesn't, the native WebView suppressed programmatic focus
 *
 * Native events received (via index.js router):
 *   keyboard-show  { nativeTime, keyboardHeight }
 *   keyboard-hide  { nativeTime }
 *
 * Spans emitted:
 *   catalyst:session/keyboard   — keyboard-show → viewport settled (Track: Keyboard)
 *                                 detail: keyboardHeight, viewportDelta, hadScrollDuringSession
 *   catalyst:viewport-resize    — visualViewport resize → next rAF (Track: Keyboard)
 *                                 detail: deltaHeight
 */
export declare class KeyboardCollector {
    [key: string]: any;
    constructor(measure: any, nativeToWeb: any);
    init(): void;
    setWaterfallSource(fn: any): void;
    onKeyboardShow(event: any): void;
    onKeyboardHide(event: any): void;
    onScrollDuringKeyboard(): void;
    _observeVisualViewport(): void;
    _closeSession(endTime: any): void;
}
