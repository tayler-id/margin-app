import Foundation

/// Splits a block into PostgreSQL statements. The extended protocol takes one statement for each
/// Parse, so a read-only run can check its transaction between them. A wrong split costs a syntax
/// error, never a write, since the server refuses a Parse that holds two statements.
enum PostgresScript {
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

    static func statements(_ sql: String) -> [String] {
        let bytes = Array(sql.utf8)
        var found: [String] = []
        var start = 0
        var content = false
        var at = 0

        func close(_ end: Int) {
            if content {
                let text = String(decoding: bytes[start..<end], as: UTF8.self)
                found.append(text.trimmingCharacters(in: .whitespacesAndNewlines))
            }
            start = end + 1
            content = false
        }

        while at < bytes.count {
            let byte = bytes[at]
            let next = at + 1 < bytes.count ? bytes[at + 1] : 0
            switch byte {
            case UInt8(ascii: "-") where next == UInt8(ascii: "-"):
                while at < bytes.count, bytes[at] != UInt8(ascii: "\n") { at += 1 }
            case UInt8(ascii: "/") where next == UInt8(ascii: "*"):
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
                continue
            case UInt8(ascii: "'"):
                content = true
                // E'...' alone reads backslash escapes, and only when the E starts a word.
                let escapes = at > 0 && (bytes[at - 1] | 0x20) == UInt8(ascii: "e") && (at < 2 || !isWordByte(bytes[at - 2]))
                at += 1
                while at < bytes.count {
                    if escapes, bytes[at] == UInt8(ascii: "\\") {
                        at += 2
                    } else if bytes[at] == UInt8(ascii: "'") {
                        // A doubled quote keeps an E-string's escapes going, where a close and reopen would not.
                        if at + 1 < bytes.count, bytes[at + 1] == UInt8(ascii: "'") { at += 2 } else { break }
                    } else {
                        at += 1
                    }
                }
            case UInt8(ascii: "\""):
                // A doubled quote in a name closes and reopens it, which splits the same way.
                content = true
                at += 1
                while at < bytes.count, bytes[at] != UInt8(ascii: "\"") { at += 1 }
            case UInt8(ascii: "$"):
                content = true
                if let tag = dollarTag(bytes, at: at) {
                    at = tag.endIndex
                    while at < bytes.count, !bytes[at...].starts(with: tag) { at += 1 }
                    at += tag.count - 1
                }
            case UInt8(ascii: ";"):
                close(at)
            default:
                if !isSpace(byte) { content = true }
            }
            at += 1
        }
        close(bytes.count)
        return found
    }
}
