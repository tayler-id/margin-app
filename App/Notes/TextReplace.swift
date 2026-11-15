import Foundation

/// Replace in Notes (M24.20): the text found anywhere, ignoring case and diacritics as the find
/// bar does, left to right and without overlaps, or a pattern as the find bar's reads it
/// (M24.201), and the lines its preview shows.
enum TextReplace {
    /// A run of a changed line: text kept, the text found, or the replacement.
    enum Piece: Equatable, Sendable {
        case kept(String)
        case removed(String)
        case added(String)
    }

    /// Characters a preview line keeps before its first change and after its last.
    static let context = 40

    /// A match and what replaces it.
    struct Edit: Equatable, Sendable {
        var range: Range<String.Index>
        var insert: String
    }

    /// What Find reads as: text, or a pattern that ignores case and reads ^ and $ at each line's
    /// ends while diacritics count, as the find bar's pattern does, with its named groups.
    enum Finder: Sendable {
        case text(String)
        case pattern(Query.Pattern, names: Set<String>)

        /// Nil for a pattern that does not compile.
        init?(_ find: String, pattern: Bool) {
            guard pattern else {
                self = .text(find)
                return
            }
            guard let regex = try? NSRegularExpression(pattern: find, options: [.caseInsensitive, .anchorsMatchLines]) else { return nil }
            let named = /\(\?<([A-Za-z][A-Za-z0-9]*)>/
            self = .pattern(Query.Pattern(regex: regex), names: Set(find.matches(of: named).map { String($0.output.1) }))
        }
    }

    /// Each match with its replacement, or nil when a pattern is still running at the deadline.
    /// Text is written as typed, and a pattern expands its replacement from each match. A
    /// pattern's match of no length changes nothing, so it is left out, as the find bar leaves it.
    static func edits(_ finder: Finder, in text: String, with template: String, before deadline: ContinuousClock.Instant? = nil) -> [Edit]? {
        switch finder {
        case .text(let find):
            return matches(of: find, in: text).map { Edit(range: $0, insert: template) }
        case .pattern(let compiled, let names):
            let whole = text as NSString
            var found: [Edit] = []
            var late = false
            var calls = 0
            compiled.regex.enumerateMatches(in: text, options: deadline == nil ? [] : .reportProgress, range: NSRange(location: 0, length: whole.length)) { result, _, stop in
                if let result {
                    if result.range.length > 0, let range = Range(result.range, in: text) {
                        found.append(Edit(range: range, insert: expand(template, result, in: whole, names: names)))
                    }
                } else if let deadline {
                    // ICU calls back at each position, so the clock is read every 1,024 calls (M24.191).
                    calls &+= 1
                    if calls & 1023 == 0, ContinuousClock.now >= deadline {
                        late = true
                        stop.pointee = true
                    }
                }
            }
            return late ? nil : found
        }
    }

    /// The replacement for one match, reading $$, $&, $`, $', $1 to $99 and $<name> as
    /// String.prototype.replace reads them, a port of `expand` in web/src/editor/pattern.ts.
    static func expand(_ template: String, _ match: NSTextCheckingResult, in text: NSString, names: Set<String>) -> String {
        let characters = Array(template)
        let groups = match.numberOfRanges - 1
        func group(_ range: NSRange) -> String { range.location == NSNotFound ? "" : text.substring(with: range) }
        func digit(_ at: Int) -> Int? {
            guard at < characters.count, let ascii = characters[at].asciiValue, (48...57).contains(ascii) else { return nil }
            return Int(ascii - 48)
        }
        var out = ""
        var at = 0
        while at < characters.count {
            guard characters[at] == "$", at + 1 < characters.count else {
                out.append(characters[at])
                at += 1
                continue
            }
            let next = characters[at + 1]
            if next == "$" {
                out += "$"
                at += 2
            } else if next == "&" {
                out += group(match.range)
                at += 2
            } else if next == "`" {
                out += text.substring(to: match.range.location)
                at += 2
            } else if next == "'" {
                out += text.substring(from: NSMaxRange(match.range))
                at += 2
            } else if let one = digit(at + 1) {
                let two = digit(at + 2).map { one * 10 + $0 }
                if let two, two >= 1, two <= groups {
                    out += group(match.range(at: two))
                    at += 3
                } else if one >= 1, one <= groups {
                    out += group(match.range(at: one))
                    at += 2
                } else {
                    out += "$"
                    at += 1
                }
            } else if next == "<", !names.isEmpty, let close = characters[(at + 2)...].firstIndex(of: ">") {
                let name = String(characters[(at + 2)..<close])
                out += names.contains(name) ? group(match.range(withName: name)) : ""
                at = close + 1
            } else {
                out += "$"
                at += 1
            }
        }
        return out
    }

    /// Each match of `find`, as ranges of the text as written. Each character is folded on its
    /// own, so a match in the folded text maps back to the characters it came from.
    static func matches(of find: String, in text: String) -> [Range<String.Index>] {
        let wanted = fold(find)
        guard !wanted.isEmpty else { return [] }
        var folded: [Character] = []
        var owner: [Range<String.Index>] = []
        var index = text.startIndex
        while index < text.endIndex {
            let next = text.index(after: index)
            for character in fold(text[index..<next]) {
                folded.append(character)
                owner.append(index..<next)
            }
            index = next
        }
        var found: [Range<String.Index>] = []
        for start in 0..<max(0, folded.count - wanted.count + 1) where folded[start..<start + wanted.count].elementsEqual(wanted) {
            // A match starts after the last one ends, so none overlap, and a character that folds
            // to two, as ß folds to ss, is never half of one match and half of the next.
            guard owner[start].lowerBound >= (found.last?.upperBound ?? text.startIndex) else { continue }
            found.append(owner[start].lowerBound..<owner[start + wanted.count - 1].upperBound)
        }
        return found
    }

    /// The text with each edit made.
    static func replaced(_ text: String, edits: [Edit]) -> String {
        var result = ""
        var at = text.startIndex
        for edit in edits {
            result += text[at..<edit.range.lowerBound]
            result += edit.insert
            at = edit.range.upperBound
        }
        result += text[at...]
        return result
    }

    /// The text with each match replaced by `replacement` as typed, and how many there were.
    static func replaced(_ text: String, find: String, with replacement: String) -> (text: String, count: Int) {
        let found = matches(of: find, in: text).map { Edit(range: $0, insert: replacement) }
        return (replaced(text, edits: found), found.count)
    }

    /// Each run of lines the edits touch, once: a line, or the lines a match spans with each break
    /// shown as ⏎, as the text kept, each text found and its replacement, cut to `context`
    /// characters before the first change and after the last.
    static func lines(of text: String, edits: [Edit]) -> [[Piece]] {
        var shown: [[Piece]] = []
        var next = 0
        while next < edits.count {
            let start = text[..<edits[next].range.lowerBound].lastIndex(where: \.isNewline).map { text.index(after: $0) } ?? text.startIndex
            var end = start
            var pieces: [Piece] = []
            var at = start
            repeat {
                let edit = edits[next]
                end = max(end, text[edit.range.upperBound...].firstIndex(where: \.isNewline) ?? text.endIndex)
                if at < edit.range.lowerBound { pieces.append(.kept(marked(text[at..<edit.range.lowerBound]))) }
                pieces.append(.removed(marked(text[edit.range])))
                if !edit.insert.isEmpty { pieces.append(.added(marked(edit.insert[...]))) }
                at = edit.range.upperBound
                next += 1
            } while next < edits.count && edits[next].range.lowerBound <= end
            if at < end { pieces.append(.kept(marked(text[at..<end]))) }
            if case .kept(let first) = pieces[0], first.count > context { pieces[0] = .kept("…" + first.suffix(context)) }
            if pieces.count > 1, case .kept(let last) = pieces[pieces.count - 1], last.count > context { pieces[pieces.count - 1] = .kept(last.prefix(context) + "…") }
            shown.append(pieces)
        }
        return shown
    }

    /// Each line that holds a match of `find`, as `lines(of:edits:)` shows it.
    static func lines(of text: String, find: String, with replacement: String) -> [[Piece]] {
        lines(of: text, edits: matches(of: find, in: text).map { Edit(range: $0, insert: replacement) })
    }

    private static func marked(_ text: Substring) -> String {
        String(text.map { $0.isNewline ? "⏎" : $0 })
    }

    /// A text folded as search folds it, a character at a time. ASCII lowers without a call into
    /// Foundation, which would cost one per character of every note read.
    private static func fold(_ text: some StringProtocol) -> [Character] {
        var out: [Character] = []
        for character in text {
            if let ascii = character.asciiValue {
                out.append(Character(Unicode.Scalar((65...90).contains(ascii) ? ascii + 32 : ascii)))
            } else {
                out += FoldedText.fold(String(character))
            }
        }
        return out
    }
}

/// What Replace in Notes would change, before anything is written (M24.20), or why a pattern
/// could not say (M24.201).
struct ReplacePreview: Equatable, Sendable {
    struct Note: Equatable, Sendable {
        var id: NoteID
        var title: String
        var count: Int
        var lines: [[TextReplace.Piece]]
    }

    var notes: [Note]
    var problem: SearchProblem? = nil
    var matches: Int { notes.reduce(0) { $0 + $1.count } }
}
