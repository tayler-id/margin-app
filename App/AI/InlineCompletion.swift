import Foundation

/// Complete as I Type (M41.11, D36): when typing pauses at the end of a paragraph, the on-device
/// model writes the rest of the sentence, which the page shows as grey text that Tab accepts.
enum InlineCompletion {
    static let mostWords = 30

    static func request(text: String, heading: String) -> AIRequest {
        AIRequest(
            instructions: "You finish the sentence a writer is typing in a Markdown note. Return only the words that come next, at most 30, with no quotes and no Markdown.",
            context: [],
            task: "Finish the last sentence of this paragraph.",
            text: heading.isEmpty ? text : "Under the heading \(heading):\n\n\(text)"
        )
    }

    /// The reply as grey text after `text`: one line, up to the end of its first sentence and at most
    /// 30 words, quotes taken off, and a space before it when the paragraph ends in a word and the reply starts with one.
    static func trimmed(_ reply: String, after text: String) -> String {
        var words = reply.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        words = words.trimmingCharacters(in: CharacterSet(charactersIn: "\"\u{201C}\u{201D}"))
        if let end = words.firstMatch(of: /[.!?](?= |$)/) { words = String(words[..<end.range.upperBound]) }
        let cut = words.split(separator: " ")
        if cut.count > mostWords { words = cut.prefix(mostWords).joined(separator: " ") }
        guard let first = words.first else { return "" }
        let spaced = !(text.last?.isWhitespace ?? true) && (first.isLetter || first.isNumber)
        return spaced ? " " + words : words
    }
}
