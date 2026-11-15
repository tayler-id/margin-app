import Foundation

/// Replace in Notes (M24.20): the text found anywhere, ignoring case and diacritics as the find
/// bar does, left to right and without overlaps, and the lines its preview shows.
enum TextReplace {
    /// A run of a changed line: text kept, the text found, or the replacement.
    enum Piece: Equatable, Sendable {
        case kept(String)
        case removed(String)
        case added(String)
    }

    /// Characters a preview line keeps before its first change and after its last.
    static let context = 40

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

    /// The text with each match replaced by `replacement` as typed, and how many there were.
    static func replaced(_ text: String, find: String, with replacement: String) -> (text: String, count: Int) {
        let found = matches(of: find, in: text)
        var result = ""
        var at = text.startIndex
        for range in found {
            result += text[at..<range.lowerBound]
            result += replacement
            at = range.upperBound
        }
        result += text[at...]
        return (result, found.count)
    }

    /// Each line that holds a match, once, as the text kept, each text found and its replacement,
    /// cut to `context` characters before the first change and after the last.
    static func lines(of text: String, find: String, with replacement: String) -> [[Piece]] {
        text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).compactMap { slice in
            let line = String(slice)
            let found = matches(of: find, in: line)
            guard !found.isEmpty else { return nil }
            var pieces: [Piece] = []
            var at = line.startIndex
            for range in found {
                if at < range.lowerBound { pieces.append(.kept(String(line[at..<range.lowerBound]))) }
                pieces.append(.removed(String(line[range])))
                if !replacement.isEmpty { pieces.append(.added(replacement)) }
                at = range.upperBound
            }
            if at < line.endIndex { pieces.append(.kept(String(line[at...]))) }
            if case .kept(let first) = pieces[0], first.count > context { pieces[0] = .kept("…" + first.suffix(context)) }
            if pieces.count > 1, case .kept(let last) = pieces[pieces.count - 1], last.count > context { pieces[pieces.count - 1] = .kept(last.prefix(context) + "…") }
            return pieces
        }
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

/// What Replace in Notes would change, before anything is written (M24.20).
struct ReplacePreview: Equatable, Sendable {
    struct Note: Equatable, Sendable {
        var id: NoteID
        var title: String
        var count: Int
        var lines: [[TextReplace.Piece]]
    }

    var notes: [Note]
    var matches: Int { notes.reduce(0) { $0 + $1.count } }
}
