import Foundation

/// A link in the open note that leads nowhere (M16.3).
struct HealthIssue: Codable, Equatable, Sendable {
    enum Kind: String, Codable, Sendable { case missingNote, missingFile, missingHeading }
    var kind: Kind
    /// The 0-based line the link is on.
    var line: Int
    /// The link's target as the note writes it.
    var target: String
    /// For a missing file, the newest backup that holds a file at its path (M24.51).
    var backup: HealthBackup? = nil
}

/// The newest backup that holds a missing file: its name, its time in ISO 8601 UTC, and the
/// file's path from the notes folder, which Restore sends back (M24.51).
struct HealthBackup: Codable, Equatable, Sendable {
    var name: String
    var at: String
    var path: String
}

/// The open note's broken links, missing files and headings that no longer exist (M16.3).
enum NoteHealth {
    /// `fileExists` answers for a path in the notes folder, and `headings` gives a note's headings
    /// folded as the index keeps them, or nil for a note the index does not hold. External links are
    /// not checked, since Margin does not reach the network for them.
    static func issues(in links: [(link: RawLink, target: LinkTarget)], fileExists: (String) -> Bool, headings: (NoteID) -> [String]?, backup: (String) -> HealthBackup? = { _ in nil }) -> [HealthIssue] {
        links.compactMap { link, target in
            switch target {
            case .note, .external:
                return nil
            case .missing:
                return HealthIssue(kind: link.kind == .image ? .missingFile : .missingNote, line: link.line, target: link.target)
            case .file(let path):
                return fileExists(path) ? nil : HealthIssue(kind: .missingFile, line: link.line, target: link.target, backup: backup(path))
            case .heading(let id, let heading):
                guard let known = headings(id), !names(heading, among: known) else { return nil }
                return HealthIssue(kind: .missingHeading, line: link.line, target: link.target)
            }
        }
    }

    /// Whether `heading` names one of `headings`, as written or by the id the preview gives it,
    /// such as `launch-dates` for "Launch dates" and `intro-1` for a second "Intro". `headings` hold
    /// each heading's Markdown alone, as the index reads it, so a link in one is read for its text
    /// and a `{#id}` gives its id (M16.F4).
    private static func names(_ heading: String, among headings: [String]) -> Bool {
        let wanted = FoldedText.fold(heading).trimmingCharacters(in: .whitespaces)
        guard !wanted.isEmpty else { return false }
        return headings.contains(wanted) || headings.contains { HeadingID.reading($0).text.trimmingCharacters(in: .whitespaces) == wanted } || HeadingID.ids(ofSources: headings).contains(wanted)
    }
}
