import AppKit

/// Each command's first key as menus write it, from the resolved table, so a label beside a button
/// or in a menu moves with a rebind (M13-P2-6).
struct KeyLabels: Equatable, Sendable {
    let chords: [String: KeyChord]

    init(chords: [String: KeyChord]) {
        self.chords = chords
    }

    init(_ resolved: ResolvedKeys) {
        chords = Dictionary(resolved.commands.compactMap { command in command.keys.first.map { (command.id, $0) } }, uniquingKeysWith: { first, _ in first })
    }

    func label(_ id: String) -> String? { chords[id]?.label }

    /// The keys Margin ships with, until the page sends the table.
    static let defaults = KeyLabels(chords: [
        "native.showEditor": KeyChord(key: "1", mods: [.cmd]),
        "native.showEditorAndPreview": KeyChord(key: "2", mods: [.cmd]),
        "native.showPreview": KeyChord(key: "3", mods: [.cmd]),
        "native.newNote": KeyChord(key: "n", mods: [.cmd]),
        "native.togglePinNote": KeyChord(key: "p", mods: [.alt, .cmd]),
        "native.renameNote": KeyChord(key: "r", mods: [.cmd]),
        "native.revealNote": KeyChord(key: "r", mods: [.shift, .cmd]),
        "native.trashNote": KeyChord(key: "Backspace", mods: [.cmd]),
        "native.showShortcuts": KeyChord(key: "/", mods: [.cmd]),
        "native.showSettings": KeyChord(key: ",", mods: [.cmd]),
    ])
}
