import Foundation

/// Points the links in one note's text at a renamed heading's new text (M16.8). A wikilink keeps
/// its note, alias and embed mark, and a Markdown link keeps its path and its fragment's shape, a
/// slug staying a slug. Links inside code spans and fenced code blocks stay as written.
enum HeadingRewrite {
    /// One change to a note's text, in UTF-16 offsets, as the editor counts them.
    struct Edit: Codable, Equatable, Sendable {
        let from: Int
        let to: Int
        let insert: String
    }

    /// The edits that point the links in `text`, written in `note`, to `target`'s heading `old` at
    /// `new` instead. A heading matches folded, as the index keeps headings, and a fragment also as
    /// the slug the preview gives the heading.
    static func edits(in text: String, of note: NoteID, target: NoteID, from old: String, to new: String, among notes: [NoteMeta]) -> [Edit] {
        let chars = Array(text)
        var offsets = [Int](repeating: 0, count: chars.count + 1)
        for (at, char) in chars.enumerated() { offsets[at + 1] = offsets[at] + char.utf16.count }
        let code = LinkRewrite.codeMask(chars)
        let wanted = folded(old)
        let oldSlug = slug(old)
        let inTarget = same(note, target)
        var edits: [Edit] = []
        var i = 0
        while i < chars.count {
            if !code[i], chars[i] == "[", i + 1 < chars.count, chars[i + 1] == "[", let end = LinkRewrite.wikilinkEnd(chars, from: i + 2) {
                let start = i + 2
                if let hash = (start..<end).first(where: { chars[$0] == "#" || chars[$0] == "|" }), chars[hash] == "#" {
                    let headingEnd = ((hash + 1)..<end).first { chars[$0] == "|" } ?? end
                    let name = String(chars[start..<hash])
                    let names = name.trimmingCharacters(in: .whitespaces).isEmpty ? inTarget : LinkRoute.wikilink(name, among: notes).map { same($0, target) } ?? false
                    if names, folded(String(chars[(hash + 1)..<headingEnd])) == wanted {
                        edits.append(Edit(from: offsets[hash + 1], to: offsets[headingEnd], insert: new))
                    }
                }
                i = end + 2
                continue
            }
            if !code[i], chars[i] == "]", i + 1 < chars.count, chars[i + 1] == "(", let destination = LinkRewrite.destination(chars, from: i + 2) {
                let hrefStart = destination.angled ? i + 3 : i + 2
                let hrefEnd = hrefStart + destination.href.count
                if let hash = (hrefStart..<hrefEnd).first(where: { chars[$0] == "#" }) {
                    let path = String(chars[hrefStart..<hash]).prefix { $0 != "?" }
                    let names: Bool
                    if path.isEmpty {
                        names = inTarget
                    } else if case .note(let id) = LinkRoute.decide(destination.href, from: note) {
                        names = same(id, target)
                    } else {
                        names = false
                    }
                    let raw = String(chars[(hash + 1)..<hrefEnd])
                    let fragment = raw.removingPercentEncoding ?? raw
                    if names, fragment == oldSlug {
                        edits.append(Edit(from: offsets[hash + 1], to: offsets[hrefEnd], insert: slug(new)))
                    } else if names, folded(fragment) == wanted {
                        let written = destination.angled ? new : (new.addingPercentEncoding(withAllowedCharacters: LinkRewrite.destinationAllowed) ?? new)
                        edits.append(Edit(from: offsets[hash + 1], to: offsets[hrefEnd], insert: written))
                    }
                }
                i = destination.end
                continue
            }
            i += 1
        }
        return edits
    }

    /// `text` with `edits` made. They must be in order and must not overlap.
    static func applying(_ edits: [Edit], to text: String) -> String {
        var units = Array(text.utf16)
        for edit in edits.reversed() { units.replaceSubrange(edit.from..<edit.to, with: Array(edit.insert.utf16)) }
        return String(decoding: units, as: UTF16.self)
    }

    /// The slug the preview gives a heading, as headingAnchors in web/src/flavors/rules.ts makes it:
    /// lowercase, with only letters, marks, numbers, connectors, spaces and hyphens, spaces to hyphens.
    static func slug(_ heading: String) -> String {
        let kept: Set<Unicode.GeneralCategory> = [
            .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter,
            .nonspacingMark, .spacingMark, .enclosingMark, .decimalNumber, .letterNumber, .otherNumber, .connectorPunctuation,
        ]
        let scalars = heading.lowercased().unicodeScalars.filter { kept.contains($0.properties.generalCategory) || $0 == " " || $0 == "-" }
        return String(String.UnicodeScalarView(scalars)).replacingOccurrences(of: " ", with: "-")
    }

    private static func folded(_ heading: String) -> String {
        FoldedText.fold(heading).trimmingCharacters(in: .whitespaces)
    }

    private static func same(_ a: NoteID, _ b: NoteID) -> Bool {
        a.relativePath.lowercased() == b.relativePath.lowercased()
    }
}
