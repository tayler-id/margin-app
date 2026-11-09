import Foundation

/// A front matter value as a base reads it. web/src/bases/properties.ts has the same five, and both
/// encode as one-key objects such as `{"text": "draft"}`.
enum PropertyValue: Equatable, Sendable {
    case text(String), number(Double), bool(Bool), date(String), list([PropertyValue])
}

extension PropertyValue: Codable {
    private enum Key: String, CodingKey { case text, number, bool, date, list }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: Key.self)
        guard let key = box.allKeys.first, box.allKeys.count == 1 else { throw DecodingError.dataCorrupted(.init(codingPath: box.codingPath, debugDescription: "a value has one key")) }
        switch key {
        case .text: self = .text(try box.decode(String.self, forKey: key))
        case .number: self = .number(try box.decode(Double.self, forKey: key))
        case .bool: self = .bool(try box.decode(Bool.self, forKey: key))
        case .date: self = .date(try box.decode(String.self, forKey: key))
        case .list: self = .list(try box.decode([PropertyValue].self, forKey: key))
        }
    }

    func encode(to encoder: any Encoder) throws {
        var box = encoder.container(keyedBy: Key.self)
        switch self {
        case .text(let value): try box.encode(value, forKey: .text)
        case .number(let value): try box.encode(value, forKey: .number)
        case .bool(let value): try box.encode(value, forKey: .bool)
        case .date(let value): try box.encode(value, forKey: .date)
        case .list(let value): try box.encode(value, forKey: .list)
        }
    }
}

/// A note's properties and tags (D30), read the way web/src/bases/properties.ts reads them. That file
/// uses js-yaml's core schema, and this reads the subset of YAML a front matter uses. Both pass
/// web/src/bases/properties-fixtures.json. A front matter this cannot read gives no properties.
struct NoteProperties: Codable, Equatable, Sendable {
    /// Each front matter key but `tags`.
    var properties: [String: PropertyValue] = [:]
    /// Front matter tags first, then the text's, each once whatever its case, as first written.
    var tags: [String] = []

    static func read(_ text: String) -> NoteProperties {
        let (front, body) = FrontMatter.split(text)
        var properties: [String: PropertyValue] = [:]
        var frontTags: [String] = []
        if let front, let entries = FrontMatter.entries(front) {
            for (key, raw) in entries {
                if key == "tags" {
                    frontTags = tagNames(raw)
                } else if let value = raw.value {
                    properties[key] = value
                }
            }
        }
        var seen = Set<String>()
        let tags = (frontTags + textTags(body)).filter { seen.insert($0.lowercased()).inserted }
        return NoteProperties(properties: properties, tags: tags)
    }

    private static func tagNames(_ raw: FrontMatter.Raw) -> [String] {
        let words: [String]
        switch raw {
        case .scalar(let text, _) where raw.isText: words = text.split(whereSeparator: { $0 == "," || $0.isWhitespace }).map(String.init)
        case .list(let items): words = items.compactMap { $0.isText ? $0.text : nil }
        default: words = []
        }
        return words.map { String($0.drop { $0 == "#" }) }.filter { !$0.isEmpty }
    }

    private static let inlineCode = try? NSRegularExpression(pattern: "(`+)[^`]*?\\1")
    private static let tag = try? NSRegularExpression(pattern: "(^|\\s)#([\\p{L}\\p{N}_\\-/]+)")

    /// `#tag` as the Obsidian profile draws one: after whitespace or at a line's start, not in code, not only digits.
    private static func textTags(_ body: Substring) -> [String] {
        textTagOccurrences(body).map(\.name)
    }

    /// Each tag in a note's text, with where its name sits, outside fenced and inline code. A rename
    /// across notes (M28.9) changes exactly these, so it touches only what the index reads as tags.
    static func textTagOccurrences(_ body: Substring) -> [(name: String, range: Range<String.Index>)] {
        var found: [(name: String, range: Range<String.Index>)] = []
        var open: (mark: Character, size: Int)?
        for line in FrontMatter.lines(body) {
            let indent = line.prefix { $0 == " " }
            let rest = line.dropFirst(indent.count)
            let marks = indent.count <= 3 ? rest.prefix { $0 == "`" || $0 == "~" } : ""
            let fence = marks.count >= 3 && marks.allSatisfy({ $0 == marks.first }) ? marks : (marks.count >= 3 ? marks.prefix { $0 == marks.first } : "")
            if let current = open {
                if fence.first == current.mark, fence.count >= current.size, rest.dropFirst(fence.count).allSatisfy({ $0 == " " || $0 == "\t" }) { open = nil }
                continue
            }
            if fence.count >= 3, let mark = fence.first {
                open = (mark, fence.count)
                continue
            }
            guard line.contains("#"), let tag else { continue }
            // Code spans become spaces of the same UTF-16 length, so offsets in `plain` are offsets in `line`.
            var plain = String(line)
            if plain.contains("`"), let inlineCode {
                let whole = NSRange(plain.startIndex..., in: plain)
                for match in inlineCode.matches(in: plain, range: whole).reversed() {
                    let span = match.range
                    plain = (plain as NSString).replacingCharacters(in: span, with: String(repeating: " ", count: span.length))
                }
            }
            for match in tag.matches(in: plain, range: NSRange(plain.startIndex..., in: plain)) {
                let span = match.range(at: 2)
                guard span.location != NSNotFound else { continue }
                let from = line.utf16.index(line.startIndex, offsetBy: span.location)
                let to = line.utf16.index(from, offsetBy: span.length)
                let name = String(line[from..<to])
                if !name.allSatisfy(\.isASCIIDigitValue) { found.append((name, from..<to)) }
            }
        }
        return found
    }

    /// The front matter's tags, or nil when it has no tags key.
    static func frontTags(_ text: String) -> [String]? {
        let (front, _) = FrontMatter.split(text)
        guard let front, let entries = FrontMatter.entries(front), let raw = entries.first(where: { $0.0 == "tags" })?.1 else { return nil }
        return tagNames(raw)
    }
}

private extension Character {
    var isASCIIDigitValue: Bool { isASCII && isNumber }
}

/// The YAML subset front matter uses, resolved as js-yaml's core schema resolves it.
enum FrontMatter {
    indirect enum Raw: Equatable {
        /// A scalar's text, and whether it was quoted, which keeps it from being a number or a bool.
        case scalar(String, quoted: Bool)
        case list([Raw])
        /// A map or an empty value, which is no property.
        case none

        // A Regex holds no state a match changes, so these are safe to share across threads.
        nonisolated(unsafe) private static let day = /^\d{4}-\d{2}-\d{2}$/
        nonisolated(unsafe) private static let integer = /^[-+]?[0-9]+$/
        nonisolated(unsafe) private static let octal = /^0o[0-7]+$/
        nonisolated(unsafe) private static let hex = /^0x[0-9a-fA-F]+$/
        nonisolated(unsafe) private static let float = /^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/
        nonisolated(unsafe) private static let special = /^[-+]?\.(inf|Inf|INF)$|^\.(nan|NaN|NAN)$/

        var value: PropertyValue? {
            switch self {
            case .none: return nil
            case .list(let items): return .list(items.compactMap(\.value))
            case .scalar(let text, let quoted):
                if !quoted {
                    if ["", "~", "null", "Null", "NULL"].contains(text) { return nil }
                    if ["true", "True", "TRUE"].contains(text) { return .bool(true) }
                    if ["false", "False", "FALSE"].contains(text) { return .bool(false) }
                    if text.wholeMatch(of: Self.special) != nil { return nil }
                    if text.wholeMatch(of: Self.integer) != nil || text.wholeMatch(of: Self.float) != nil, let number = Double(text) { return .number(number) }
                    if text.wholeMatch(of: Self.octal) != nil, let number = Int(text.dropFirst(2), radix: 8) { return .number(Double(number)) }
                    if text.wholeMatch(of: Self.hex) != nil, let number = Int(text.dropFirst(2), radix: 16) { return .number(Double(number)) }
                }
                return text.wholeMatch(of: Self.day) != nil ? .date(text) : .text(text)
            }
        }

        /// A string in js-yaml's terms: text or a day, as a tag can be.
        var isText: Bool {
            switch value {
            case .text, .date: true
            default: false
            }
        }

        var text: String? {
            if case .scalar(let text, _) = self { text } else { nil }
        }
    }

    /// Swift reads `\r\n` as one Character, so a split on `\n` alone would leave a CRLF note whole.
    static func lines(_ text: some StringProtocol) -> [Substring] {
        Substring(text).split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" }
    }

    /// The front matter's lines when the note opens with `---` lines, and the text after it. It walks
    /// only to the closing fence, as a note may hold 10 MB below it.
    static func split(_ text: String) -> (front: [Substring]?, body: Substring) {
        guard text.hasPrefix("---") || text.hasPrefix("+++") else { return (nil, text[...]) }
        let mark = text.prefix(3)
        let fenced = { (line: Substring) in line.hasPrefix(mark) && line.dropFirst(3).allSatisfy { $0 == " " || $0 == "\t" } }
        var found: [Substring] = []
        var at = text.startIndex
        while at < text.endIndex {
            let end = text[at...].firstIndex { $0 == "\n" || $0 == "\r\n" } ?? text.endIndex
            let line = text[at..<end]
            let next = end < text.endIndex ? text.index(after: end) : end
            if found.isEmpty, !fenced(line) { return (nil, text[...]) }
            if !found.isEmpty, fenced(line) { return (mark == "---" ? Array(found.dropFirst()) : nil, text[next...]) }
            found.append(line)
            at = next
        }
        return (nil, text[...])
    }

    private static func indentOf(_ line: Substring) -> Int { line.prefix { $0 == " " }.count }
    private static func isBlankOrComment(_ line: Substring) -> Bool {
        let trimmed = line.drop { $0 == " " || $0 == "\t" }
        return trimmed.isEmpty || trimmed.first == "#"
    }

    /// Drops a ` #` comment from a plain scalar, as YAML does after whitespace.
    private static func uncommented(_ text: Substring) -> Substring {
        var previous: Character = " "
        for index in text.indices {
            if text[index] == "#", previous == " " || previous == "\t" { return text[..<index] }
            previous = text[index]
        }
        return text
    }

    private static func trimmed(_ text: Substring) -> Substring {
        text.drop { $0 == " " || $0 == "\t" }.reversed().drop { $0 == " " || $0 == "\t" }.reversed().reduce(into: Substring()) { $0.append($1) }
    }

    /// A quoted scalar starting at `text`'s first character, and what follows its closing quote, or
    /// nil when it does not close on this line.
    private static func quoted(_ text: Substring) -> (String, rest: Substring)? {
        guard let quote = text.first else { return nil }
        var result = ""
        var index = text.index(after: text.startIndex)
        while index < text.endIndex {
            let character = text[index]
            if character == quote {
                let next = text.index(after: index)
                if quote == "'", next < text.endIndex, text[next] == "'" {
                    result.append("'")
                    index = text.index(after: next)
                    continue
                }
                return (result, text[next...])
            }
            if quote == "\"", character == "\\" {
                let next = text.index(after: index)
                guard next < text.endIndex else { return nil }
                switch text[next] {
                case "n": result.append("\n")
                case "t": result.append("\t")
                case "\"", "\\", "/": result.append(text[next])
                default: return nil
                }
                index = text.index(after: next)
                continue
            }
            result.append(character)
            index = text.index(after: index)
        }
        return nil
    }

    /// One scalar as written on a line, quoted or plain, or nil when Margin cannot read it.
    private static func scalar(_ text: Substring) -> Raw? {
        let value = trimmed(text)
        guard let first = value.first else { return .scalar("", quoted: false) }
        if first == "\"" || first == "'" {
            guard let (inner, rest) = quoted(value), isBlankOrComment(rest) else { return nil }
            return .scalar(inner, quoted: true)
        }
        // An anchor, alias or tag is not read, and its key gives no property. js-yaml resolves them, so here alone the readers can differ.
        if "&*!".contains(first) { return Raw.none }
        if "|>{[".contains(first) { return nil }
        return .scalar(String(trimmed(uncommented(value))), quoted: false)
    }

    private static func flowList(_ text: Substring) -> Raw? {
        let body = trimmed(uncommented(text))
        guard body.first == "[", body.last == "]" else { return nil }
        let inner = body.dropFirst().dropLast()
        if trimmed(inner).isEmpty { return .list([]) }
        var items: [Raw] = []
        var rest = inner
        while true {
            let start = rest.drop { $0 == " " || $0 == "\t" }
            if start.first == "\"" || start.first == "'" {
                guard let (value, after) = quoted(start) else { return nil }
                items.append(.scalar(value, quoted: true))
                let tail = after.drop { $0 == " " || $0 == "\t" }
                if tail.isEmpty { return .list(items) }
                guard tail.first == "," else { return nil }
                rest = tail.dropFirst()
                continue
            }
            let item = start.prefix { $0 != "," }
            if item.contains(where: { "[]{}".contains($0) }) { return nil }
            items.append(.scalar(String(trimmed(item)), quoted: false))
            guard item.endIndex < start.endIndex else { return .list(items) }
            rest = start[start.index(after: item.endIndex)...]
        }
    }

    /// The front matter's keys and raw values, in order, or nil when it is not YAML this can read,
    /// including a key given twice, which js-yaml refuses.
    static func entries(_ lines: [Substring]) -> [(String, Raw)]? {
        var found: [(String, Raw)] = []
        var keys = Set<String>()
        var at = 0
        func children(from start: Int) -> Int {
            var end = start
            while end < lines.count, isBlankOrComment(lines[end]) || indentOf(lines[end]) > 0 || lines[end].hasPrefix("- ") || lines[end] == "-" { end += 1 }
            return end
        }
        while at < lines.count {
            let line = lines[at]
            if isBlankOrComment(line) {
                at += 1
                continue
            }
            guard indentOf(line) == 0 else { return nil }
            let key: String
            var rest: Substring
            if line.first == "\"" || line.first == "'" {
                guard let (name, after) = quoted(line), after.first == ":" else { return nil }
                key = name
                rest = after.dropFirst()
            } else {
                guard let colon = line.firstIndex(of: ":") else { return nil }
                let after = line[line.index(after: colon)...]
                guard after.isEmpty || after.first == " " || after.first == "\t" else { return nil }
                key = String(trimmed(line[..<colon]))
                rest = after
            }
            guard keys.insert(key).inserted else { return nil }
            rest = rest.drop { $0 == " " || $0 == "\t" }
            at += 1
            let raw: Raw
            if rest.isEmpty || rest.first == "#" {
                let end = children(from: at)
                let block = lines[at..<end].filter { !isBlankOrComment($0) }
                if block.isEmpty {
                    raw = .none
                } else if block.allSatisfy({ trimmed($0).hasPrefix("- ") || trimmed($0) == "-" }), Set(block.map(indentOf)).count == 1 {
                    var items: [Raw] = []
                    for item in block {
                        let value = trimmed(item).dropFirst()
                        let inner = trimmed(value)
                        if inner.first == "[" || inner.first == "{" || inner.hasPrefix("- ") { return nil }
                        if !(inner.first == "\"" || inner.first == "'"), uncommented(inner).contains(": ") || uncommented(inner).hasSuffix(":") {
                            items.append(.none)
                            continue
                        }
                        guard let one = scalar(value) else { return nil }
                        items.append(one)
                    }
                    raw = .list(items)
                } else if block.allSatisfy({ indentOf($0) > 0 }) {
                    raw = .none
                } else {
                    return nil
                }
                at = end
            } else if rest.first == "|" || rest.first == ">" {
                let header = trimmed(uncommented(rest))
                guard header.count == 1 || (header.count == 2 && "+-".contains(header.last ?? " ")) else { return nil }
                var end = at
                while end < lines.count, lines[end].allSatisfy({ $0 == " " || $0 == "\t" }) || indentOf(lines[end]) > 0 { end += 1 }
                let body = lines[at..<end]
                let indent = body.first(where: { !$0.allSatisfy { $0 == " " } }).map(indentOf) ?? 0
                var content = body.map { $0.count >= indent ? String($0.dropFirst(indent)) : "" }
                while content.last == "" { content.removeLast() }
                let joined = rest.first == "|" ? content.joined(separator: "\n") : content.split(separator: "", omittingEmptySubsequences: false).map { $0.joined(separator: " ") }.joined(separator: "\n")
                raw = .scalar(content.isEmpty ? "" : header.last == "-" ? joined : joined + "\n", quoted: true)
                at = end
            } else if rest.first == "[" {
                guard let list = flowList(rest) else { return nil }
                raw = list
            } else if rest.first == "{" {
                guard trimmed(uncommented(rest)).last == "}" else { return nil }
                raw = .none
            } else if rest.first == "\"" || rest.first == "'" {
                var text = rest
                var joined: (String, rest: Substring)? = quoted(text)
                // A quoted scalar may run on over lines, which fold into one with spaces.
                while joined == nil, at < lines.count {
                    text = Substring(String(text) + " " + String(trimmed(lines[at])))
                    at += 1
                    joined = quoted(text)
                }
                guard let (value, after) = joined, isBlankOrComment(after) else { return nil }
                raw = .scalar(value, quoted: true)
            } else {
                guard var one = scalar(rest) else { return nil }
                // A plain scalar runs on over indented lines, joined with spaces.
                while at < lines.count, indentOf(lines[at]) > 0, !isBlankOrComment(lines[at]), case .scalar(let text, false) = one {
                    one = .scalar(text + " " + String(trimmed(uncommented(lines[at]))), quoted: false)
                    at += 1
                }
                raw = one
            }
            found.append((key, raw))
        }
        return found
    }
}
