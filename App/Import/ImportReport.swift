import Foundation

/// The callout that opens an imported note (M24.10): the file, what was not kept, and where the original is.
enum ImportReport {
    /// Characters a Markdown link destination cannot hold as they are, as `relativeLink` in the page has them.
    private static let unsafe: [Character: String] = [" ": "%20", "%": "%25", "(": "%28", ")": "%29", "<": "%3C", ">": "%3E"]

    /// The link to `path` from a note in `folder`, both from the notes root, so a note in `Journal` reaches `attachments/a.rtf` as `../attachments/a.rtf`.
    static func link(fromFolder folder: String, to path: String) -> String {
        let from = folder.split(separator: "/").map(String.init)
        let to = path.split(separator: "/").map(String.init)
        var shared = 0
        while shared < from.count, shared < to.count - 1, from[shared] == to[shared] { shared += 1 }
        let down = to[shared...].map { part in part.map { unsafe[$0] ?? String($0) }.joined() }
        return (Array(repeating: "..", count: from.count - shared) + down).joined(separator: "/")
    }

    private static func phrase(_ kind: ImportLoss.Kind, _ places: Int) -> String {
        let one = places == 1
        switch kind {
        case .color: return "text color in \(places) \(one ? "place" : "places")"
        case .highlight: return "highlight in \(places) \(one ? "place" : "places")"
        case .underline: return "underline in \(places) \(one ? "place" : "places")"
        case .raised: return "raised or lowered text in \(places) \(one ? "place" : "places")"
        case .alignment: return "the alignment of \(places) \(one ? "paragraph" : "paragraphs")"
        case .mergedCells: return "\(places) merged table \(one ? "cell" : "cells")"
        case .embedded: return "\(places) embedded \(one ? "item" : "items")"
        case .images: return one ? "1 image left where the file had it" : "\(places) images left where the file had them"
        case .comments: return "\(places) \(one ? "comment" : "comments")"
        case .trackedChanges: return "\(places) tracked \(one ? "change" : "changes"), with what was taken out left out"
        case .headersFooters: return "\(places) page \(one ? "header or footer" : "headers and footers")"
        }
    }

    /// The sentence that names what was not kept: what never is, then each kind counted, added up across `losses`.
    static func notKept(_ losses: [ImportLoss]) -> String {
        var counts: [ImportLoss.Kind: Int] = [:]
        for loss in losses { counts[loss.kind, default: 0] += loss.places }
        let counted = ImportLoss.Kind.allCases.compactMap { kind in counts[kind].map { phrase(kind, $0) } }
        return "Not kept: \((["fonts, sizes and layout"] + counted).joined(separator: ", "))."
    }

    /// `original` is the link to the copy of the file. The reader's counts and the page's are added up by kind.
    static func callout(file: String, original: String, document: ImportedDocument, pageLosses: [ImportLoss]) -> String {
        // A bracket in the name would end the callout's type or the link's text, and a line end would end the callout.
        let name = file.components(separatedBy: .newlines).joined(separator: " ").replacingOccurrences(of: "[", with: "\\[").replacingOccurrences(of: "]", with: "\\]")
        var lines = ["> [!note] Imported from \(name)", "> \(notKept(document.losses + pageLosses))"]
        if document.headings > 0 { lines.append(document.headings == 1 ? "> 1 heading was worked out from text size." : "> \(document.headings) headings were worked out from text size.") }
        // Measured on 2026-11-13. A .docx file is read by Margin itself (M24.101), and only one it cannot read comes this way.
        if document.reader == .macOS, ["doc", "docx"].contains((file as NSString).pathExtension.lowercased()) { lines.append("> macOS read this Word file for Margin. It passes on no link targets and no heading styles.") }
        lines.append("> The original is [\(name)](\(original)).")
        return lines.joined(separator: "\n")
    }
}
