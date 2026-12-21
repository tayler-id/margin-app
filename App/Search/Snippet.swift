import Foundation

/// One line of a note's body for a list row, with the ranges the query matched.
struct Snippet: Equatable, Sendable {
    var text: String
    /// UTF-16 ranges into `text`, for NSAttributedString.
    var highlights: [NSRange]

    /// The first body line that matches the query. A line longer than `width` characters keeps
    /// `width` of them starting `width / 3` before the first match, trimmed at the cut, with an
    /// ellipsis on each cut side. Without a match, or with an empty query, the first body line.
    /// Headings and YAML front matter are not body.
    static func make(body: String, query raw: String, width: Int = 90) -> Snippet? {
        let lines = bodyLines(body)
        guard let first = lines.first else { return nil }
        let query = Query(raw)
        if !query.terms.isEmpty {
            for line in lines {
                let found = matches(of: query, in: line)
                if !found.isEmpty { return cut(line, found, width: width) }
            }
        }
        return cut(first, [], width: width)
    }

    private static func bodyLines(_ body: String) -> [String] {
        var lines = body.split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" || $0 == "\r" }
            .map { $0.trimmingCharacters(in: .whitespaces) }
        if lines.first == "---", let close = lines.dropFirst().firstIndex(of: "---") {
            lines.removeSubrange(0...close)
        }
        return lines.filter { !$0.isEmpty && !isHeading($0) }
    }

    private static func isHeading(_ line: String) -> Bool {
        let hashes = line.prefix { $0 == "#" }.count
        let rest = line.dropFirst(hashes)
        return (1...6).contains(hashes) && (rest.isEmpty || rest.first == " " || rest.first == "\t")
    }

    /// Every match of every term in `line`, as ranges of the line as written, sorted and merged.
    /// Each character is folded on its own, so a match in the folded text maps back to it.
    private static func matches(of query: Query, in line: String) -> [Range<String.Index>] {
        var folded: [Character] = []
        var owner: [Range<String.Index>] = []
        var index = line.startIndex
        while index < line.endIndex {
            let next = line.index(after: index)
            for character in FoldedText.fold(String(line[index..<next])) {
                folded.append(character)
                owner.append(index..<next)
            }
            index = next
        }
        var found: [Range<String.Index>] = []
        for (index, term) in query.terms.enumerated() {
            if term.isPattern {
                guard let pattern = query.patterns[index] else { continue }
                let text = String(folded)
                for match in pattern.regex.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
                    guard let range = Range(match.range, in: text) else { continue }
                    let start = text.distance(from: text.startIndex, to: range.lowerBound)
                    let end = text.distance(from: text.startIndex, to: range.upperBound)
                    if start < end { found.append(owner[start].lowerBound..<owner[end - 1].upperBound) }
                }
                continue
            }
            let wanted = Array(term.text)
            guard !wanted.isEmpty, wanted.count <= folded.count else { continue }
            for start in 0...(folded.count - wanted.count) where folded[start..<(start + wanted.count)].elementsEqual(wanted) {
                if case .word = term, start > 0, isWordCharacter(folded[start - 1]) { continue }
                found.append(owner[start].lowerBound..<owner[start + wanted.count - 1].upperBound)
            }
        }
        var merged: [Range<String.Index>] = []
        for range in found.sorted(by: { $0.lowerBound < $1.lowerBound }) {
            if let last = merged.last, range.lowerBound <= last.upperBound {
                merged[merged.count - 1] = last.lowerBound..<max(last.upperBound, range.upperBound)
            } else {
                merged.append(range)
            }
        }
        return merged
    }

    private static func isWordCharacter(_ character: Character) -> Bool {
        character.unicodeScalars.allSatisfy { CharacterSet.alphanumerics.contains($0) }
    }

    private static func cut(_ line: String, _ found: [Range<String.Index>], width: Int) -> Snippet {
        let count = line.count
        guard count > width else {
            return Snippet(text: line, highlights: found.map { NSRange($0, in: line) })
        }
        let firstMatch = found.first.map { line.distance(from: line.startIndex, to: $0.lowerBound) } ?? 0
        let startOffset = max(0, firstMatch - width / 3)
        let endOffset = min(count, startOffset + width)
        var low = line.index(line.startIndex, offsetBy: startOffset)
        var high = line.index(line.startIndex, offsetBy: endOffset)
        while low < high, line[low].isWhitespace { low = line.index(after: low) }
        while high > low, line[line.index(before: high)].isWhitespace { high = line.index(before: high) }
        let prefix = startOffset > 0 ? "…" : ""
        let text = prefix + line[low..<high] + (endOffset < count ? "…" : "")
        let shift = prefix.utf16.count
        let highlights = found.compactMap { range -> NSRange? in
            let lower = max(range.lowerBound, low), upper = min(range.upperBound, high)
            guard lower < upper else { return nil }
            return NSRange(location: shift + line.utf16.distance(from: low, to: lower), length: line.utf16.distance(from: lower, to: upper))
        }
        return Snippet(text: text, highlights: highlights)
    }
}
