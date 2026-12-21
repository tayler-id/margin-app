import CryptoKit
import Foundation

/// Turns the exact bytes of a note into editor text plus the shape needed to write them back.
enum TextCodec {
    struct Decoded: Equatable, Sendable {
        var text: String
        var shape: TextShape
        var readOnlyReason: String?
    }

    static let undecodable = "Margin can only edit UTF-8 and UTF-16 files, so this one is open read-only."

    static func decode(_ data: Data) -> Decoded {
        let bytes = [UInt8](data)
        var encoding = TextEncoding.utf8
        var hasBOM = false
        let decoded: String?
        if bytes.starts(with: [0xEF, 0xBB, 0xBF]) {
            hasBOM = true
            decoded = String(validating: bytes.dropFirst(3), as: UTF8.self)
        } else if bytes.starts(with: [0xFF, 0xFE]) {
            (encoding, hasBOM) = (.utf16LittleEndian, true)
            decoded = utf16(bytes.dropFirst(2), bigEndian: false)
        } else if bytes.starts(with: [0xFE, 0xFF]) {
            (encoding, hasBOM) = (.utf16BigEndian, true)
            decoded = utf16(bytes.dropFirst(2), bigEndian: true)
        } else {
            decoded = String(validating: bytes, as: UTF8.self)
        }
        // UTF-16 without a BOM is valid UTF-8 full of NULs, and saving it as UTF-8 would break it.
        let strict = decoded?.unicodeScalars.contains("\u{0}") == true ? nil : decoded
        let raw = strict ?? String(decoding: bytes, as: UTF8.self)
        let last = raw.unicodeScalars.last
        let shape = TextShape(encoding: encoding, hasBOM: hasBOM, lineEnding: majorityEnding(raw), endsWithNewline: last == "\n" || last == "\r")
        let text = raw.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        return Decoded(text: text, shape: shape, readOnlyReason: strict == nil ? undecodable : nil)
    }

    /// Writes LF editor text back in the note's shape: its encoding, BOM and line ending.
    static func encode(_ text: String, as shape: TextShape) -> Data {
        let body: String
        switch shape.lineEnding {
        case .lf: body = text
        case .crlf: body = text.replacingOccurrences(of: "\n", with: "\r\n")
        case .cr: body = text.replacingOccurrences(of: "\n", with: "\r")
        }
        switch shape.encoding {
        case .utf8:
            return Data((shape.hasBOM ? [0xEF, 0xBB, 0xBF] : []) + Array(body.utf8))
        case .utf16LittleEndian:
            return Data([0xFF, 0xFE] + body.utf16.flatMap { (unit: UInt16) -> [UInt8] in [UInt8(unit & 0xFF), UInt8(unit >> 8)] })
        case .utf16BigEndian:
            return Data([0xFE, 0xFF] + body.utf16.flatMap { (unit: UInt16) -> [UInt8] in [UInt8(unit >> 8), UInt8(unit & 0xFF)] })
        }
    }

    static func digest(_ data: Data) -> Digest {
        Digest(hex: SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined())
    }

    private static func utf16(_ bytes: ArraySlice<UInt8>, bigEndian: Bool) -> String? {
        guard bytes.count.isMultiple(of: 2) else { return nil }
        let units = stride(from: bytes.startIndex, to: bytes.endIndex, by: 2).map { i -> UInt16 in
            let (high, low) = bigEndian ? (bytes[i], bytes[i + 1]) : (bytes[i + 1], bytes[i])
            return UInt16(high) << 8 | UInt16(low)
        }
        return String(validating: units, as: UTF16.self)
    }

    /// The most common line ending. A tie, or no line ending at all, counts as LF.
    private static func majorityEnding(_ text: String) -> LineEnding {
        var lf = 0, crlf = 0, cr = 0
        var previousWasCR = false
        for scalar in text.unicodeScalars {
            switch scalar {
            case "\r":
                if previousWasCR { cr += 1 }
                previousWasCR = true
            case "\n":
                if previousWasCR { crlf += 1 } else { lf += 1 }
                previousWasCR = false
            default:
                if previousWasCR { cr += 1 }
                previousWasCR = false
            }
        }
        if previousWasCR { cr += 1 }
        if lf >= crlf && lf >= cr { return .lf }
        return crlf >= cr ? .crlf : .cr
    }
}
