import Foundation

/// What a question says about dates and properties, as filters over the index (M50.8): a month, a
/// year or a day it names, and the words that are a property's value or a tag in some note. "How
/// many" asks for a count, which the index answers.
struct QuestionFilters: Equatable, Sendable {
    /// Each date the question names, as the start of a "yyyy-MM-dd" value that matches it, or as
    /// "-MM-" for a month with no year.
    var dates: [String] = []
    /// The question's words worth matching against property values and tags.
    var words: [String] = []
    var counts = false

    private static let months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]

    init(_ question: String) {
        let lowered = question.lowercased()
        let tokens = lowered.split { !$0.isLetter && !$0.isNumber && $0 != "-" }.map(String.init)
        counts = lowered.contains("how many")
        for (at, token) in tokens.enumerated() {
            if let month = Self.months.firstIndex(of: token) {
                let number = String(format: "%02d", month + 1)
                if let next = tokens.dropFirst(at + 1).first, next.count == 4, Int(next) != nil {
                    dates.append("\(next)-\(number)")
                } else {
                    dates.append("-\(number)-")
                }
            } else if token.wholeMatch(of: /\d{4}-\d{2}(-\d{2})?/) != nil {
                dates.append(token)
            } else if token.count == 4, let year = Int(token), (1900...2100).contains(year), !(at > 0 && Self.months.contains(tokens[at - 1])) {
                dates.append("\(token)-")
            }
        }
        words = AskPassages.terms(of: question).filter { word in !Self.months.contains(word) && Int(word) == nil }
    }

    /// Whether a "yyyy-MM-dd" date value falls on a date the question names.
    func matches(date value: String) -> Bool {
        dates.contains { $0.hasPrefix("-") ? value.dropFirst(4).hasPrefix($0) : value.hasPrefix($0) }
    }

    /// The note's front matter date, as a base reads it.
    static func date(of properties: NoteProperties) -> String? {
        switch properties.properties["date"] {
        case .date(let value), .text(let value): value
        default: nil
        }
    }

    /// The question's words this note holds as a tag or as a text property's value.
    func values(in properties: NoteProperties) -> Set<String> {
        var held = Set(properties.tags.map { $0.lowercased() })
        for value in properties.properties.values {
            if case .text(let text) = value { held.insert(text.lowercased()) }
        }
        return held.intersection(words)
    }
}
