import AppKit

/// The native rows of the ⌘/ shortcut sheet, read from the menu and the search field's key table,
/// so the sheet lists what the code binds.
@MainActor enum ShortcutSheet {
    /// The sheet's native rows. They read MainMenu.make(), since AppKit adds rows of its own and
    /// rewrites keys in the live menu.
    static func nativeRows() -> [ShortcutRow] {
        rows(menu: MainMenu.make(), field: NoteListController.fieldShortcuts.map(\.row))
    }

    /// A row for every menu item with a key equivalent, grouped by its menu, items that share a
    /// title on one row, then `field`.
    static func rows(menu: NSMenu, field: [ShortcutRow]) -> [ShortcutRow] {
        var panel: [ShortcutRow] = []
        for top in menu.items {
            for item in top.submenu?.items ?? [] where !item.keyEquivalent.isEmpty {
                let keys = written(item)
                if let index = panel.firstIndex(where: { $0.action == item.title }) {
                    panel[index].keys += " \(keys)"
                } else {
                    panel.append(ShortcutRow(keys: keys, action: item.title, place: top.submenu?.title ?? top.title))
                }
            }
        }
        return panel + field
    }

    /// The keys as Mac menus write them, modifiers in the order ⌃⌥⇧⌘. An uppercase key equivalent implies Shift.
    static func written(_ item: NSMenuItem) -> String {
        var modifiers = item.keyEquivalentModifierMask
        let key = item.keyEquivalent
        if key.count == 1, let character = key.first, character.isUppercase { modifiers.insert(.shift) }
        let names = ["\r": "↩", "\u{8}": "⌫", "\u{7F}": "⌫", "\u{1B}": "Esc", "\t": "Tab", " ": "Space"]
        var written = modifiers.contains(.function) ? "fn " : ""
        if modifiers.contains(.control) { written += "⌃" }
        if modifiers.contains(.option) { written += "⌥" }
        if modifiers.contains(.shift) { written += "⇧" }
        if modifiers.contains(.command) { written += "⌘" }
        return written + (names[key] ?? key.uppercased())
    }
}
