import CryptoKit
import Foundation
import Network

/// PostgreSQL's wire protocol, version 3.0, as plain functions over bytes.
enum PostgresFrontend {
    static let sslRequest = Data([0, 0, 0, 8, 0x04, 0xD2, 0x16, 0x2F])
    static let sync = Data([0x53, 0, 0, 0, 4])
    static let terminate = Data([0x58, 0, 0, 0, 4])

    static func int16(_ value: Int) -> Data { withUnsafeBytes(of: Int16(truncatingIfNeeded: value).bigEndian) { Data($0) } }
    static func int32(_ value: Int) -> Data { withUnsafeBytes(of: Int32(truncatingIfNeeded: value).bigEndian) { Data($0) } }
    static func text(_ value: String) -> Data { Data(value.utf8) + [0] }

    /// A message with its type byte and a length that counts itself.
    static func message(_ type: UInt8?, _ body: Data) -> Data {
        (type.map { Data([$0]) } ?? Data()) + int32(body.count + 4) + body
    }

    static func startup(_ parameters: [(String, String)]) -> Data {
        message(nil, int32(196_608) + parameters.reduce(Data()) { $0 + text($1.0) + text($1.1) } + [0])
    }

    /// Parse, Bind, Describe, Execute and Sync for one statement, with every value as text.
    static func extended(_ sql: String, maxRows: Int) -> Data {
        message(0x50, text("") + text(sql) + int16(0))
            + message(0x42, text("") + text("") + int16(0) + int16(0) + int16(0))
            + message(0x44, Data([0x50]) + text(""))
            + message(0x45, text("") + int32(maxRows))
            + sync
    }

    static func cancel(process: UInt32, secret: UInt32) -> Data {
        message(nil, int32(80_877_102) + int32(Int(process)) + int32(Int(secret)))
    }

    static func saslInitial(_ mechanism: String, _ first: String) -> Data {
        message(0x70, text(mechanism) + int32(first.utf8.count) + Data(first.utf8))
    }

    static func saslResponse(_ final: String) -> Data {
        message(0x70, Data(final.utf8))
    }

    static func copyFail(_ reason: String) -> Data {
        message(0x66, text(reason)) + sync
    }
}

/// Reads a message body, and throws rather than reading past its end.
struct PostgresReader {
    static let damaged = DatabaseFailure.refused("The server sent a message Margin cannot read")
    private let bytes: Data
    private var at: Data.Index

    init(_ bytes: Data) {
        self.bytes = bytes
        at = bytes.startIndex
    }

    var atEnd: Bool { at >= bytes.endIndex }

    mutating func rest() -> Data {
        defer { at = bytes.endIndex }
        return Data(bytes[at...])
    }

    mutating func take(_ count: Int) throws -> Data {
        guard count >= 0, bytes.endIndex - at >= count else { throw Self.damaged }
        defer { at += count }
        return bytes[at..<(at + count)]
    }

    mutating func int16() throws -> Int { Int(try take(2).reduce(UInt16(0)) { $0 << 8 | UInt16($1) }) }
    mutating func int32() throws -> Int32 { Int32(bitPattern: try take(4).reduce(UInt32(0)) { $0 << 8 | UInt32($1) }) }
    mutating func byte() throws -> UInt8 { try take(1).first ?? 0 }

    mutating func text() throws -> String {
        guard let end = bytes[at...].firstIndex(of: 0) else { throw Self.damaged }
        defer { at = end + 1 }
        return String(decoding: bytes[at..<end], as: UTF8.self)
    }
}

enum PostgresBackend {
    /// No message from a server Margin talks to comes near this, and a bad length could ask for gigabytes.
    static let largest = 64 << 20

    /// The first whole message in the buffer, or nil while more bytes are due.
    static func next(_ buffer: Data) throws -> (type: UInt8, body: Data, used: Int)? {
        guard buffer.count >= 5 else { return nil }
        var reader = PostgresReader(buffer)
        let type = try reader.byte()
        let length = Int(try reader.int32())
        guard length <= largest else { throw DatabaseFailure.refused("The server sent a message larger than 64 MB, which Margin does not read") }
        guard buffer.count >= length + 1 else { return nil }
        return (type, Data(try reader.take(length - 4)), length + 1)
    }

    static func columns(_ body: Data) throws -> [String] {
        var reader = PostgresReader(body)
        return try (0..<reader.int16()).map { _ in
            let name = try reader.text()
            _ = try reader.take(18)
            return name
        }
    }

    static func row(_ body: Data) throws -> [String?] {
        var reader = PostgresReader(body)
        return try (0..<reader.int16()).map { _ in
            let size = Int(try reader.int32())
            if size == -1 { return nil }
            return String(decoding: try reader.take(size), as: UTF8.self)
        }
    }

    /// ErrorResponse and NoticeResponse, by field code: M is the message, C the SQLSTATE.
    static func fields(_ body: Data) -> [UInt8: String] {
        var found: [UInt8: String] = [:]
        var reader = PostgresReader(body)
        while let code = try? reader.byte(), code != 0, let value = try? reader.text() {
            found[code] = value
        }
        return found
    }

    /// The count at the end of a CommandComplete tag, such as `INSERT 0 5`.
    static func affected(_ tag: String) -> Int? {
        tag.split(separator: " ").last.flatMap { Int($0) }
    }
}

/// SCRAM-SHA-256 from RFC 5802 and 7677, without channel binding.
struct SCRAMClient {
    let nonce: String
    /// PostgreSQL takes the user from the startup message and ignores this one.
    var user = ""

    var first: String { "n,,\(firstBare)" }
    private var firstBare: String { "n=\(user),r=\(nonce)" }

    static func newNonce() -> String {
        var generator = SystemRandomNumberGenerator()
        return Data((0..<18).map { _ in UInt8.random(in: 0...255, using: &generator) }).base64EncodedString()
    }

    private static func hmac(_ key: Data, _ text: Data) -> Data {
        Data(HMAC<SHA256>.authenticationCode(for: text, using: SymmetricKey(data: key)))
    }

    /// PBKDF2 with HMAC-SHA-256 for one block, which is all SCRAM needs. CryptoKit has no PBKDF2.
    private static func salted(_ password: Data, salt: Data, rounds: Int) -> Data {
        var block = hmac(password, salt + [0, 0, 0, 1])
        var total = block
        for _ in 1..<rounds {
            block = hmac(password, block)
            total = Data(zip(total, block).map { $0 ^ $1 })
        }
        return total
    }

    /// The client's final message, and the final message only the real server can send back.
    func final(serverFirst: String, password: String) throws -> (message: String, serverFinal: String) {
        let refused = DatabaseFailure.refused("The server sent a sign-in challenge Margin cannot answer")
        var fields: [Character: String] = [:]
        for part in serverFirst.split(separator: ",") {
            guard let key = part.first, part.dropFirst().first == "=" else { throw refused }
            // A mandatory extension is one this client cannot honor.
            if key == "m" { throw refused }
            fields[key] = String(part.dropFirst(2))
        }
        guard let combined = fields["r"], combined.hasPrefix(nonce), combined.count > nonce.count,
              let saltText = fields["s"], let salt = Data(base64Encoded: saltText),
              let rounds = fields["i"].flatMap({ Int($0) }), (1...10_000_000).contains(rounds) else { throw refused }
        let key = Self.salted(Data(Self.prepared(password).utf8), salt: salt, rounds: rounds)
        let clientKey = Self.hmac(key, Data("Client Key".utf8))
        let withoutProof = "c=biws,r=\(combined)"
        let signed = Data("\(firstBare),\(serverFirst),\(withoutProof)".utf8)
        let proof = Data(zip(clientKey, Self.hmac(Data(SHA256.hash(data: clientKey)), signed)).map { $0 ^ $1 })
        let serverSignature = Self.hmac(Self.hmac(key, Data("Server Key".utf8)), signed)
        return ("\(withoutProof),p=\(proof.base64EncodedString())", "v=\(serverSignature.base64EncodedString())")
    }

    private static func within(_ ranges: [ClosedRange<UInt32>], _ scalar: Unicode.Scalar) -> Bool {
        ranges.contains { $0.contains(scalar.value) }
    }

    private static let spaces: [ClosedRange<UInt32>] = [0xA0...0xA0, 0x1680...0x1680, 0x2000...0x200B, 0x202F...0x202F, 0x205F...0x205F, 0x3000...0x3000]
    private static let nothing: [ClosedRange<UInt32>] = [0xAD...0xAD, 0x34F...0x34F, 0x1806...0x1806, 0x180B...0x180D, 0x200C...0x200D, 0x2060...0x2060, 0xFE00...0xFE0F, 0xFEFF...0xFEFF]
    private static let prohibited: [ClosedRange<UInt32>] = [
        0x0...0x1F, 0x7F...0x9F, 0x340...0x341, 0x6DD...0x6DD, 0x70F...0x70F, 0x180E...0x180E, 0x200E...0x200F, 0x2028...0x202E,
        0x2060...0x2063, 0x206A...0x206F, 0x2FF0...0x2FFB, 0xD800...0xDFFF, 0xE000...0xF8FF, 0xFDD0...0xFDEF, 0xFFF9...0xFFFF,
        0x1D173...0x1D17A, 0xE0001...0xE0001, 0xE0020...0xE007F, 0xF0000...0x10FFFF,
    ]

    /// SASLprep from RFC 4013, which PostgreSQL applies to a password before hashing it. Like
    /// PostgreSQL, a password SASLprep refuses is used raw.
    static func prepared(_ password: String) -> String {
        var mapped = String.UnicodeScalarView()
        for scalar in password.unicodeScalars {
            if within(spaces, scalar) {
                mapped.append(" ")
            } else if !within(nothing, scalar) {
                mapped.append(scalar)
            }
        }
        let normal = String(mapped).precomposedStringWithCompatibilityMapping
        let planeEnds = normal.unicodeScalars.contains { $0.value & 0xFFFE == 0xFFFE }
        return planeEnds || normal.unicodeScalars.contains(where: { within(prohibited, $0) }) ? password : normal
    }
}

enum PostgresHost {
    /// This Mac's own addresses. Traffic to them never leaves it, so they alone may skip TLS.
    static func isLoopback(_ host: String) -> Bool {
        var name = host.lowercased()
        if name.hasPrefix("["), name.hasSuffix("]") { name = String(name.dropFirst().dropLast()) }
        if name.hasSuffix(".") { name.removeLast() }
        if name == "localhost" { return true }
        // All of 127.0.0.0/8 is loopback, though IPv4Address.isLoopback says so only for 127.0.0.1.
        if let address = IPv4Address(name), name.split(separator: ".").count == 4 { return address.rawValue.first == 127 }
        if let address = IPv6Address(name) { return address.isLoopback }
        return false
    }
}
