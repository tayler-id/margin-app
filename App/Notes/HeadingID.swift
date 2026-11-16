import Foundation

/// The ids the preview gives a note's headings, as headingAnchors in web/src/flavors/rules.ts makes
/// them. web/src/flavors/heading-ids-fixtures.json holds the cases both sides are tested against.
enum HeadingID {
    /// GitHub's slug: lowercase, with only letters, marks, numbers, connectors, spaces and hyphens,
    /// spaces to hyphens.
    static func slug(_ heading: String) -> String {
        let kept: Set<Unicode.GeneralCategory> = [
            .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter,
            .nonspacingMark, .spacingMark, .enclosingMark, .decimalNumber, .letterNumber, .otherNumber, .connectorPunctuation,
        ]
        let scalars = heading.lowercased().unicodeScalars.filter { kept.contains($0.properties.generalCategory) || $0 == " " || $0 == "-" }
        return String(String.UnicodeScalarView(scalars)).replacingOccurrences(of: " ", with: "-")
    }

    /// One id for each heading, from its Markdown as the index keeps it, as the preview gives it
    /// (M16.F4). A `{#id}` at a heading's end is its id, and the ids made from text pass over it, as
    /// headingAnchors does. web/src/flavors/heading-sources-fixtures.json holds the cases.
    static func ids(ofSources sources: [String]) -> [String] {
        let read = sources.map(reading)
        var used = Set(read.compactMap(\.id))
        return read.map { one in
            if let id = one.id { return id }
            let base = slug(one.text)
            guard !base.isEmpty else { return "" }
            var id = base
            var number = 1
            while used.contains(id) {
                id = "\(base)-\(number)"
                number += 1
            }
            used.insert(id)
            return id
        }
    }

    /// What the preview reads of a heading's Markdown: the text of its inline parts, and the id a
    /// `{#id}` at its end gives it. A link gives its text, an image nothing, code what it holds, a
    /// wikilink its alias or else its target, and emphasis its words. An underscore inside a word is
    /// the word's own.
    static func reading(_ source: String) -> (text: String, id: String?) {
        var body = source
        var id: String?
        if let attributes = body.range(of: #"\s*\{\s*#([^\s}]+)[^}]*\}\s*$"#, options: .regularExpression) {
            id = body[attributes].split(separator: "#", maxSplits: 1).last.map { String($0.prefix { !$0.isWhitespace && $0 != "}" }) }
            body.removeSubrange(attributes)
        }
        return (inlineText(Array(body)), id)
    }

    private static func inlineText(_ chars: [Character]) -> String {
        var out = ""
        var i = 0
        while i < chars.count {
            let c = chars[i]
            if c == "\\", i + 1 < chars.count, chars[i + 1].isASCII, chars[i + 1].isPunctuation || chars[i + 1].isSymbol {
                out.append(chars[i + 1])
                i += 2
            } else if c == "`" {
                let run = chars[i...].prefix { $0 == "`" }.count
                var j = i + run
                var close: Int?
                while j < chars.count {
                    let other = chars[j...].prefix { $0 == "`" }.count
                    if other == run {
                        close = j
                        break
                    }
                    j += max(other, 1)
                }
                if let close {
                    out += String(chars[(i + run)..<close])
                    i = close + run
                } else {
                    out += String(repeating: "`", count: run)
                    i += run
                }
            } else if c == "!", i + 1 < chars.count, chars[i + 1] == "[", let link = inlineLink(chars, from: i + 1) {
                i = link.end
            } else if c == "[", i + 1 < chars.count, chars[i + 1] == "[", let close = wikilinkEnd(chars, from: i + 2) {
                let inner = String(chars[(i + 2)..<close])
                let parts = inner.split(separator: "|", maxSplits: 1, omittingEmptySubsequences: false)
                out += parts.count > 1 && !parts[1].isEmpty ? String(parts[1]) : String(parts[0]).replacingOccurrences(of: "#", with: " ")
                i = close + 2
            } else if c == "[", let link = inlineLink(chars, from: i) {
                out += inlineText(link.label)
                i = link.end
            } else if c == "_" {
                let run = chars[i...].prefix { $0 == "_" }.count
                let before = i > 0 ? chars[i - 1] : " "
                let after = i + run < chars.count ? chars[i + run] : " "
                if (before.isLetter || before.isNumber), (after.isLetter || after.isNumber) { out += String(repeating: "_", count: run) }
                i += run
            } else {
                out.append(c)
                i += 1
            }
        }
        return out
    }

    /// `[label](destination)` from the `[` at `start`, with brackets and parentheses nested inside.
    private static func inlineLink(_ chars: [Character], from start: Int) -> (label: [Character], end: Int)? {
        var depth = 0
        var j = start
        while j < chars.count {
            if chars[j] == "[" { depth += 1 } else if chars[j] == "]" {
                depth -= 1
                if depth == 0 { break }
            }
            j += 1
        }
        guard j < chars.count, j + 1 < chars.count, chars[j + 1] == "(" else { return nil }
        var parens = 0
        var k = j + 1
        while k < chars.count {
            if chars[k] == "(" { parens += 1 } else if chars[k] == ")" {
                parens -= 1
                if parens == 0 { return (Array(chars[(start + 1)..<j]), k + 1) }
            }
            k += 1
        }
        return nil
    }

    private static func wikilinkEnd(_ chars: [Character], from start: Int) -> Int? {
        var j = start
        while j + 1 < chars.count {
            if chars[j] == "]" { return chars[j + 1] == "]" && j > start ? j : nil }
            if chars[j] == "[" { return nil }
            j += 1
        }
        return nil
    }

    /// One id for each heading, in the note's order: its slug, with `-1` and on when an earlier
    /// heading holds it, and none for a heading whose slug is empty.
    static func ids(of headings: [String]) -> [String] {
        var used: Set<String> = []
        return headings.map { heading in
            let base = slug(heading)
            guard !base.isEmpty else { return "" }
            var id = base
            var number = 1
            while used.contains(id) {
                id = "\(base)-\(number)"
                number += 1
            }
            used.insert(id)
            return id
        }
    }
}
