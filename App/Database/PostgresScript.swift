import Foundation

/// Splits a block into PostgreSQL statements. The extended protocol takes one statement for each
/// Parse, so a read-only run can check its transaction between them. A wrong split costs a syntax
/// error, never a write, since the server refuses a Parse that holds two statements.
enum PostgresScript {
    private enum Kind: Equatable {
        case word(String)
        case name(String)
        case string
        case mark(UInt8)
    }

    private struct Token {
        let kind: Kind
        let range: Range<Int>
    }

    private static func isWordByte(_ byte: UInt8) -> Bool {
        switch byte {
        case UInt8(ascii: "a")...UInt8(ascii: "z"), UInt8(ascii: "A")...UInt8(ascii: "Z"), UInt8(ascii: "0")...UInt8(ascii: "9"), UInt8(ascii: "_"), UInt8(ascii: "$"), 0x80...: true
        default: false
        }
    }

    private static func isSpace(_ byte: UInt8) -> Bool {
        byte == 0x20 || (0x09...0x0D).contains(byte)
    }

    /// The tag of a dollar quote opening at `at`, with both dollars, or nil when this `$` opens none.
    private static func dollarTag(_ bytes: [UInt8], at: Int) -> ArraySlice<UInt8>? {
        if at > 0, isWordByte(bytes[at - 1]) { return nil }
        var end = at + 1
        while end < bytes.count, bytes[end] != UInt8(ascii: "$") {
            guard isWordByte(bytes[end]) else { return nil }
            end += 1
        }
        return end < bytes.count ? bytes[at...end] : nil
    }

    /// The end of a string opening at `at`. E'...' alone reads backslash escapes.
    private static func stringEnd(_ bytes: [UInt8], from at: Int, escapes: Bool) -> Int {
        var at = at + 1
        while at < bytes.count {
            if escapes, bytes[at] == UInt8(ascii: "\\") {
                at += 2
            } else if bytes[at] == UInt8(ascii: "'") {
                // A doubled quote keeps an E-string's escapes going, where a close and reopen would not.
                if at + 1 < bytes.count, bytes[at + 1] == UInt8(ascii: "'") { at += 2 } else { return at + 1 }
            } else {
                at += 1
            }
        }
        return bytes.count
    }

    /// Words, quoted names, strings and marks, with comments and spaces left out.
    private static func tokens(_ bytes: [UInt8]) -> [Token] {
        var found: [Token] = []
        var at = 0
        while at < bytes.count {
            let byte = bytes[at]
            let next = at + 1 < bytes.count ? bytes[at + 1] : 0
            let start = at
            if isSpace(byte) {
                at += 1
            } else if byte == UInt8(ascii: "-"), next == UInt8(ascii: "-") {
                while at < bytes.count, bytes[at] != UInt8(ascii: "\n") { at += 1 }
            } else if byte == UInt8(ascii: "/"), next == UInt8(ascii: "*") {
                var depth = 0
                while at < bytes.count {
                    if bytes[at] == UInt8(ascii: "/"), at + 1 < bytes.count, bytes[at + 1] == UInt8(ascii: "*") {
                        depth += 1
                        at += 2
                    } else if bytes[at] == UInt8(ascii: "*"), at + 1 < bytes.count, bytes[at + 1] == UInt8(ascii: "/") {
                        depth -= 1
                        at += 2
                        if depth == 0 { break }
                    } else {
                        at += 1
                    }
                }
            } else if byte == UInt8(ascii: "'") {
                at = stringEnd(bytes, from: at, escapes: false)
                found.append(Token(kind: .string, range: start..<at))
            } else if (byte | 0x20) == UInt8(ascii: "e"), next == UInt8(ascii: "'") {
                at = stringEnd(bytes, from: at + 1, escapes: true)
                found.append(Token(kind: .string, range: start..<at))
            } else if byte == UInt8(ascii: "\"") {
                // A doubled quote in a name closes and reopens it, which splits the same way.
                at += 1
                while at < bytes.count, bytes[at] != UInt8(ascii: "\"") { at += 1 }
                let name = String(decoding: bytes[(start + 1)..<at], as: UTF8.self)
                at = min(at + 1, bytes.count)
                found.append(Token(kind: .name(name), range: start..<at))
            } else if byte == UInt8(ascii: "$"), let tag = dollarTag(bytes, at: at) {
                at = tag.endIndex
                while at < bytes.count, !bytes[at...].starts(with: tag) { at += 1 }
                at = min(at + tag.count, bytes.count)
                found.append(Token(kind: .string, range: start..<at))
            } else if isWordByte(byte) {
                while at < bytes.count, isWordByte(bytes[at]) { at += 1 }
                found.append(Token(kind: .word(String(decoding: bytes[start..<at], as: UTF8.self).uppercased()), range: start..<at))
            } else {
                at += 1
                found.append(Token(kind: .mark(byte), range: start..<at))
            }
        }
        return found
    }

    static func statements(_ sql: String) -> [String] {
        let bytes = Array(sql.utf8)
        var found: [String] = []
        var start = 0
        var content = false

        func close(_ end: Int) {
            if content {
                let text = String(decoding: bytes[start..<end], as: UTF8.self)
                found.append(text.trimmingCharacters(in: .whitespacesAndNewlines))
            }
            start = end + 1
            content = false
        }

        for token in tokens(bytes) {
            if token.kind == .mark(UInt8(ascii: ";")) { close(token.range.lowerBound) } else { content = true }
        }
        close(bytes.count)
        return found
    }

    /// Why a read-only run refuses a statement, or nil to run it. A read-only transaction stops
    /// writes to the database but not to the server's files, which COPY TO, lo_export and the code
    /// in a DO block can write.
    static func refusal(_ statement: String) -> String? {
        let found = tokens(Array(statement.utf8))
        if found.contains(where: { $0.kind == .word("LO_EXPORT") || $0.kind == .name("lo_export") }) || found.first?.kind == .word("DO") {
            return "A read-only run does not run DO blocks or lo_export, which can write files on the server. Run it from a connection that allows writes."
        }
        guard found.first?.kind == .word("COPY") else { return nil }
        var depth = 0
        var outer: [Kind] = []
        for token in found {
            switch token.kind {
            case .mark(UInt8(ascii: "(")): depth += 1
            case .mark(UInt8(ascii: ")")): depth = max(0, depth - 1)
            default: if depth == 0 { outer.append(token.kind) }
            }
        }
        // COPY TO STDOUT sends the rows to Margin. Anything else after TO is a file or a program.
        let writes = outer.indices.contains { at in
            outer[at] == .word("PROGRAM") || (outer[at] == .word("TO") && (at + 1 == outer.count || outer[at + 1] != .word("STDOUT")))
        }
        return writes ? "A read-only run does not write files or run programs on the server, which COPY TO a file or a program does. Run it from a connection that allows writes." : nil
    }
}
