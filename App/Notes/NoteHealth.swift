import Foundation

/// A link in the open note that leads nowhere (M16.3).
struct HealthIssue: Codable, Equatable, Sendable {
    enum Kind: String, Codable, Sendable { case missingNote, missingFile, missingHeading }
    var kind: Kind
    /// The 0-based line the link is on.
    var line: Int
    /// The link's target as the note writes it.
    var target: String
}

/// The open note's broken links, missing files and headings that no longer exist (M16.3).
enum NoteHealth {
    /// `fileExists` answers for a path in the notes folder, and `headings` gives a note's headings
    /// folded as the index keeps them, or nil for a note the index does not hold. External links are
    /// not checked, since Margin does not reach the network for them.
    static func issues(in links: [(link: RawLink, target: LinkTarget)], fileExists: (String) -> Bool, headings: (NoteID) -> [String]?) -> [HealthIssue] {
        links.compactMap { link, target in
            switch target {
            case .note, .external:
                return nil
            case .missing:
                return HealthIssue(kind: link.kind == .image ? .missingFile : .missingNote, line: link.line, target: link.target)
            case .file(let path):
                return fileExists(path) ? nil : HealthIssue(kind: .missingFile, line: link.line, target: link.target)
            case .heading(let id, let heading):
                guard let known = headings(id), !names(heading, among: known) else { return nil }
                return HealthIssue(kind: .missingHeading, line: link.line, target: link.target)
            }
        }
    }

    /// Whether `heading` names one of `headings`, as written or as the slug a Markdown link's
    /// fragment uses, such as `launch-dates` for "Launch dates".
    private static func names(_ heading: String, among headings: [String]) -> Bool {
        let wanted = FoldedText.fold(heading).trimmingCharacters(in: .whitespaces)
        return headings.contains { $0 == wanted || slug($0) == wanted }
    }

    private static func slug(_ heading: String) -> String {
        String(heading.trimmingCharacters(in: .whitespaces).filter { $0.isLetter || $0.isNumber || $0 == " " || $0 == "-" || $0 == "_" }).replacingOccurrences(of: " ", with: "-")
    }
}
