import Foundation

/// One item of the editor header's ⋯ menu (M24.602), a built-in note action or a palette command
/// added to it, by id, and whether it shows.
struct NoteMenuItem: Codable, Equatable, Sendable {
    var id: String
    var shown: Bool
}

/// An item the header draws: its id and the title it shows.
struct NoteMenuEntry: Equatable, Sendable {
    var id: String
    var title: String
}

/// Settings' Note menu (M24.602): which items the editor header's ⋯ menu shows, in which order, and
/// the palette commands added to it. Move to Trash is not among them, since it stays last.
enum NoteMenu {
    /// The menu's own items, by id with their titles, in the order the header had them.
    static let builtIn: [(id: String, title: String)] = [
        ("note.pin", "Pin Note"), ("note.rename", "Rename…"), ("note.reveal", "Reveal in Finder"), ("note.copyHTML", "Copy as HTML"),
        ("note.share", "Share…"), ("note.export", "Export…"), ("note.print", "Print…"), ("note.fullScreen", "Enter Full Screen"),
    ]

    static var defaults: [NoteMenuItem] {
        builtIn.map { NoteMenuItem(id: $0.id, shown: true) }
    }

    static func isBuiltIn(_ id: String) -> Bool {
        builtIn.contains { $0.id == id }
    }

    /// A palette command at the end, shown, unless the menu holds it already.
    static func added(_ items: [NoteMenuItem], _ id: String) -> [NoteMenuItem] {
        items.contains { $0.id == id } ? items : items + [NoteMenuItem(id: id, shown: true)]
    }

    /// The menu without an added command. A built-in item is hidden by its checkbox instead.
    static func removed(_ items: [NoteMenuItem], at index: Int) -> [NoteMenuItem] {
        guard items.indices.contains(index), !isBuiltIn(items[index].id) else { return items }
        var next = items
        next.remove(at: index)
        return next
    }

    /// The item at `index` one place up or down, or the menu as it was at either end.
    static func moved(_ items: [NoteMenuItem], at index: Int, by step: Int) -> [NoteMenuItem] {
        let target = index + step
        guard items.indices.contains(index), items.indices.contains(target) else { return items }
        var next = items
        next.insert(next.remove(at: index), at: target)
        return next
    }

    /// A kept menu with a repeated id kept once and each built-in item it lacks added, shown, at the
    /// end. A command Margin no longer has stays, and `entries` leaves it out.
    static func normalized(_ kept: [NoteMenuItem]) -> [NoteMenuItem] {
        var seen = Set<String>()
        let held = kept.filter { seen.insert($0.id).inserted }
        return held + builtIn.filter { !seen.contains($0.id) }.map { NoteMenuItem(id: $0.id, shown: true) }
    }

    /// An item's title: a built-in item's own, or the palette's title for a command, or its id.
    static func title(of id: String, commands: [ResolvedCommand]) -> String {
        builtIn.first { $0.id == id }?.title ?? commands.first { $0.id == id }?.title ?? id
    }

    /// The items the header draws: each shown one with its title, leaving out a command the palette
    /// does not have.
    static func entries(_ items: [NoteMenuItem], commands: [ResolvedCommand]) -> [NoteMenuEntry] {
        items.compactMap { item in
            guard item.shown, isBuiltIn(item.id) || commands.contains(where: { $0.id == item.id }) else { return nil }
            return NoteMenuEntry(id: item.id, title: title(of: item.id, commands: commands))
        }
    }
}
