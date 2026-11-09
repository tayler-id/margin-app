import CryptoKit
import Foundation

/// Capability flags in MySQL's handshake.
enum MySQLCapability {
    static let longPassword: UInt32 = 0x1
    static let foundRows: UInt32 = 0x2
    static let longFlag: UInt32 = 0x4
    static let connectWithDatabase: UInt32 = 0x8
    /// Lets the server ask for any file on this Mac, so Margin never sets it.
    static let localFiles: UInt32 = 0x80
    static let protocol41: UInt32 = 0x200
    static let ssl: UInt32 = 0x800
    static let transactions: UInt32 = 0x2000
    static let secureConnection: UInt32 = 0x8000
    /// Lets one COM_QUERY hold several statements, so Margin never sets it.
    static let multiStatements: UInt32 = 0x10000
    static let multiResults: UInt32 = 0x20000
    static let pluginAuth: UInt32 = 0x80000
    static let pluginAuthLengthEncoded: UInt32 = 0x200000
    static let deprecateEOF: UInt32 = 0x1000000

    /// What Margin asks for, kept to what the server offers. The server must speak protocol 4.1.
    static func client(server: UInt32, database: Bool, tls: Bool) -> UInt32 {
        var wanted = longPassword | foundRows | longFlag | protocol41 | transactions | secureConnection | multiResults | pluginAuth | pluginAuthLengthEncoded | deprecateEOF
        if database { wanted |= connectWithDatabase }
        if tls { wanted |= ssl }
        return wanted & server
    }
}

/// Status flags in OK and EOF packets.
enum MySQLStatus {
    static let inTransaction: UInt16 = 0x1
    static let moreResults: UInt16 = 0x8
    static let inReadOnlyTransaction: UInt16 = 0x2000
}

/// Reads a packet's payload with every length checked. MySQL writes integers little-endian.
struct MySQLReader {
    static let damaged = DatabaseFailure.refused("The server sent a message Margin cannot read")

    private let data: Data
    private var at: Int

    init(_ data: Data) {
        self.data = data
        at = data.startIndex
    }

    var isAtEnd: Bool { at >= data.endIndex }

    mutating func byte() throws -> UInt8 {
        guard at < data.endIndex else { throw Self.damaged }
        defer { at += 1 }
        return data[at]
    }

    mutating func integer(_ size: Int) throws -> UInt64 {
        guard size <= 8, data.endIndex - at >= size else { throw Self.damaged }
        var value: UInt64 = 0
        for offset in 0..<size { value |= UInt64(data[at + offset]) << (8 * offset) }
        at += size
        return value
    }

    /// A length-encoded integer, or nil for 0xFB, which stands for NULL.
    mutating func lengthEncoded() throws -> UInt64? {
        let first = try byte()
        switch first {
        case 0xFB: return nil
        case 0xFC: return try integer(2)
        case 0xFD: return try integer(3)
        case 0xFE: return try integer(8)
        case 0xFF: throw Self.damaged
        default: return UInt64(first)
        }
    }

    mutating func bytes(_ count: Int) throws -> Data {
        guard count >= 0, data.endIndex - at >= count else { throw Self.damaged }
        defer { at += count }
        return data[at..<(at + count)]
    }

    /// A length-encoded string, or nil for NULL.
    mutating func lengthEncodedBytes() throws -> Data? {
        guard let length = try lengthEncoded() else { return nil }
        guard length <= UInt64(Int.max) else { throw Self.damaged }
        return try bytes(Int(length))
    }

    mutating func nulTerminated() throws -> Data {
        guard let end = data[at...].firstIndex(of: 0) else { throw Self.damaged }
        defer { at = end + 1 }
        return data[at..<end]
    }

    mutating func rest() -> Data {
        defer { at = data.endIndex }
        return data[at...]
    }
}

/// The server's first packet.
struct MySQLGreeting: Equatable {
    var version: String
    var connection: UInt32
    /// The 20 bytes a password is mixed with.
    var scramble: Data
    var capabilities: UInt32
    var plugin: String

    static func read(_ payload: Data) throws -> MySQLGreeting {
        if payload.first == 0xFF { throw DatabaseFailure.refused(MySQLBackend.message(payload)) }
        var reader = MySQLReader(payload)
        guard try reader.byte() == 10 else { throw DatabaseFailure.refused("This server speaks a MySQL protocol older than version 10") }
        let version = String(decoding: try reader.nulTerminated(), as: UTF8.self)
        let connection = UInt32(try reader.integer(4))
        var scramble = try reader.bytes(8)
        _ = try reader.byte()
        var capabilities = UInt32(try reader.integer(2))
        var plugin = "mysql_native_password"
        if !reader.isAtEnd {
            _ = try reader.byte()
            _ = try reader.integer(2)
            capabilities |= UInt32(try reader.integer(2)) << 16
            let length = Int(try reader.byte())
            _ = try reader.bytes(10)
            if capabilities & MySQLCapability.secureConnection != 0 {
                var rest = try reader.bytes(max(13, length - 8))
                if rest.last == 0 { rest = rest.dropLast() }
                scramble.append(rest)
            }
            if capabilities & MySQLCapability.pluginAuth != 0 {
                let name = reader.rest()
                plugin = String(decoding: name.last == 0 ? name.dropLast() : name, as: UTF8.self)
            }
        }
        guard capabilities & MySQLCapability.protocol41 != 0 else { throw DatabaseFailure.refused("This server speaks a MySQL protocol older than 4.1") }
        return MySQLGreeting(version: version, connection: connection, scramble: Data(scramble), capabilities: capabilities, plugin: plugin)
    }
}

/// Packets Margin sends.
enum MySQLFrontend {
    /// utf8mb4_general_ci, which MySQL and MariaDB both know.
    static let utf8mb4: UInt8 = 45
    static let maximumPacket: UInt32 = 16 * 1024 * 1024
    static let quit = packet(Data([0x01]), sequence: 0)

    static func integer(_ value: UInt64, _ size: Int) -> Data {
        Data((0..<size).map { UInt8(truncatingIfNeeded: value >> (8 * $0)) })
    }

    static func lengthEncoded(_ value: Int) -> Data {
        switch value {
        case ..<251: Data([UInt8(value)])
        case ..<65_536: Data([0xFC]) + integer(UInt64(value), 2)
        case ..<16_777_216: Data([0xFD]) + integer(UInt64(value), 3)
        default: Data([0xFE]) + integer(UInt64(value), 8)
        }
    }

    /// A payload in packets of at most 16 MB less one byte, numbered from `sequence`. A payload that
    /// fills its last packet ends with an empty one, so the server knows it is whole.
    static func packet(_ payload: Data, sequence: UInt8) -> Data {
        var out = Data()
        var number = sequence
        var rest = payload[...]
        repeat {
            let piece = rest.prefix(0xFF_FFFF)
            out += integer(UInt64(piece.count), 3) + [number]
            out += piece
            rest = rest.dropFirst(piece.count)
            number &+= 1
            if rest.isEmpty, piece.count == 0xFF_FFFF { out += integer(0, 3) + [number] }
        } while !rest.isEmpty
        return out
    }

    static func sslRequest(capabilities: UInt32) -> Data {
        integer(UInt64(capabilities), 4) + integer(UInt64(maximumPacket), 4) + [utf8mb4] + Data(count: 23)
    }

    static func handshakeResponse(capabilities: UInt32, user: String, auth: Data, database: String?, plugin: String) -> Data {
        var out = sslRequest(capabilities: capabilities)
        out += Data(user.utf8) + [0]
        out += lengthEncoded(auth.count) + auth
        if capabilities & MySQLCapability.connectWithDatabase != 0, let database { out += Data(database.utf8) + [0] }
        if capabilities & MySQLCapability.pluginAuth != 0 { out += Data(plugin.utf8) + [0] }
        return out
    }

    static func query(_ sql: String) -> Data {
        packet(Data([0x03]) + Data(sql.utf8), sequence: 0)
    }
}

/// Reads what the server sends.
enum MySQLBackend {
    struct Done: Equatable {
        var affected: UInt64 = 0
        var status: UInt16 = 0
    }

    /// The next whole packet in `buffer`, joining one that runs past 16 MB with what follows it, or
    /// nil until it has all arrived. A payload past 64 MB ends the session.
    static func next(_ buffer: Data) throws -> (sequence: UInt8, payload: Data, used: Int)? {
        // Only headers are read until every piece has arrived, as this runs again for each chunk that does.
        var at = buffer.startIndex
        var pieces: [Range<Int>] = []
        var total = 0
        var sequence: UInt8 = 0
        while true {
            guard buffer.endIndex - at >= 4 else { return nil }
            let length = Int(buffer[at]) | Int(buffer[at + 1]) << 8 | Int(buffer[at + 2]) << 16
            sequence = buffer[at + 3]
            total += length
            guard total <= 64 * 1024 * 1024 else { throw MySQLReader.damaged }
            guard buffer.endIndex - at - 4 >= length else { return nil }
            pieces.append((at + 4)..<(at + 4 + length))
            at += 4 + length
            if length < 0xFF_FFFF { break }
        }
        let used = at - buffer.startIndex
        if pieces.count == 1, let only = pieces.first { return (sequence, buffer[only], used) }
        var payload = Data(capacity: total)
        for piece in pieces { payload += buffer[piece] }
        return (sequence, payload, used)
    }

    /// The text of an ERR packet.
    static func message(_ payload: Data) -> String {
        var reader = MySQLReader(payload)
        guard (try? reader.byte()) == 0xFF, (try? reader.integer(2)) != nil else { return "The server refused this" }
        var rest = reader.rest()
        if rest.first == UInt8(ascii: "#"), rest.count >= 6 { rest = rest.dropFirst(6) }
        let text = String(decoding: rest, as: UTF8.self)
        return text.isEmpty ? "The server refused this" : text
    }

    /// An OK packet, or the OK or EOF that ends a result set.
    static func done(_ payload: Data) throws -> Done {
        var reader = MySQLReader(payload)
        let header = try reader.byte()
        guard header == 0x00 || header == 0xFE else { throw MySQLReader.damaged }
        if header == 0xFE, payload.count < 7 {
            _ = try reader.integer(2)
            return Done(affected: 0, status: payload.count >= 5 ? UInt16(try reader.integer(2)) : 0)
        }
        let affected = try reader.lengthEncoded() ?? 0
        _ = try reader.lengthEncoded()
        return Done(affected: affected, status: UInt16(try reader.integer(2)))
    }

    /// Whether a packet ends a result set: EOF, or OK with the 0xFE header once EOF is deprecated.
    static func ends(_ payload: Data) -> Bool {
        payload.first == 0xFE && payload.count < 0xFF_FFFF
    }

    static func columnName(_ payload: Data) throws -> String {
        var reader = MySQLReader(payload)
        for _ in 0..<4 { _ = try reader.lengthEncodedBytes() }
        guard let name = try reader.lengthEncodedBytes() else { throw MySQLReader.damaged }
        return String(decoding: name, as: UTF8.self)
    }

    static func row(_ payload: Data, columns: Int) throws -> [String?] {
        var reader = MySQLReader(payload)
        var values: [String?] = []
        for _ in 0..<columns {
            values.append(try reader.lengthEncodedBytes().map { String(decoding: $0, as: UTF8.self) })
        }
        guard reader.isAtEnd else { throw MySQLReader.damaged }
        return values
    }
}

/// How a password answers the server's scramble, by sign-in plugin.
enum MySQLAuth {
    /// SHA-1, as mysql_native_password defines it, and only over TLS or on this Mac.
    static func nativePassword(_ password: String, scramble: Data) -> Data {
        guard !password.isEmpty else { return Data() }
        let once = Data(Insecure.SHA1.hash(data: Data(password.utf8)))
        let twice = Data(Insecure.SHA1.hash(data: once))
        let mixed = Data(Insecure.SHA1.hash(data: scramble + twice))
        return Data(zip(once, mixed).map { $0 ^ $1 })
    }

    /// caching_sha2_password's fast path: SHA-256 of the password mixed with SHA-256 of its
    /// double hash and the scramble.
    static func cachingSHA2(_ password: String, scramble: Data) -> Data {
        guard !password.isEmpty else { return Data() }
        let once = Data(SHA256.hash(data: Data(password.utf8)))
        let twice = Data(SHA256.hash(data: once))
        let mixed = Data(SHA256.hash(data: twice + scramble))
        return Data(zip(once, mixed).map { $0 ^ $1 })
    }
}
