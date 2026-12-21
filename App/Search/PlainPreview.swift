import Foundation

/// A note's text with its Markdown taken out, for a list row (SPEC "Panel anatomy", U4). It skips
/// front matter and fence lines, takes off heading, list, task and quote marks, emphasis marks,
/// code ticks and images, keeps a link's text, joins the lines with single spaces, and stops at
/// `limit` characters. A first line that says the note's `title`, heading or not, is left out,
/// since the row shows the title above the preview (M12-P3-1).
func plainPreview(_ text: String, limit: Int, title: String? = nil) -> String {
    var lines = text.split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" || $0 == "\r" }.map(String.init)
    if lines.first?.trimmingCharacters(in: .whitespaces) == "---",
       let close = lines.dropFirst().firstIndex(where: { $0.trimmingCharacters(in: .whitespaces) == "---" }) {
        lines.removeSubrange(0...close)
    }
    var words = ""
    var first = true
    for line in lines {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty, !trimmed.hasPrefix("```"), !trimmed.hasPrefix("~~~") else { continue }
        let plain = PreviewRules.inline(PreviewRules.block(trimmed)).trimmingCharacters(in: .whitespaces)
        guard !plain.isEmpty else { continue }
        defer { first = false }
        if first, let title, plain.compare(title, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame { continue }
        words += (words.isEmpty ? "" : " ") + plain
        if words.count >= limit { break }
    }
    let collapsed = words.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    return String(collapsed.prefix(limit)).trimmingCharacters(in: .whitespaces)
}

private enum PreviewRules {
    /// Line-start marks, in the order they nest: quote, then list, then task, then heading.
    static func block(_ line: String) -> String {
        var line = replace(line, #"^(?:>\s?)+"#, "")
        line = replace(line, #"^(?:[-*+]|\d+[.)])\s+"#, "")
        line = replace(line, #"^\[[ xX]\]\s+"#, "")
        return replace(line, #"^#{1,6}\s+"#, "")
    }

    static func inline(_ line: String) -> String {
        var line = replace(line, #"!\[\[[^\]]*\]\]"#, "")
        line = replace(line, #"!\[[^\]]*\]\([^)]*\)"#, "")
        line = replace(line, #"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]"#, "$1")
        line = replace(line, #"\[([^\]]*)\]\([^)]*\)"#, "$1")
        line = replace(line, #"`([^`]*)`"#, "$1")
        line = replace(line, #"(\*\*|__|~~|==)(.+?)\1"#, "$2")
        line = replace(line, #"\*(\S(?:.*?\S)?)\*"#, "$1")
        return replace(line, #"(?<![\p{L}\p{N}])_(\S(?:.*?\S)?)_(?![\p{L}\p{N}])"#, "$1")
    }

    private static func replace(_ text: String, _ pattern: String, _ template: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return text }
        return regex.stringByReplacingMatches(in: text, range: NSRange(text.startIndex..., in: text), withTemplate: template)
    }
}

extension Snippet {
    /// A list row's text: the plain preview with an empty search, or the line around the first match.
    static func forRow(body: String, query: String, title: String? = nil) -> Snippet? {
        guard Query(query).terms.isEmpty else { return make(body: body, query: query, width: 80) }
        let preview = plainPreview(body, limit: 160, title: title)
        return preview.isEmpty ? nil : Snippet(text: preview, highlights: [])
    }
}
