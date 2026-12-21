import AppKit

/// An LSUIElement app has no menu bar, so without this hidden menu ⌘A, ⌘C, ⌘V, ⌘X and ⌘Z
/// do nothing in its text fields. See spikes/menubar-xcuitest/README.md.
@MainActor enum MainMenu {
    static func make(delegate: AnyObject? = nil) -> NSMenu {
        let main = NSMenu()

        let app = NSMenu(title: "Margin")
        app.addItem(withTitle: "About Margin", action: #selector(AppDelegate.showAbout(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Settings…", action: #selector(AppDelegate.showSettings(_:)), keyEquivalent: ",")
        app.addItem(withTitle: "Add Workspace…", action: #selector(AppDelegate.addWorkspace(_:)), keyEquivalent: "")
        app.addItem(withTitle: "Check for Updates…", action: #selector(AppDelegate.checkForUpdates(_:)), keyEquivalent: "")
        app.addItem(withTitle: "Open Schema Settings", action: #selector(AppDelegate.openSchemaSettings(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Quit Margin", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        main.addItem(submenu: app)

        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        // WebKit's paste event for this carries plain text alone, so the editor skips its HTML conversion.
        let plain = edit.addItem(withTitle: "Paste and Match Style", action: NSSelectorFromString("pasteAsPlainText:"), keyEquivalent: "V")
        plain.keyEquivalentModifierMask = [.command, .option]
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        let copyHTML = edit.addItem(withTitle: "Copy as HTML", action: #selector(AppDelegate.copyAsHTML(_:)), keyEquivalent: "c")
        copyHTML.keyEquivalentModifierMask = [.command, .option]
        edit.addItem(withTitle: "Copy as Markdown", action: #selector(AppDelegate.copyAsMarkdown(_:)), keyEquivalent: "")
        edit.addItem(withTitle: "Copy as Plain Text", action: #selector(AppDelegate.copyAsPlainText(_:)), keyEquivalent: "")
        main.addItem(submenu: edit)

        // Menu keys reach the app before the search field's editor does, so ⌘Enter lands here.
        let note = NSMenu(title: "Note")
        note.addItem(withTitle: "New Note", action: #selector(AppDelegate.newNote(_:)), keyEquivalent: "n")
        note.addItem(withTitle: "Rename Note", action: #selector(AppDelegate.renameNote(_:)), keyEquivalent: "r")
        // AppDelegate enables it only while the list or the search field has focus. The editor takes
        // ⌘⌫ before any menu does, and with the preview focused the disabled item trashes nothing.
        note.addItem(withTitle: "Move to Trash", action: #selector(AppDelegate.trashNote(_:)), keyEquivalent: "\u{8}")
        let pinNote = note.addItem(withTitle: "Pin Note", action: #selector(AppDelegate.togglePinNote(_:)), keyEquivalent: "p")
        pinNote.keyEquivalentModifierMask = [.option, .command]
        let reveal = note.addItem(withTitle: "Reveal in Finder", action: #selector(AppDelegate.revealNote(_:)), keyEquivalent: "r")
        reveal.keyEquivalentModifierMask = [.command, .shift]
        note.addItem(withTitle: "Find Notes", action: #selector(AppDelegate.focusSearch(_:)), keyEquivalent: "l")
        note.addItem(withTitle: "Note Health", action: #selector(AppDelegate.showNoteHealth(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Encrypt Note", action: #selector(AppDelegate.encryptNote(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Decrypt Note", action: #selector(AppDelegate.decryptNote(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Encrypt Folder…", action: #selector(AppDelegate.encryptFolder(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Lock Encrypted Notes", action: #selector(AppDelegate.lockEncryptedNotes(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Export Encryption Key…", action: #selector(AppDelegate.exportEncryptionKey(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Import Encryption Key…", action: #selector(AppDelegate.importEncryptionKey(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Create Note from Search", action: #selector(AppDelegate.createFromSearch(_:)), keyEquivalent: "\r")
        note.addItem(.separator())
        note.addItem(withTitle: "Share…", action: #selector(AppDelegate.shareNote(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Import…", action: #selector(AppDelegate.importDocument(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Insert Image…", action: #selector(AppDelegate.insertImage(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Transcribe Audio…", action: #selector(AppDelegate.transcribeAudio(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Record Audio", action: #selector(AppDelegate.recordAudio(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Export…", action: #selector(AppDelegate.exportNote(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Export Diagram…", action: #selector(AppDelegate.exportDiagram(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Export Notes Folder…", action: #selector(AppDelegate.exportNotesFolder(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Export Listed Notes…", action: #selector(AppDelegate.exportListedNotes(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Print…", action: #selector(AppDelegate.printNote(_:)), keyEquivalent: "p")
        note.addItem(.separator())
        note.addItem(withTitle: "Rename Tag…", action: #selector(AppDelegate.renameTag(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Rename Property…", action: #selector(AppDelegate.renameProperty(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Set Property on Listed Notes…", action: #selector(AppDelegate.setPropertyOnListedNotes(_:)), keyEquivalent: "")
        note.addItem(withTitle: "Replace in Notes…", action: #selector(AppDelegate.replaceInNotes(_:)), keyEquivalent: "")
        main.addItem(submenu: note)

        let view = NSMenu(title: "View")
        view.addItem(withTitle: "Show or Hide Note List", action: #selector(AppDelegate.toggleList(_:)), keyEquivalent: "\\")
        let folders = view.addItem(withTitle: "Show or Hide Folders", action: #selector(AppDelegate.toggleFolders(_:)), keyEquivalent: "s")
        folders.keyEquivalentModifierMask = [.control, .command]
        view.addItem(withTitle: "Editor", action: #selector(AppDelegate.showEditor(_:)), keyEquivalent: "1")
        view.addItem(withTitle: "Editor and Preview", action: #selector(AppDelegate.showEditorAndPreview(_:)), keyEquivalent: "2")
        view.addItem(withTitle: "Preview", action: #selector(AppDelegate.showPreview(_:)), keyEquivalent: "3")
        view.addItem(.separator())
        view.addItem(withTitle: "Bigger", action: #selector(AppDelegate.biggerText(_:)), keyEquivalent: "+")
        // ⌘= is ⌘+ without Shift on most keyboards. It keeps its key while hidden, so the menu shows Bigger once (M7-P3-1).
        let equals = view.addItem(withTitle: "Bigger", action: #selector(AppDelegate.biggerText(_:)), keyEquivalent: "=")
        equals.isHidden = true
        equals.allowsKeyEquivalentWhenHidden = true
        view.addItem(withTitle: "Smaller", action: #selector(AppDelegate.smallerText(_:)), keyEquivalent: "-")
        view.addItem(withTitle: "Actual Size", action: #selector(AppDelegate.actualSizeText(_:)), keyEquivalent: "0")
        view.addItem(.separator())
        view.addItem(withTitle: "Larger Panel", action: #selector(AppDelegate.largerPanel(_:)), keyEquivalent: "")
        view.addItem(withTitle: "Smaller Panel", action: #selector(AppDelegate.smallerPanel(_:)), keyEquivalent: "")
        view.addItem(withTitle: "Default Panel Size", action: #selector(AppDelegate.defaultPanelSize(_:)), keyEquivalent: "")
        view.addItem(.separator())
        let hideSyntax = view.addItem(withTitle: "Hide Markdown Syntax", action: #selector(AppDelegate.toggleHideSyntax(_:)), keyEquivalent: "m")
        hideSyntax.keyEquivalentModifierMask = [.command, .shift]
        view.addItem(withTitle: "Edit Without Marks", action: #selector(AppDelegate.toggleEditWithoutMarks(_:)), keyEquivalent: "")
        view.addItem(withTitle: "Focus Mode", action: #selector(AppDelegate.toggleFocusMode(_:)), keyEquivalent: "d")
        let typewriter = view.addItem(withTitle: "Typewriter Scrolling", action: #selector(AppDelegate.toggleTypewriter(_:)), keyEquivalent: "t")
        typewriter.keyEquivalentModifierMask = [.command, .option]
        view.addItem(withTitle: "Show Authorship", action: #selector(AppDelegate.toggleAuthorship(_:)), keyEquivalent: "")
        view.addItem(.separator())
        // WKWebView answers goBack: and goForward: itself, so these go straight to the app delegate
        // instead of the responder chain, where the focused editor would take them.
        for (title, action, key) in [("Back", #selector(AppDelegate.goBack(_:)), "["), ("Forward", #selector(AppDelegate.goForward(_:)), "]")] {
            view.addItem(withTitle: title, action: action, keyEquivalent: key).target = delegate
        }
        view.addItem(.separator())
        view.addItem(withTitle: "Keyboard Shortcuts", action: #selector(AppDelegate.showShortcuts(_:)), keyEquivalent: "/")
        let palette = view.addItem(withTitle: "Command Palette…", action: #selector(AppDelegate.showPalette(_:)), keyEquivalent: "p")
        palette.keyEquivalentModifierMask = [.command, .shift]
        main.addItem(submenu: view)

        let window = NSMenu(title: "Window")
        window.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        window.addItem(withTitle: "Close Window", action: #selector(AppDelegate.closePanel(_:)), keyEquivalent: "w")
        let pin = window.addItem(withTitle: "Keep on Top", action: #selector(AppDelegate.togglePin(_:)), keyEquivalent: "p")
        pin.keyEquivalentModifierMask = [.control, .command]
        let fullScreen = window.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreen.keyEquivalentModifierMask = [.control, .command]
        // AppKit keeps an Fn mask on this action alone. At run time it also turns the first item
        // here into fn F and adds hidden fn F and ⌃⌘F items, so NSApp.mainMenu differs from this list.
        let globe = window.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        globe.keyEquivalentModifierMask = .function
        globe.isHidden = true
        globe.allowsKeyEquivalentWhenHidden = true
        let shifted = window.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        shifted.keyEquivalentModifierMask = [.command, .shift]
        shifted.isHidden = true
        main.addItem(submenu: window)

        let help = NSMenu(title: "Help")
        help.addItem(withTitle: "Margin Help", action: #selector(AppDelegate.showHelp(_:)), keyEquivalent: "")
        main.addItem(submenu: help)

        return main
    }
}

/// The workspaces as the status item's menu and the folder menu list them (M34.3).
@MainActor enum WorkspaceMenu {
    /// Each workspace, the open one checked and a missing one marked, then Add Workspace….
    static func items(_ rows: [WorkspaceRow], target: AnyObject?) -> [NSMenuItem] {
        var items = rows.map { row in
            let item = NSMenuItem(title: row.name, action: #selector(AppDelegate.switchWorkspace(_:)), keyEquivalent: "")
            item.target = target
            item.representedObject = row.path
            item.state = row.current ? .on : .off
            item.toolTip = (row.path as NSString).abbreviatingWithTildeInPath
            if row.missing { item.subtitle = "Missing" }
            return item
        }
        items.append(.separator())
        let add = NSMenuItem(title: "Add Workspace…", action: #selector(AppDelegate.addWorkspace(_:)), keyEquivalent: "")
        add.target = target
        items.append(add)
        return items
    }

    /// Fills a submenu each time it opens.
    final class Filler: NSObject, NSMenuDelegate {
        private let rows: () -> [WorkspaceRow]
        weak var target: AnyObject?
        /// Runs as the submenu opens, so the next opening shows folders that went or came back.
        var opened: () -> Void = {}

        init(rows: @escaping () -> [WorkspaceRow]) {
            self.rows = rows
        }

        func menuNeedsUpdate(_ menu: NSMenu) {
            opened()
            menu.removeAllItems()
            for item in WorkspaceMenu.items(rows(), target: target) { menu.addItem(item) }
        }
    }
}

/// The status item's right-click menu.
@MainActor enum StatusMenu {
    static func make(target: AnyObject?) -> NSMenu {
        let menu = NSMenu()
        let items: [(String, Selector)?] = [
            ("New Note", #selector(AppDelegate.newNote(_:))),
            ("Open Notes Folder in Finder", #selector(AppDelegate.openNotesFolder(_:))),
            ("Browse Snapshots…", #selector(AppDelegate.browseSnapshots(_:))),
            ("Browse Backups…", #selector(AppDelegate.browseBackups(_:))),
            ("Back Up Now", #selector(AppDelegate.backUpNow(_:))),
            nil,
            ("Settings…", #selector(AppDelegate.showSettings(_:))),
            ("Launch at Login", #selector(AppDelegate.toggleLaunchAtLogin(_:))),
            ("Margin Help", #selector(AppDelegate.showHelp(_:))),
            ("About Margin", #selector(AppDelegate.showAbout(_:))),
            ("Check for Updates…", #selector(AppDelegate.checkForUpdates(_:))),
            nil,
        ]
        for entry in items {
            guard let (title, action) = entry else {
                menu.addItem(.separator())
                continue
            }
            let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
            item.target = target
            menu.addItem(item)
        }
        menu.addItem(withTitle: "Quit Margin", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let workspace = NSMenuItem(title: "Workspace", action: nil, keyEquivalent: "")
        workspace.submenu = NSMenu(title: "Workspace")
        menu.insertItem(workspace, at: 2)
        return menu
    }

    /// Puts Update to x.y.z… first in the menu while an update waits (M39.8).
    static func show(_ offer: UpdateOffer?, in menu: NSMenu, target: AnyObject?) {
        if let first = menu.items.first, first.action == #selector(AppDelegate.checkForUpdates(_:)), first.title.hasPrefix("Update to ") {
            menu.removeItem(at: 1)
            menu.removeItem(at: 0)
        }
        guard let offer else { return }
        let item = NSMenuItem(title: "\(offer.title)…", action: #selector(AppDelegate.checkForUpdates(_:)), keyEquivalent: "")
        item.target = target
        menu.insertItem(.separator(), at: 0)
        menu.insertItem(item, at: 0)
    }
}

private extension NSMenu {
    func addItem(submenu: NSMenu) {
        let item = NSMenuItem(title: submenu.title, action: nil, keyEquivalent: "")
        item.submenu = submenu
        addItem(item)
    }
}
