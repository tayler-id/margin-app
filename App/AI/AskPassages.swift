import Foundation

/// What Ask About Notes reads: the part of a note a question's words point at (SPEC "AI").
enum AskPassages {
    private static let common: Set<String> = [
        "the", "and", "for", "are", "was", "were", "did", "does", "what", "when", "where", "who", "why", "how", "which", "that", "this", "these", "those",
        "with", "from", "about", "have", "has", "had", "not", "but", "you", "your", "our", "they", "them", "their", "can", "could", "should", "would",
        "will", "its", "been", "there", "into", "than", "then", "some", "any", "all", "out", "too", "very", "just",
    ]

    /// The text with each marked passage taken out whole, before anything cuts it. A heading or a
    /// word limit inside a passage leaves halves with no pair of marks for the page to mask.
    /// A mark with no end runs to the end, as in the page's `maskProtected`.
    static func withoutProtected(_ text: String) -> String {
        guard mentionsMark(text) else { return text }
        return text.replacing(/<!-- margin:protect -->[\s\S]*?(?:<!-- \/margin:protect -->|\z)/, with: "(protected)")
    }

    /// A byte search, since this runs on every note an agent touches and most hold no mark.
    private static func mentionsMark(_ text: String) -> Bool {
        var text = text
        return text.withUTF8 { bytes in
            guard let start = bytes.baseAddress else { return false }
            return memmem(start, bytes.count, "margin:protect", 14) != nil
        }
    }

    /// Where `find` sits outside any marked passage. A match inside one does not count, or an
    /// agent could test guesses at text it was never shown.
    static func matches(of find: String, in text: String) -> [Range<String.Index>] {
        let guarded = text.ranges(of: /<!-- margin:protect -->[\s\S]*?(?:<!-- \/margin:protect -->|\z)/)
        return text.ranges(of: find).filter { match in !guarded.contains { $0.overlaps(match) } }
    }

    /// The question's words worth searching for, each once.
    static func terms(of question: String) -> [String] {
        var seen = Set<String>()
        return question.lowercased().split { !$0.isLetter && !$0.isNumber }.map(String.init).filter { $0.count >= 3 && !common.contains($0) && seen.insert($0).inserted }
    }

    static func sections(of text: String) -> [(heading: String?, text: String)] {
        var found: [(heading: String?, lines: [Substring])] = [(nil, [])]
        var fenced = false
        for line in text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline) {
            if line.hasPrefix("```") || line.hasPrefix("~~~") { fenced.toggle() }
            let marks = line.prefix { $0 == "#" }.count
            if !fenced, (1...6).contains(marks), line.dropFirst(marks).first == " " {
                found.append((line.dropFirst(marks).trimmingCharacters(in: .whitespaces), []))
            }
            found[found.count - 1].lines.append(line)
        }
        return found.map { ($0.heading, $0.lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)) }
    }

    /// The note's headings with their levels, skipping any in a code fence.
    static func headings(of text: String) -> [(level: Int, text: String)] {
        sections(of: text).compactMap { section in
            section.heading.map { (section.text.prefix { $0 == "#" }.count, $0) }
        }
    }

    private static func hits(of terms: [String], in text: String) -> Int {
        let lowered = text.lowercased()
        return terms.reduce(0) { $0 + lowered.components(separatedBy: $1).count - 1 }
    }

    /// Up to the end of its `count`th word, so what the model reads stays a run of the note's own text.
    private static func firstWords(of text: String, _ count: Int) -> String {
        var seen = 0
        var inWord = false
        for index in text.indices {
            let space = text[index].isWhitespace
            if inWord, space {
                seen += 1
                if seen == count { return String(text[..<index]) }
            }
            inWord = !space
        }
        return text
    }

    /// The section with the most hits, cut to `maxWords`. Nil when no section has one.
    static func best(in text: String, terms: [String], maxWords: Int) -> (heading: String?, text: String)? {
        let scored = sections(of: text).map { (section: $0, score: hits(of: terms, in: $0.text)) }.filter { $0.score > 0 }
        guard let top = scored.max(by: { $0.score < $1.score })?.section else { return nil }
        return (top.heading, firstWords(of: top.text, maxWords))
    }
}
