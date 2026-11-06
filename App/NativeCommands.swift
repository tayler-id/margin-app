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

    /// An item's key equivalent as a chord, modifiers in the order ⌃⌥⇧⌘. An uppercase key implies Shift.
    static func chord(_ item: NSMenuItem) -> KeyChord? {
        let key = item.keyEquivalent
        guard !key.isEmpty else { return nil }
        var flags = item.keyEquivalentModifierMask
        if key.count == 1, let character = key.first, character.isUppercase { flags.insert(.shift) }
        let names = ["\r": "Enter", "\u{8}": "Backspace", "\u{7F}": "Backspace", "\u{1B}": "Escape", "\t": "Tab"]
        let mods: [(NSEvent.ModifierFlags, KeyMod)] = [(.control, .ctrl), (.option, .alt), (.shift, .shift), (.command, .cmd), (.function, .fn)]
        return KeyChord(key: names[key] ?? key.lowercased(), mods: mods.filter { flags.contains($0.0) }.map(\.1))
    }
}
