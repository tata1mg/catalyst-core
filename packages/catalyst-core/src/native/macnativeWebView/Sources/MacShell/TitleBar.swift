import AppKit

/// A page drawn under the title bar (mac.titleBar "overlay").
@MainActor
enum TitleBar {
    /// Sets the CSS variables, in a style sheet of their own so the page's markup is not touched, and lets the empty
    /// part of the page's own top bar move the window, which the page would otherwise swallow.
    static func script(height: Int, buttons: Int) -> String {
        """
        (() => {
            const first = !window.__catalystTitleBar;
            const bar = (window.__catalystTitleBar ||= { sheet: new CSSStyleSheet() });
            bar.height = \(height);
            bar.sheet.replaceSync(":root{--catalyst-titlebar-height:\(height)px;--catalyst-titlebar-buttons-width:\(buttons)px}");
            if (!first) return;
            document.adoptedStyleSheets = [...document.adoptedStyleSheets, bar.sheet];
            document.addEventListener("mousedown", (event) => {
                if (event.button !== 0 || event.clientY >= bar.height || event.defaultPrevented) return;
                if (event.target.closest?.("a,button,input,select,textarea,label,summary,[role=button],[role=tab],[contenteditable]")) return;
                const command = event.detail === 2 ? "zoomWindow" : "dragWindow";
                window.webkit.messageHandlers.NativeBridge.postMessage({ command, data: null });
            });
        })()
        """
    }

    static func drag(_ window: NSWindow?) {
        // The button may be up again by the time the page's message arrives.
        guard let window, NSEvent.pressedMouseButtons & 1 == 1, let event = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: window.mouseLocationOutsideOfEventStream,
            modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 0,
            clickCount: 1,
            pressure: 1
        ) else { return }
        window.performDrag(with: event)
    }

    /// What a double click on a title bar does, which is the person's choice in System Settings.
    static func doubleClick(_ window: NSWindow?) {
        switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
        case "Minimize": window?.performMiniaturize(nil)
        case "None": break
        default: window?.performZoom(nil)
        }
    }
}
