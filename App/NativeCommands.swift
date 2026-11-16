import AppKit

/// What native publishes to the page's command table: every item of the menu, then the search
/// field's keys.
@MainActor enum NativeCommands {
    /// They read MainMenu.make(), since AppKit adds rows of its own and rewrites keys in the live menu.
    static func all() -> [NativeCommand] {
        list(menu: MainMenu.make(), field: NoteListController.fieldShortcuts.map(\.command))
    }

    /// One command per action, so items that share an action are one row with all their keys.
    static func list(menu: NSMenu, field: [NativeCommand]) -> [NativeCommand] {
        var commands: [NativeCommand] = []
        for top in menu.items {
            for item in top.submenu?.items ?? [] {
                guard let action = item.action else { continue }
                let id = commandID(action)
                let keys = chord(item).map { [$0] } ?? []
                if let index = commands.firstIndex(where: { $0.id == id }) {
                    commands[index].defaultKeys += keys
                } else {
                    commands.append(NativeCommand(id: id, title: item.title, place: .panel, group: top.submenu?.title ?? top.title, defaultKeys: keys))
                }
            }
        }
        return commands + field
    }

    private static func commandID(_ action: Selector) -> String {
        "native." + NSStringFromSelector(action).replacingOccurrences(of: ":", with: "")
    }

    /// Runs the item `id` names as a click on it would, unless it is disabled now.
    @discardableResult
    /// What the page says when a command the palette chose cannot run now.
    static func unavailable(_ id: String, in menu: NSMenu) -> String? {
        for top in menu.items {
            guard let submenu = top.submenu else { continue }
            submenu.update()
            if let item = submenu.items.first(where: { $0.action.map(commandID) == id }) { return item.isEnabled ? nil : "\(item.title) can't be used right now." }
        }
        return nil
    }

    static func run(_ id: String, in menu: NSMenu) -> Bool {
        for top in menu.items {
            guard let submenu = top.submenu else { continue }
            submenu.update()
            for item in submenu.items where item.action.map(commandID) == id {
                guard item.isEnabled, let action = item.action else { return false }
                return NSApp.sendAction(action, to: item.target, from: item)
            }
        }
        return false
    }

    /// Puts each command's real keys on its menu items. A command whose keys are already there is
    /// left alone, since AppKit rewrites the full screen items at run time. A menu item holds one
    /// key, so a command with more keys than items gets a hidden item for each extra one.
    static func apply(_ resolved: ResolvedKeys, to menu: NSMenu) {
        let items = menu.items.flatMap { top in (top.submenu?.items ?? []).map { (menu: top.submenu, item: $0) } }
        for command in resolved.commands where command.place == .panel {
            let own = items.filter { $0.item.action.map(commandID) == command.id }
            guard let first = own.first, Set(own.compactMap { chord($0.item) }) != Set(command.keys) else { continue }
            for (at, entry) in own.enumerated() { put(at < command.keys.count ? command.keys[at] : nil, on: entry.item) }
            for extra in command.keys.dropFirst(own.count) {
                let item = NSMenuItem(title: first.item.title, action: first.item.action, keyEquivalent: "")
                item.target = first.item.target
                item.isHidden = true
                item.allowsKeyEquivalentWhenHidden = true
                put(extra, on: item)
                first.menu?.addItem(item)
            }
        }
    }

    private static let keyNames = ["\r": "Enter", "\u{8}": "Backspace", "\u{7F}": "Backspace", "\u{1B}": "Escape", "\t": "Tab"]
    private static let mods: [(NSEvent.ModifierFlags, KeyMod)] = [(.control, .ctrl), (.option, .alt), (.shift, .shift), (.command, .cmd), (.function, .fn)]

    /// Puts a chord on a menu item as its key, or clears it.
    static func put(_ chord: KeyChord?, on item: NSMenuItem) {
        guard let chord else {
            item.keyEquivalent = ""
            item.keyEquivalentModifierMask = []
            return
        }
        item.keyEquivalent = ["Enter": "\r", "Backspace": "\u{8}", "Escape": "\u{1B}", "Tab": "\t"][chord.key] ?? chord.key
        item.keyEquivalentModifierMask = NSEvent.ModifierFlags(mods.filter { chord.mods.contains($0.1) }.map(\.0))
    }

    /// An item's key equivalent as a chord, modifiers in the order ⌃⌥⇧⌘. An uppercase key implies Shift.
    static func chord(_ item: NSMenuItem) -> KeyChord? {
        let key = item.keyEquivalent
        guard !key.isEmpty else { return nil }
        var flags = item.keyEquivalentModifierMask
        if key.count == 1, let character = key.first, character.isUppercase { flags.insert(.shift) }
        return KeyChord(key: keyNames[key] ?? key.lowercased(), mods: mods.filter { flags.contains($0.0) }.map(\.1))
    }
}
