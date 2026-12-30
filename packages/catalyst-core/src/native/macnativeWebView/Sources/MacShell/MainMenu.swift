import AppKit

/// The menu bar. Items without a target go to whatever has focus, so Copy, Paste and Undo reach the page.
@MainActor
enum MainMenu {
    static func make(page: PageController) -> NSMenu {
        let name = MacConfig.appName
        let menu = NSMenu()

        let app = add("", to: menu)
        item("About \(name)", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), "", in: app)
        if !MacConfig.settingsPath.isEmpty {
            app.addItem(.separator())
            item("Settings…", #selector(PageController.openSettings), ",", in: app, target: page)
        }
        app.addItem(.separator())
        let services = NSMenuItem(title: "Services", action: nil, keyEquivalent: "")
        services.submenu = NSMenu()
        NSApp.servicesMenu = services.submenu
        app.addItem(services)
        app.addItem(.separator())
        item("Hide \(name)", #selector(NSApplication.hide(_:)), "h", in: app)
        item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option], in: app)
        item("Show All", #selector(NSApplication.unhideAllApplications(_:)), "", in: app)
        app.addItem(.separator())
        item("Quit \(name)", #selector(NSApplication.terminate(_:)), "q", in: app)

        let file = add("File", to: menu)
        item("Close Window", #selector(NSWindow.performClose(_:)), "w", in: file)

        let edit = add("Edit", to: menu)
        item("Undo", Selector(("undo:")), "z", in: edit)
        item("Redo", Selector(("redo:")), "z", [.command, .shift], in: edit)
        edit.addItem(.separator())
        item("Cut", #selector(NSText.cut(_:)), "x", in: edit)
        item("Copy", #selector(NSText.copy(_:)), "c", in: edit)
        item("Paste", #selector(NSText.paste(_:)), "v", in: edit)
        item("Paste and Match Style", #selector(NSTextView.pasteAsPlainText(_:)), "v", [.command, .option, .shift], in: edit)
        item("Delete", #selector(NSText.delete(_:)), "", in: edit)
        item("Select All", #selector(NSText.selectAll(_:)), "a", in: edit)

        let view = add("View", to: menu)
        item("Reload", #selector(PageController.reload), "r", in: view, target: page)
        item("Back", #selector(PageController.goBack), "[", in: view, target: page)
        item("Forward", #selector(PageController.goForward), "]", in: view, target: page)
        view.addItem(.separator())
        item("Actual Size", #selector(PageController.actualSize), "0", in: view, target: page)
        item("Zoom In", #selector(PageController.zoomIn), "+", in: view, target: page)
        item("Zoom Out", #selector(PageController.zoomOut), "-", in: view, target: page)
        view.addItem(.separator())
        item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control], in: view)

        let window = add("Window", to: menu)
        item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m", in: window)
        item("Zoom", #selector(NSWindow.performZoom(_:)), "", in: window)
        window.addItem(.separator())
        item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:)), "", in: window)
        NSApp.windowsMenu = window
        return menu
    }

    private static func add(_ title: String, to menu: NSMenu) -> NSMenu {
        let submenu = NSMenu(title: title)
        let holder = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        holder.submenu = submenu
        menu.addItem(holder)
        return submenu
    }

    private static func item(
        _ title: String,
        _ action: Selector,
        _ key: String,
        _ modifiers: NSEvent.ModifierFlags = .command,
        in menu: NSMenu,
        target: AnyObject? = nil
    ) {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        item.keyEquivalentModifierMask = modifiers
        item.target = target
        menu.addItem(item)
    }
}
