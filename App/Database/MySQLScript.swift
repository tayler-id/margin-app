import Foundation

/// A MySQL block as the mysql client reads one: statements end at `;` outside quotes, backticks and
/// comments, and a `DELIMITER` line changes what ends them, so a procedure's body can hold `;`.
enum MySQLScript {
    private static let space: Set<UInt8> = [0x20, 0x09, 0x0A, 0x0D, 0x0B, 0x0C]

    static func statements(_ sql: String) -> [String] {
        let bytes = Array(sql.utf8)
        var found: [String] = []
        var delimiter = Array(";".utf8)
        var start = 0
        var at = 0
        func take(upTo end: Int) {
            let text = String(decoding: bytes[start..<end], as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty, !onlyComments(text) { found.append(text) }
        }
        while at < bytes.count {
            if lineStarts(bytes, at), onlyComments(String(decoding: bytes[start..<at], as: UTF8.self)), let (next, chosen) = delimiterLine(bytes, at) {
                delimiter = chosen
                at = next
                start = next
                continue
            }
            let byte = bytes[at]
            if byte == UInt8(ascii: "'") || byte == UInt8(ascii: "\"") || byte == UInt8(ascii: "`") {
                at = quoteEnd(bytes, from: at)
            } else if let end = commentEnd(bytes, at) {
                at = end
            } else if bytes[at...].starts(with: delimiter) {
                take(upTo: at)
                at += delimiter.count
                start = at
            } else {
                at += 1
            }
        }
        take(upTo: bytes.count)
        return found
    }

    private static func lineStarts(_ bytes: [UInt8], _ at: Int) -> Bool {
        var back = at
        while back > 0, bytes[back - 1] == 0x20 || bytes[back - 1] == 0x09 { back -= 1 }
        return back == 0 || bytes[back - 1] == 0x0A
    }

    /// `DELIMITER //` from the line's start, and where the next line begins.
    private static func delimiterLine(_ bytes: [UInt8], _ at: Int) -> (next: Int, delimiter: [UInt8])? {
        var index = at
        while index < bytes.count, bytes[index] == 0x20 || bytes[index] == 0x09 { index += 1 }
        let word = Array("delimiter".utf8)
        guard bytes.count - index > word.count, zip(bytes[index..<(index + word.count)], word).allSatisfy({ $0 | 0x20 == $1 }) else { return nil }
        index += word.count
        guard bytes[index] == 0x20 || bytes[index] == 0x09 else { return nil }
        while index < bytes.count, bytes[index] == 0x20 || bytes[index] == 0x09 { index += 1 }
        var end = index
        while end < bytes.count, !space.contains(bytes[end]) { end += 1 }
        guard end > index else { return nil }
        var next = end
        while next < bytes.count, bytes[next] != 0x0A { next += 1 }
        return (min(next + 1, bytes.count), Array(bytes[index..<end]))
    }

    /// Past a quoted string or name. A backslash escapes the next byte in a string, and a doubled
    /// quote stands for one. An unclosed one runs to the end.
    private static func quoteEnd(_ bytes: [UInt8], from at: Int) -> Int {
        let quote = bytes[at]
        var index = at + 1
        while index < bytes.count {
            if bytes[index] == UInt8(ascii: "\\"), quote != UInt8(ascii: "`") {
                index += 2
            } else if bytes[index] == quote {
                if index + 1 < bytes.count, bytes[index + 1] == quote {
                    index += 2
                } else {
                    return index + 1
                }
            } else {
                index += 1
            }
        }
        return bytes.count
    }

    /// Past a `#` or `-- ` comment to the line's end, or a `/* */` comment, or nil for none here.
    private static func commentEnd(_ bytes: [UInt8], _ at: Int) -> Int? {
        let byte = bytes[at]
        let next = at + 1 < bytes.count ? bytes[at + 1] : 0
        let dashes = byte == UInt8(ascii: "-") && next == UInt8(ascii: "-") && (at + 2 >= bytes.count || space.contains(bytes[at + 2]) || bytes[at + 2] < 0x20)
        if byte == UInt8(ascii: "#") || dashes {
            var index = at
            while index < bytes.count, bytes[index] != 0x0A { index += 1 }
            return index
        }
        guard byte == UInt8(ascii: "/"), next == UInt8(ascii: "*") else { return nil }
        var index = at + 2
        while index + 1 < bytes.count, !(bytes[index] == UInt8(ascii: "*") && bytes[index + 1] == UInt8(ascii: "/")) { index += 1 }
        return min(index + 2, bytes.count)
    }

    private static func onlyComments(_ text: String) -> Bool {
        let bytes = Array(text.utf8)
        var at = 0
        while at < bytes.count {
            if space.contains(bytes[at]) {
                at += 1
            } else if let end = commentEnd(bytes, at), !executable(bytes, at) {
                at = end
            } else {
                return false
            }
        }
        return true
    }

    /// `/*!` and MariaDB's `/*M!` hold code the server runs, though they look like comments.
    private static func executable(_ bytes: [UInt8], _ at: Int) -> Bool {
        bytes[at...].starts(with: Array("/*!".utf8)) || bytes[at...].starts(with: Array("/*M!".utf8))
    }

    /// Why a read-only run refuses a statement, or nil to run it. These run stored code that can
    /// end the read-only transaction and write, so the server's own hold cannot stop them.
    static func refusal(_ statement: String) -> String? {
        let bytes = Array(statement.utf8)
        var words: [String] = []
        var at = 0
        while at < bytes.count {
            if bytes[at] == UInt8(ascii: "'") || bytes[at] == UInt8(ascii: "\"") || bytes[at] == UInt8(ascii: "`") {
                at = quoteEnd(bytes, from: at)
                words.append("")
            } else if commentEnd(bytes, at) != nil, executable(bytes, at) {
                return "MySQL runs the code in a /*! */ comment, so a read-only run leaves it out. Run it from a connection that allows writes."
            } else if let end = commentEnd(bytes, at) {
                at = end
            } else if (bytes[at] | 0x20) >= UInt8(ascii: "a"), (bytes[at] | 0x20) <= UInt8(ascii: "z") {
                var end = at
                while end < bytes.count, (bytes[end] | 0x20) >= UInt8(ascii: "a"), (bytes[end] | 0x20) <= UInt8(ascii: "z") { end += 1 }
                words.append(String(decoding: bytes[at..<end], as: UTF8.self).uppercased())
                at = end
            } else {
                if !space.contains(bytes[at]) { words.append("") }
                at += 1
            }
        }
        let first = words.first ?? ""
        let second = words.dropFirst().first ?? ""
        if first == "CALL" || first == "EXECUTE" || (first == "BEGIN" && second == "NOT") {
            return "A read-only run does not call stored procedures, which can end the read-only transaction and write. Run it from a connection that allows writes."
        }
        // A read-only transaction stops writes to tables, not to the server's files.
        if zip(words, words.dropFirst()).contains(where: { $0 == "INTO" && ($1 == "OUTFILE" || $1 == "DUMPFILE") }) {
            return "A read-only run does not write files on the server, which INTO OUTFILE and INTO DUMPFILE do. Run it from a connection that allows writes."
        }
        return nil
    }
}
