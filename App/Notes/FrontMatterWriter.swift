import Foundation

/// Native's copy of web/src/bases/front-matter-writer.ts, for edits across many notes (M28.9). Both
/// read web/src/bases/writer-fixtures.json, so they write the same bytes. It works on UTF-8 bytes,
/// since every mark YAML front matter uses is ASCII, and only the one key's bytes change.
enum FrontMatterWriter {
    private struct Line {
        let from: Int
        /// Where the line's text ends, before any `\r\n` or `\n`.
        let end: Int
        /// Where the next line starts.
        let next: Int
    }

    private struct Front {
        let newline: [UInt8]
        let lines: [Line]
        /// Where the closing `---` line starts.
        let close: Int
    }

    private enum Found {
        case none, toml, yaml(Front)
    }

    private static let tab = UInt8(ascii: "\t")
    private static let space = UInt8(ascii: " ")
    private static let newline = UInt8(ascii: "\n")
    private static let carriage = UInt8(ascii: "\r")

    private static func blank(_ byte: UInt8) -> Bool { byte == space || byte == tab }

    private static func frontOf(_ bytes: [UInt8]) -> Found {
        guard bytes.count >= 3 else { return .none }
        let mark = Array(bytes[0..<3])
        guard mark == Array("---".utf8) || mark == Array("+++".utf8) else { return .none }
        var at = 3
        while at < bytes.count, blank(bytes[at]) { at += 1 }
        let newline: [UInt8]
        if at < bytes.count, bytes[at] == Self.newline {
            newline = [Self.newline]
        } else if at + 1 < bytes.count, bytes[at] == carriage, bytes[at + 1] == Self.newline {
            newline = [carriage, Self.newline]
        } else {
            return .none
        }
        at += newline.count
        var lines: [Line] = []
        while at <= bytes.count {
            let found = bytes[at...].firstIndex(of: Self.newline)
            let next = found.map { $0 + 1 } ?? bytes.count
            let end = found.map { $0 > at && bytes[$0 - 1] == carriage ? $0 - 1 : $0 } ?? bytes.count
            let line = bytes[at..<end]
            if line.starts(with: mark), line.dropFirst(3).allSatisfy(blank) {
                return mark == Array("+++".utf8) ? .toml : .yaml(Front(newline: newline, lines: lines, close: at))
            }
            lines.append(Line(from: at, end: end, next: next))
            guard found != nil else { break }
            at = next
        }
        return .none
    }

    /// JavaScript's String.prototype.trim treats these as space.
    private static let jsSpace: Set<Unicode.Scalar> = Set("\u{9}\u{A}\u{B}\u{C}\u{D}\u{20}\u{A0}\u{1680}\u{2000}\u{2001}\u{2002}\u{2003}\u{2004}\u{2005}\u{2006}\u{2007}\u{2008}\u{2009}\u{200A}\u{2028}\u{2029}\u{202F}\u{205F}\u{3000}\u{FEFF}".unicodeScalars)

    private static func trimsToNothing(_ bytes: ArraySlice<UInt8>) -> Bool {
        String(decoding: bytes, as: UTF8.self).unicodeScalars.allSatisfy { jsSpace.contains($0) }
    }

    /// The key a top-level line names, and how many bytes reach past its colon, or nil for any other line.
    private static func keyOf(_ line: ArraySlice<UInt8>) -> (key: String, colon: Int, name: Int)? {
        guard let first = line.first, !blank(first), first != UInt8(ascii: "#"), first != UInt8(ascii: "-"), !trimsToNothing(line) else { return nil }
        let start = line.startIndex
        if first == UInt8(ascii: "\"") || first == UInt8(ascii: "'") {
            guard let close = quoteEnd(line, from: start) else { return nil }
            var at = close
            while at < line.endIndex, blank(line[at]) { at += 1 }
            guard at < line.endIndex, line[at] == UInt8(ascii: ":") else { return nil }
            let raw = line[start..<close]
            let key: String
            if first == UInt8(ascii: "\"") {
                guard let read = try? JSONSerialization.jsonObject(with: Data(raw), options: .fragmentsAllowed) as? String else { return nil }
                key = read
            } else {
                key = String(decoding: raw.dropFirst().dropLast(), as: UTF8.self).replacingOccurrences(of: "''", with: "'")
            }
            return (key, at + 1 - start, close - start)
        }
        guard let stop = line.firstIndex(where: { $0 == UInt8(ascii: ":") || $0 == UInt8(ascii: "#") }), line[stop] == UInt8(ascii: ":") else { return nil }
        guard stop + 1 == line.endIndex || blank(line[stop + 1]) else { return nil }
        var name = stop
        while name > start, blank(line[name - 1]) { name -= 1 }
        return (String(decoding: line[start..<name], as: UTF8.self), stop + 1 - start, name - start)
    }

    /// Past a quoted string at `from`, or nil when it never closes. Double quotes take backslash
    /// escapes and single quotes a doubled quote, as YAML reads them.
    private static func quoteEnd(_ bytes: ArraySlice<UInt8>, from: Int) -> Int? {
        let quote = bytes[from]
        var at = from + 1
        while at < bytes.endIndex {
            if quote == UInt8(ascii: "\""), bytes[at] == UInt8(ascii: "\\") {
                at += 2
            } else if bytes[at] == quote {
                if quote == UInt8(ascii: "'"), at + 1 < bytes.endIndex, bytes[at + 1] == quote {
                    at += 2
                } else {
                    return at + 1
                }
            } else {
                at += 1
            }
        }
        return nil
    }

    private struct Place {
        let line: Line
        let last: Line
        let children: [Line]
        let colon: Int
        let start: Int
        let value: ArraySlice<UInt8>
        /// Where the key's own name ends on its line.
        let name: Int
    }

    private static func locate(_ bytes: [UInt8], _ front: Front, _ key: String) -> Place? {
        guard let index = front.lines.firstIndex(where: { keyOf(bytes[$0.from..<$0.end])?.key == key }) else { return nil }
        let line = front.lines[index]
        guard let found = keyOf(bytes[line.from..<line.end]) else { return nil }
        var last = index
        while last + 1 < front.lines.count {
            let below = bytes[front.lines[last + 1].from..<front.lines[last + 1].end]
            if below.first.map(blank) == true || below.starts(with: Array("- ".utf8)) || Array(below) == [UInt8(ascii: "-")] || trimsToNothing(below) {
                last += 1
            } else {
                break
            }
        }
        while last > index, trimsToNothing(bytes[front.lines[last].from..<front.lines[last].end]) { last -= 1 }
        let colon = line.from + found.colon
        var start = colon
        while start < line.end, blank(bytes[start]) { start += 1 }
        return Place(line: line, last: front.lines[last], children: Array(front.lines[(index + 1)..<(last + 1)]), colon: colon, start: start, value: bytes[start..<line.end], name: line.from + found.name)
    }

    private static func edited(_ bytes: [UInt8], from: Int, to: Int, insert: String) -> String {
        String(decoding: bytes[..<from] + Array(insert.utf8) + bytes[to...], as: UTF8.self)
    }

    /// Sets one key, as setProperty does on the page. Nil for TOML front matter, which is left to the source.
    static func set(_ text: String, key: String, value: PropertyValue) -> String? {
        let bytes = Array(text.utf8)
        switch frontOf(bytes) {
        case .toml:
            return nil
        case .none:
            let firstLine = bytes.firstIndex(of: newline).map { bytes[...$0] } ?? []
            let mark = firstLine.count >= 2 && firstLine[firstLine.endIndex - 2] == carriage ? "\r\n" : "\n"
            return "---\(mark)\(keyText(key)): \(scalar(value))\(mark)---\(mark)" + text
        case .yaml(let front):
            let newline = String(decoding: front.newline, as: UTF8.self)
            guard let place = locate(bytes, front, key) else {
                return edited(bytes, from: front.close, to: front.close, insert: "\(keyText(key)): \(scalar(value))\(newline)")
            }
            let written = place.value
            let listLines = place.children.filter { !trimsToNothing(bytes[$0.from..<$0.end]) }
            let blockList = written.isEmpty && !listLines.isEmpty && listLines.allSatisfy { line in
                let content = bytes[line.from..<line.end].drop(while: blank)
                return content.starts(with: Array("- ".utf8)) || Array(content) == [UInt8(ascii: "-")]
            }
            if blockList, case .list(let items) = value {
                let first = bytes[listLines[0].from..<listLines[0].end]
                let indent = String(decoding: first.prefix(while: blank), as: UTF8.self)
                return edited(bytes, from: place.colon, to: place.last.end, insert: items.map { "\(newline)\(indent)- \(scalar($0))" }.joined())
            }
            let block = written.first == UInt8(ascii: "|") || written.first == UInt8(ascii: ">")
            if written.isEmpty || written.first == UInt8(ascii: "#") || block {
                if block { return edited(bytes, from: place.start, to: place.last.end, insert: scalar(value)) }
                let to = !place.children.isEmpty ? place.last.end : written.isEmpty ? place.line.end : place.start
                let gap = written.first == UInt8(ascii: "#") && place.children.isEmpty ? " " : ""
                return edited(bytes, from: place.colon, to: to, insert: " \(scalar(value))\(gap)")
            }
            // A value that runs onto the lines under its key is one value, so it goes whole.
            if !place.children.isEmpty { return edited(bytes, from: place.start, to: place.last.end, insert: scalar(value)) }
            return edited(bytes, from: place.start, to: place.start + valueLength(written), insert: scalar(value))
        }
    }

    /// How many bytes of `written` its value holds, leaving any comment after it.
    private static func valueLength(_ written: ArraySlice<UInt8>) -> Int {
        let start = written.startIndex
        switch written.first {
        case UInt8(ascii: "["), UInt8(ascii: "{"):
            return flowEnd(written) - start
        case UInt8(ascii: "\""), UInt8(ascii: "'"):
            return (quoteEnd(written, from: start) ?? written.endIndex) - start
        default:
            var end = written.endIndex
            var at = start
            while at < written.endIndex {
                if blank(written[at]) {
                    var run = at
                    while run < written.endIndex, blank(written[run]) { run += 1 }
                    if run < written.endIndex, written[run] == UInt8(ascii: "#") {
                        end = at
                        break
                    }
                    at = run
                } else {
                    at += 1
                }
            }
            while end > start, blank(written[end - 1]) { end -= 1 }
            return end - start
        }
    }

    /// Past the bracket that closes the flow list or map `written` starts with, so a comment after it
    /// stays. A quote opens a quoted string only where an item or a map value starts, so the ' in
    /// [it's] is text.
    private static func flowEnd(_ written: ArraySlice<UInt8>) -> Int {
        var depth = 0
        var itemStart = true
        var at = written.startIndex
        while at < written.endIndex {
            let byte = written[at]
            if (byte == UInt8(ascii: "\"") || byte == UInt8(ascii: "'")) && itemStart {
                guard let end = quoteEnd(written, from: at) else { return written.endIndex }
                at = end
                itemStart = false
                continue
            }
            if byte == UInt8(ascii: "[") || byte == UInt8(ascii: "{") {
                depth += 1
                itemStart = true
            } else if byte == UInt8(ascii: "]") || byte == UInt8(ascii: "}") {
                depth -= 1
                if depth == 0 { return at + 1 }
                itemStart = false
            } else if byte == UInt8(ascii: ",") || (byte == UInt8(ascii: ":") && at + 1 < written.endIndex && blank(written[at + 1])) {
                itemStart = true
            } else if !blank(byte) {
                itemStart = false
            }
            at += 1
        }
        return written.endIndex
    }

    /// Takes one key's lines out, as removeProperty does on the page. Nil when there is no such key.
    static func remove(_ text: String, key: String) -> String? {
        let bytes = Array(text.utf8)
        guard case .yaml(let front) = frontOf(bytes), let place = locate(bytes, front, key) else { return nil }
        return edited(bytes, from: place.line.from, to: place.last.next, insert: "")
    }

    /// Gives a key a new name and leaves its value's bytes as they are. Nil when the note lacks the
    /// key, already has the new one, or keeps its front matter in TOML.
    static func rename(_ text: String, from: String, to: String) -> String? {
        let bytes = Array(text.utf8)
        guard case .yaml(let front) = frontOf(bytes), locate(bytes, front, to) == nil, let place = locate(bytes, front, from) else { return nil }
        return edited(bytes, from: place.line.from, to: place.name, insert: keyText(to))
    }

    // MARK: Writing values, as the page writes them

    private static let plainKey = try? NSRegularExpression(pattern: "^[A-Za-z0-9_][A-Za-z0-9_-]*$")
    private static let unsafeStart = try? NSRegularExpression(pattern: "^[-?:,\\[\\]{}#&*!|>'\"%@`]")
    private static let unsafeInside = try? NSRegularExpression(pattern: "[,\\[\\]{}\\n]|: |:\\z| #")
    private static let controls = try? NSRegularExpression(pattern: "[\\x{0}-\\x{8}\\x{a}-\\x{1f}\\x{7f}-\\x{9f}]")
    private static let special = try? NSRegularExpression(pattern: "^(?:~|null|Null|NULL|true|True|TRUE|false|False|FALSE|[-+]?[0-9]+|0o[0-7]+|0x[0-9a-fA-F]+|[-+]?(?:\\.[0-9]+|[0-9]+(?:\\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?|[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN))\\z")

    private static func matches(_ pattern: NSRegularExpression?, _ text: String) -> Bool {
        pattern?.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
    }

    private static func keyText(_ key: String) -> String {
        matches(plainKey, key) ? key : doubleQuoted(key)
    }

    /// Text YAML reads back as the same text when written bare.
    private static func bare(_ text: String) -> Bool {
        guard let first = text.unicodeScalars.first, let last = text.unicodeScalars.last, !jsSpace.contains(first), !jsSpace.contains(last) else { return false }
        return !matches(unsafeStart, text) && !matches(unsafeInside, text) && !matches(controls, text) && !matches(special, text)
    }

    /// JSON.stringify's quoting, which YAML's double quotes read, with the C1 controls escaped too.
    static func doubleQuoted(_ text: String) -> String {
        var out = "\""
        for scalar in text.unicodeScalars {
            switch scalar {
            case "\"": out += "\\\""
            case "\\": out += "\\\\"
            case "\u{8}": out += "\\b"
            case "\u{C}": out += "\\f"
            case "\n": out += "\\n"
            case "\r": out += "\\r"
            case "\t": out += "\\t"
            case "\u{0}"..."\u{1F}", "\u{7F}"..."\u{9F}": out += String(format: "\\u%04x", scalar.value)
            default: out.unicodeScalars.append(scalar)
            }
        }
        return out + "\""
    }

    static func scalar(_ value: PropertyValue) -> String {
        switch value {
        case .text(let text): bare(text) ? text : doubleQuoted(text)
        case .number(let number): javaScriptNumber(number)
        case .bool(let flag): flag ? "true" : "false"
        case .date(let date): date
        case .list(let items): "[" + items.map(scalar).joined(separator: ", ") + "]"
        }
    }

    /// A number as JavaScript's String(number) writes it, from the same shortest digits.
    static func javaScriptNumber(_ number: Double) -> String {
        guard number.isFinite else { return number.isNaN ? "NaN" : number < 0 ? "-Infinity" : "Infinity" }
        if number == 0 { return "0" }
        let sign = number < 0 ? "-" : ""
        // Swift's description gives the shortest round-trip digits, as JavaScript's does, in its own layout.
        let described = "\(abs(number))"
        let parts = described.lowercased().split(separator: "e", maxSplits: 1)
        let mantissa = String(parts[0])
        var exponent = parts.count > 1 ? Int(parts[1]) ?? 0 : 0
        let pieces = mantissa.split(separator: ".", maxSplits: 1)
        let whole = String(pieces[0])
        let fraction = pieces.count > 1 ? String(pieces[1]) : ""
        var digits = whole + fraction
        exponent += whole.count
        let leading = digits.prefix { $0 == "0" }.count
        digits.removeFirst(leading)
        exponent -= leading
        while digits.hasSuffix("0") { digits.removeLast() }
        // The value is 0.digits times ten to the exponent, as ECMAScript's Number::toString states it.
        let k = digits.count
        let n = exponent
        let body: String
        if k <= n, n <= 21 {
            body = digits + String(repeating: "0", count: n - k)
        } else if 0 < n, n <= 21 {
            body = String(digits.prefix(n)) + "." + String(digits.dropFirst(n))
        } else if -6 < n, n <= 0 {
            body = "0." + String(repeating: "0", count: -n) + digits
        } else {
            let power = n - 1
            let head = k == 1 ? digits : String(digits.prefix(1)) + "." + String(digits.dropFirst())
            body = head + "e" + (power < 0 ? "-" : "+") + String(abs(power))
        }
        return sign + body
    }
}
