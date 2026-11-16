import Foundation

/// Where a link clicked in the preview goes.
enum LinkRoute: Equatable, Sendable {
    case external(URL)
    case note(NoteID)
    case none

    /// Web and mail links open in their default apps. A relative link to a note of a kind the folder
    /// lists, `.md` and `.markdown` and what Settings adds, opens that note, read from the open
    /// note's folder, unless it climbs out of the notes folder. Anything else goes nowhere.
    static func decide(_ href: String, from note: NoteID?, extensions: Set<String> = ["md", "markdown"]) -> LinkRoute {
        if let url = URL(string: href), let scheme = url.scheme?.lowercased() {
            return ["http", "https", "mailto"].contains(scheme) ? .external(url) : .none
        }
        let path = String(href.prefix { $0 != "#" && $0 != "?" })
        // A percent sign that is not an escape, as in 100%.md, is the name's own (M16.F3).
        let decoded = path.removingPercentEncoding ?? path
        guard !decoded.hasPrefix("/"), extensions.contains((decoded as NSString).pathExtension.lowercased()) else { return .none }
        var names = note.map { $0.relativePath.split(separator: "/").dropLast().map(String.init) } ?? []
        for name in decoded.split(separator: "/", omittingEmptySubsequences: true) {
            switch name {
            case ".": continue
            case "..": if names.popLast() == nil { return .none }
            default: names.append(String(name))
            }
        }
        guard !names.isEmpty else { return .none }
        return .note(NoteID(relativePath: names.joined(separator: "/").precomposedStringWithCanonicalMapping))
    }

    /// The note a wikilink names: its path from the notes folder, then a path that ends with it,
    /// then its title, all ignoring case. A shallower note wins a tie.
    static func wikilink(_ target: String, among notes: [NoteMeta]) -> NoteID? {
        let name = target.prefix { $0 != "#" }.trimmingCharacters(in: .whitespaces).precomposedStringWithCanonicalMapping
        guard !name.isEmpty else { return nil }
        let path = (name.lowercased().hasSuffix(".md") ? name : name + ".md").lowercased()
        let depth = { (note: NoteMeta) in note.id.relativePath.split(separator: "/").count }
        let ordered = notes.sorted { depth($0) != depth($1) ? depth($0) < depth($1) : $0.id.relativePath < $1.id.relativePath }
        if let exact = ordered.first(where: { $0.id.relativePath.lowercased() == path }) { return exact.id }
        // A note of another kind, such as Ideas.markdown or Notes.txt, by its path as written or without its extension (M10-P3-3).
        let written = name.lowercased()
        let stem = { (note: NoteMeta) in (note.id.relativePath.lowercased() as NSString).deletingPathExtension }
        if let other = ordered.first(where: { $0.id.relativePath.lowercased() == written || stem($0) == written }) { return other.id }
        if name.contains("/"), let ending = ordered.first(where: { $0.id.relativePath.lowercased().hasSuffix("/" + path) }) { return ending.id }
        if name.contains("/"), let ending = ordered.first(where: { $0.id.relativePath.lowercased().hasSuffix("/" + written) || stem($0).hasSuffix("/" + written) }) { return ending.id }
        let title = String(path.split(separator: "/").last ?? "").dropLast(3)
        return ordered.first { $0.title.lowercased() == title }?.id
    }

    /// The wikilink Copy Wikilink writes for `id`: the shortest one that finds the note again.
    /// The title alone, or the path without `.md` when another note shares the title, so a note
    /// added later with the same title never takes the link over. The first form that finds the
    /// note again wins, ending with the whole path.
    /// The name a wikilink to `id` takes: its title, or its path when another note shares the title.
    static func wikilinkTarget(for id: NoteID, among notes: [NoteMeta]) -> String {
        let path = id.relativePath
        let title = notes.first { $0.id == id }?.title ?? ((path as NSString).lastPathComponent as NSString).deletingPathExtension
        let bare = path.lowercased().hasSuffix(".md") ? String(path.dropLast(3)) : path
        let shared = notes.contains { $0.id != id && $0.title.compare(title, options: .caseInsensitive) == .orderedSame }
        let forms = shared ? [bare, path] : [title, bare, path]
        return forms.first { wikilink($0, among: notes) == id } ?? bare
    }

    static func wikilinkText(for id: NoteID, among notes: [NoteMeta]) -> String {
        "[[\(wikilinkTarget(for: id, among: notes))]]"
    }

    /// The title a missing wikilink's new note gets: its last name, without a heading. Nil for a
    /// name that would make a hidden file or climb a folder.
    static func newNoteTitle(for target: String) -> String? {
        let last = target.prefix { $0 != "#" }.split(separator: "/").last.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        guard !last.isEmpty, !last.hasPrefix(".") else { return nil }
        return last.precomposedStringWithCanonicalMapping
    }
}
