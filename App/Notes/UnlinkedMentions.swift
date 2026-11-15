import Foundation

/// M24.22: a note's title in another note's text that is not a link, as Obsidian's backlinks pane
/// counts an unlinked mention: whole words, ignoring case and diacritics as search does, outside
/// links, code and front matter.
enum UnlinkedMentions {
    static func count(of title: String, in text: String) -> Int {
        ranges(of: title, in: text).count
    }

    /// Where each unlinked mention of `title` stands in `text`.
    static func ranges(of title: String, in text: String) -> [Range<String.Index>] {
        let skipped = excluded(in: text)
        return TextReplace.matches(of: title, in: text).filter { range in
            whole(range, in: text) && !skipped.contains { $0.overlaps(range) }
        }
    }

    /// The text with each unlinked mention of `title` made a wikilink to `target` (M24.221):
    /// [[target]] where the mention is the target as written, and [[target|mention]] where it
    /// differs, so the sentence reads as it did.
    static func linked(_ text: String, title: String, target: String) -> (text: String, count: Int) {
        let edits = ranges(of: title, in: text).map { range in
            let written = String(text[range])
            return TextReplace.Edit(range: range, insert: written == target ? "[[\(target)]]" : "[[\(target)|\(written)]]")
        }
        return (TextReplace.replaced(text, edits: edits), edits.count)
    }

    private static func whole(_ range: Range<String.Index>, in text: String) -> Bool {
        let before = range.lowerBound > text.startIndex ? text[text.index(before: range.lowerBound)] : nil
        let after = range.upperBound < text.endIndex ? text[range.upperBound] : nil
        return !(before?.isLetter ?? false || before?.isNumber ?? false) && !(after?.isLetter ?? false || after?.isNumber ?? false)
    }

    /// Front matter, fenced blocks, inline code, wikilinks and Markdown links, where a title is
    /// not an unlinked mention.
    private static func excluded(in text: String) -> [Range<String.Index>] {
        var out: [Range<String.Index>] = []
        // Front matter ends where Margin's own reader says it does.
        var start = FrontMatter.split(text).body.startIndex
        if start > text.startIndex { out.append(text.startIndex..<start) }
        var fence: Character?
        var fenceStart = start
        while start < text.endIndex {
            let end = text[start...].firstIndex(where: \.isNewline) ?? text.endIndex
            let line = text[start..<end]
            let marked = line.drop { $0 == " " }
            if line.count - marked.count <= 3, let first = marked.first, first == "`" || first == "~", marked.prefix(while: { $0 == first }).count >= 3 {
                if fence == nil {
                    fence = first
                    fenceStart = start
                } else if fence == first {
                    out.append(fenceStart..<end)
                    fence = nil
                }
            } else if fence == nil {
                out += spans(in: line)
            }
            start = end == text.endIndex ? end : text.index(after: end)
        }
        if fence != nil { out.append(fenceStart..<text.endIndex) }
        return out
    }

    /// Inline code, wikilinks with or without `!`, and Markdown links, from their first mark to their last.
    private static func spans(in line: Substring) -> [Range<String.Index>] {
        var out: [Range<String.Index>] = []
        var rest = line[...]
        while let open = rest.firstIndex(of: "`"), let close = rest[rest.index(after: open)...].firstIndex(of: "`") {
            out.append(open..<line.index(after: close))
            rest = line[line.index(after: close)...]
        }
        rest = line[...]
        while let open = rest.range(of: "[["), let close = rest[open.upperBound...].range(of: "]]") {
            out.append(open.lowerBound..<close.upperBound)
            rest = line[close.upperBound...]
        }
        rest = line[...]
        while let middle = rest.range(of: "]("), let close = rest[middle.upperBound...].firstIndex(of: ")") {
            let open = line[..<middle.lowerBound].lastIndex(of: "[") ?? middle.lowerBound
            out.append(open..<line.index(after: close))
            rest = line[line.index(after: close)...]
        }
        return out
    }
}
