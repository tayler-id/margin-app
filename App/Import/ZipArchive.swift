import Compression
import Foundation
import zlib

/// The parts of a zip, read from its bytes (M24.101). A Word file is one. Every number in a zip is
/// taken as a claim: a place is checked against the file's length, a part is inflated into no more
/// room than it said it needs, and what comes out must have the length and the checksum it gave.
struct ZipArchive {
    struct Unreadable: LocalizedError, Equatable {
        var errorDescription: String? { "This file is not a zip Margin can read." }
    }

    /// A part larger than this once inflated is refused, so a small file cannot fill memory.
    static let largestPart = 128 * 1024 * 1024

    private struct Entry {
        var encrypted: Bool
        var method: Int
        var checksum: UInt32
        var packed: Int
        var size: Int
        var header: Int
    }

    private let bytes: [UInt8]
    private let entries: [String: Entry]
    /// The parts' names, in the directory's order.
    let names: [String]

    private static let endRecord: [UInt8] = [0x50, 0x4B, 0x05, 0x06]
    private static let directoryEntry: [UInt8] = [0x50, 0x4B, 0x01, 0x02]

    /// A little-endian number of `width` bytes at `offset`, or a refusal when the file ends first.
    private static func number(_ bytes: [UInt8], _ offset: Int, _ width: Int) throws -> Int {
        guard offset >= 0, offset + width <= bytes.count else { throw Unreadable() }
        return (0..<width).reduce(0) { $0 | Int(bytes[offset + $1]) << (8 * $1) }
    }

    private static func marked(_ bytes: [UInt8], _ offset: Int, _ mark: [UInt8]) -> Bool {
        offset >= 0 && offset + 4 <= bytes.count && Array(bytes[offset..<(offset + 4)]) == mark
    }

    init(_ data: Data) throws {
        let bytes = [UInt8](data)
        // The record that ends a zip is 22 bytes and a comment of up to 65,535, so it starts no further back than that.
        let last = bytes.count - 22
        guard last >= 0, let end = stride(from: last, through: max(0, last - 65_535), by: -1).first(where: { Self.marked(bytes, $0, Self.endRecord) }) else { throw Unreadable() }
        let count = try Self.number(bytes, end + 10, 2)
        var at = try Self.number(bytes, end + 16, 4)
        var entries: [String: Entry] = [:]
        var names: [String] = []
        for _ in 0..<count {
            guard Self.marked(bytes, at, Self.directoryEntry) else { throw Unreadable() }
            let nameLength = try Self.number(bytes, at + 28, 2)
            let next = at + 46 + nameLength + (try Self.number(bytes, at + 30, 2)) + (try Self.number(bytes, at + 32, 2))
            guard next <= bytes.count else { throw Unreadable() }
            let name = String(decoding: bytes[(at + 46)..<(at + 46 + nameLength)], as: UTF8.self)
            let entry = Entry(
                encrypted: try Self.number(bytes, at + 8, 2) & 1 == 1, method: try Self.number(bytes, at + 10, 2), checksum: UInt32(try Self.number(bytes, at + 16, 4)),
                packed: try Self.number(bytes, at + 20, 4), size: try Self.number(bytes, at + 24, 4), header: try Self.number(bytes, at + 42, 4))
            // A name given twice is read as the first part that has it.
            if entries[name] == nil {
                entries[name] = entry
                names.append(name)
            }
            at = next
        }
        self.bytes = bytes
        self.entries = entries
        self.names = names
    }

    /// The part's bytes, or nil when the zip has no part of that name. A part that says it inflates past `limit` is refused before any room is made for it.
    func part(_ name: String, limit: Int = ZipArchive.largestPart) throws -> Data? {
        guard let entry = entries[name] else { return nil }
        guard !entry.encrypted, entry.size <= limit else { throw Unreadable() }
        let start = entry.header + 30 + (try Self.number(bytes, entry.header + 26, 2)) + (try Self.number(bytes, entry.header + 28, 2))
        guard start + entry.packed <= bytes.count else { throw Unreadable() }
        let packed = Array(bytes[start..<(start + entry.packed)])
        let whole: [UInt8]
        switch entry.method {
        case 0:
            whole = packed
        case 8:
            // The room is what the part said it needs and no more, so a part that lied cannot grow past it.
            var room = [UInt8](repeating: 0, count: entry.size)
            let written = entry.size == 0 ? 0 : compression_decode_buffer(&room, entry.size, packed, packed.count, nil, COMPRESSION_ZLIB)
            whole = Array(room.prefix(written))
        default:
            throw Unreadable()
        }
        let checksum = whole.withUnsafeBufferPointer { UInt32(crc32(0, $0.baseAddress, UInt32($0.count))) }
        guard whole.count == entry.size, checksum == entry.checksum else { throw Unreadable() }
        return Data(whole)
    }
}
