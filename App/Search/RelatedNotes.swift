import Foundation

/// A row of the Related list (M41.2): a note close in meaning to the section at the caret, its
/// closest passage, and the wikilink its Link button puts at the caret.
struct RelatedNote: Equatable, Sendable {
    let id: NoteID
    let title: String
    let folder: String
    let snippet: String
    let link: String
}

enum RelatedLink {
    /// `[[Title]]`, or `[[Title#Heading]]`. A title another note shares, ignoring case, names the
    /// note by its path without `.md`, as the page's `[[` list does, since native resolves a path
    /// before a title. A heading a wikilink cannot hold links the note.
    static func text(to note: NoteID, heading: String?, among notes: [NoteID]) -> String {
        let title = Self.title(of: note)
        let shared = notes.contains { $0 != note && Self.title(of: $0).lowercased() == title.lowercased() }
        let path = note.relativePath
        let name = shared ? (path.lowercased().hasSuffix(".md") ? String(path.dropLast(3)) : path) : title
        guard let heading, !heading.isEmpty, !heading.contains(where: { "[]|#^".contains($0) }) else { return "[[\(name)]]" }
        return "[[\(name)#\(heading)]]"
    }

    private static func title(of note: NoteID) -> String {
        ((note.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension
    }
}
