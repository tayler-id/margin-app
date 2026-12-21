import CryptoKit
import Foundation

/// M42.2, D59: the age v1 file format from the C2SP age specification, with X25519 recipients and the
/// ASCII armor, so a note Margin encrypts opens with the `age` tool and one it writes opens here. The
/// C2SP CCTV vectors in `vendor/age-testkit` hold the reading to the reference.
enum Age {
    enum Failure: Error, Equatable {
        /// The ASCII armor does not parse.
        case armor
        /// The header does not parse, or a stanza for X25519 is malformed.
        case header
        /// No identity unwraps a recipient stanza.
        case noMatch
        /// The header's MAC does not match.
        case hmac
        /// The payload stopped decrypting, and `released` is what decrypted before it did.
        case payload(released: Data)
    }

    /// An X25519 recipient, `age1…`.
    struct Recipient {
        let key: Curve25519.KeyAgreement.PublicKey

        init(key: Curve25519.KeyAgreement.PublicKey) {
            self.key = key
        }

        init?(encoded: String) {
            guard let (hrp, data) = Bech32.decode(encoded), hrp == "age", data.count == 32,
                  let key = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: data) else { return nil }
            self.key = key
        }

        var encoded: String {
            Bech32.encode(hrp: "age", data: key.rawRepresentation)
        }
    }

    /// An X25519 identity, `AGE-SECRET-KEY-1…`.
    struct Identity {
        let secret: Curve25519.KeyAgreement.PrivateKey

        init(secret: Curve25519.KeyAgreement.PrivateKey) {
            self.secret = secret
        }

        init?(encoded: String) {
            guard let (hrp, data) = Bech32.decode(encoded), hrp == "age-secret-key-", data.count == 32,
                  let secret = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: data) else { return nil }
            self.secret = secret
        }

        static func generate() -> Identity {
            Identity(secret: Curve25519.KeyAgreement.PrivateKey())
        }

        var encoded: String {
            Bech32.encode(hrp: "age-secret-key-", data: secret.rawRepresentation).uppercased()
        }

        var recipient: Recipient? {
            Recipient(key: secret.publicKey)
        }
    }

    private static let version = Data("age-encryption.org/v1\n".utf8)
    private static let chunkSize = 64 * 1024
    private static let tagSize = 16
    private static let armorBegin = "-----BEGIN AGE ENCRYPTED FILE-----"
    private static let armorEnd = "-----END AGE ENCRYPTED FILE-----"

    /// Whether the bytes begin as an age file does, binary or armored, so a store can refuse to put
    /// anything else under a `.md.age` name (M42.31).
    static func isFile(_ data: Data) -> Bool {
        data.starts(with: version) || data.starts(with: Data(armorBegin.utf8))
    }

    // MARK: Encrypting

    static func encrypt(_ plaintext: Data, to recipient: Recipient, armored: Bool = true) throws -> Data {
        let fileKey = randomBytes(16)
        let ephemeral = Curve25519.KeyAgreement.PrivateKey()
        let share = ephemeral.publicKey.rawRepresentation
        let shared = try ephemeral.sharedSecretFromKeyAgreement(with: recipient.key)
        let wrapKey = shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: share + recipient.key.rawRepresentation, sharedInfo: Data("age-encryption.org/v1/X25519".utf8), outputByteCount: 32)
        let wrapped = try ChaChaPoly.seal(fileKey, using: wrapKey, nonce: ChaChaPoly.Nonce(data: Data(count: 12)))
        var header = version
        header += Data("-> X25519 \(rawBase64(share))\n".utf8)
        header += Data(wrappedBase64(wrapped.ciphertext + wrapped.tag).utf8)
        header += Data("---".utf8)
        let mac = HMAC<SHA256>.authenticationCode(for: header, using: headerKey(fileKey))
        header += Data(" \(rawBase64(Data(mac)))\n".utf8)

        let nonce = randomBytes(16)
        let payloadKey = derive(fileKey, salt: nonce, info: "payload")
        var file = header + nonce
        var counter: UInt64 = 0
        var at = 0
        repeat {
            let end = min(at + chunkSize, plaintext.count)
            let last = end == plaintext.count
            let sealed = try ChaChaPoly.seal(plaintext[at..<end], using: payloadKey, nonce: chunkNonce(counter, last: last))
            file += sealed.ciphertext + sealed.tag
            counter += 1
            at = end
        } while at < plaintext.count
        return armored ? armor(file) : file
    }

    // MARK: Decrypting

    /// The plaintext of `file`. `armored` says whether it is in the ASCII armor, and nil has the file's
    /// first characters say, as the `age` tool does.
    static func decrypt(_ file: Data, with identities: [Identity], armored: Bool? = nil) throws -> Data {
        let isArmored = armored ?? String(decoding: file.prefix(256), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix(armorBegin)
        let binary = isArmored ? try dearmor(file) : file
        let (stanzas, macked, mac, rest) = try parseHeader(binary)
        let fileKey = try unwrap(stanzas, with: identities)
        guard HMAC<SHA256>.isValidAuthenticationCode(mac, authenticating: macked, using: headerKey(fileKey)) else { throw Failure.hmac }
        guard rest.count >= 16 else { throw Failure.header }
        let payloadKey = derive(fileKey, salt: rest.prefix(16), info: "payload")
        return try openPayload(Data(rest.dropFirst(16)), with: payloadKey)
    }

    private struct Stanza {
        let arguments: [String]
        let body: Data
    }

    /// The stanzas, the header up to and including `---`, its MAC, and the bytes after the MAC's line.
    private static func parseHeader(_ data: Data) throws -> ([Stanza], Data, Data, Data) {
        let bytes = [UInt8](data)
        var at = 0
        func line() throws -> [UInt8] {
            guard let newline = bytes[at...].firstIndex(of: 0x0A) else { throw Failure.header }
            let found = Array(bytes[at..<newline])
            at = newline + 1
            return found
        }
        guard try line() == Array(version.dropLast()) else { throw Failure.header }
        var stanzas: [Stanza] = []
        while true {
            let start = at
            let first = try line()
            if first.starts(with: Array("---".utf8)) {
                guard !stanzas.isEmpty, first.count == 4 + 43, first[3] == 0x20,
                      let mac = canonicalRawBase64(String(decoding: first[4...], as: UTF8.self)), mac.count == 32 else { throw Failure.header }
                return (stanzas, Data(bytes[..<(start + 3)]), mac, Data(bytes[at...]))
            }
            guard first.starts(with: Array("-> ".utf8)) else { throw Failure.header }
            let arguments = String(decoding: first.dropFirst(3), as: UTF8.self).split(separator: " ", omittingEmptySubsequences: false).map(String.init)
            guard !arguments.isEmpty, arguments.allSatisfy({ !$0.isEmpty && $0.utf8.allSatisfy { (0x21...0x7E).contains($0) } }) else { throw Failure.header }
            var body = ""
            while true {
                let next = try line()
                guard next.count <= 64, next.allSatisfy(isBase64Character) else { throw Failure.header }
                body += String(decoding: next, as: UTF8.self)
                if next.count < 64 { break }
            }
            guard let decoded = canonicalRawBase64(body) else { throw Failure.header }
            stanzas.append(Stanza(arguments: arguments, body: decoded))
        }
    }

    /// The file key from the first X25519 stanza an identity opens. A malformed X25519 stanza fails the
    /// header, and other stanza types are passed over, as the specification says.
    private static func unwrap(_ stanzas: [Stanza], with identities: [Identity]) throws -> Data {
        for stanza in stanzas where stanza.arguments.first == "X25519" {
            guard stanza.arguments.count == 2, let share = canonicalRawBase64(stanza.arguments[1]), share.count == 32, stanza.body.count == 32,
                  let ephemeral = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: share) else { throw Failure.header }
            for identity in identities {
                // CryptoKit throws when the shared secret is all zeros, which the specification refuses.
                guard let shared = try? identity.secret.sharedSecretFromKeyAgreement(with: ephemeral) else { throw Failure.header }
                let wrapKey = shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: share + identity.secret.publicKey.rawRepresentation, sharedInfo: Data("age-encryption.org/v1/X25519".utf8), outputByteCount: 32)
                guard let box = try? ChaChaPoly.SealedBox(nonce: ChaChaPoly.Nonce(data: Data(count: 12)), ciphertext: stanza.body.prefix(16), tag: stanza.body.suffix(16)),
                      let fileKey = try? ChaChaPoly.open(box, using: wrapKey) else { continue }
                return fileKey
            }
        }
        throw Failure.noMatch
    }

    /// The STREAM payload, chunk by chunk, as the reference reader opens it: a full chunk is tried as
    /// one that more follow and then as the last, a short one must be the last, the last may be empty
    /// only when it is the only one, and nothing may follow it. What opened before a failure is released.
    private static func openPayload(_ payload: Data, with key: SymmetricKey) throws -> Data {
        let full = chunkSize + tagSize
        var released = Data()
        var counter: UInt64 = 0
        var at = payload.startIndex
        while true {
            guard at < payload.endIndex else { throw Failure.payload(released: released) }
            let end = min(at + full, payload.endIndex)
            let chunk = payload[at..<end]
            at = end
            var last = chunk.count < full
            if last, counter > 0, chunk.count == tagSize { throw Failure.payload(released: released) }
            var plain = open(chunk, key: key, counter: counter, last: last)
            if plain == nil, !last {
                last = true
                plain = open(chunk, key: key, counter: counter, last: true)
            }
            guard let plain else { throw Failure.payload(released: released) }
            released += plain
            counter += 1
            if last {
                guard at == payload.endIndex else { throw Failure.payload(released: released) }
                return released
            }
        }
    }

    private static func open(_ chunk: Data, key: SymmetricKey, counter: UInt64, last: Bool) -> Data? {
        guard chunk.count >= tagSize, let box = try? ChaChaPoly.SealedBox(nonce: chunkNonce(counter, last: last), ciphertext: chunk.dropLast(tagSize), tag: chunk.suffix(tagSize)) else { return nil }
        return try? ChaChaPoly.open(box, using: key)
    }

    // MARK: Armor

    private static func armor(_ file: Data) -> Data {
        let encoded = file.base64EncodedString()
        var lines = [armorBegin]
        var index = encoded.startIndex
        while index < encoded.endIndex {
            let next = encoded.index(index, offsetBy: 64, limitedBy: encoded.endIndex) ?? encoded.endIndex
            lines.append(String(encoded[index..<next]))
            index = next
        }
        lines.append(armorEnd)
        return Data((lines.joined(separator: "\n") + "\n").utf8)
    }

    /// The strict PEM the specification asks for: whitespace allowed only before and after the block,
    /// one kind of line ending throughout, full 64-character lines but the last, padded canonical base64.
    private static func dearmor(_ file: Data) throws -> Data {
        let outside: Set<UInt8> = [0x20, 0x09, 0x0D, 0x0A]
        let bytes = [UInt8](file)
        guard let first = bytes.firstIndex(where: { !outside.contains($0) }), let last = bytes.lastIndex(where: { !outside.contains($0) }) else { throw Failure.armor }
        let text = String(decoding: bytes[first...last], as: UTF8.self)
        let ending: String
        if text.hasPrefix(armorBegin + "\r\n") { ending = "\r\n" } else if text.hasPrefix(armorBegin + "\n") { ending = "\n" } else { throw Failure.armor }
        let lines = text.components(separatedBy: ending)
        // A block with no lines between its markers is armor around nothing, which then fails as a header does.
        guard lines.count >= 2, lines.first == armorBegin, lines.last == armorEnd else { throw Failure.armor }
        let body = lines.dropFirst().dropLast()
        for (index, line) in body.enumerated() {
            let isLast = index == body.count - 1
            guard !line.isEmpty, isLast ? line.count <= 64 : line.count == 64 else { throw Failure.armor }
            let characters = Array(line.utf8)
            let padding = characters.reversed().prefix { $0 == UInt8(ascii: "=") }.count
            guard padding <= 2, isLast || padding == 0, characters.dropLast(padding).allSatisfy(isBase64Character) else { throw Failure.armor }
        }
        let joined = body.joined()
        guard joined.count % 4 == 0, let decoded = Data(base64Encoded: joined), decoded.base64EncodedString() == joined else { throw Failure.armor }
        return decoded
    }

    // MARK: Pieces

    private static func headerKey(_ fileKey: Data) -> SymmetricKey {
        derive(fileKey, salt: Data(), info: "header")
    }

    private static func derive(_ secret: Data, salt: Data, info: String) -> SymmetricKey {
        HKDF<SHA256>.deriveKey(inputKeyMaterial: SymmetricKey(data: secret), salt: salt, info: Data(info.utf8), outputByteCount: 32)
    }

    /// Eleven bytes of big-endian counter, then 1 for the last chunk and 0 before it.
    private static func chunkNonce(_ counter: UInt64, last: Bool) -> ChaChaPoly.Nonce {
        var bytes = [UInt8](repeating: 0, count: 12)
        for index in 0..<8 { bytes[10 - index] = UInt8(truncatingIfNeeded: counter >> (8 * UInt64(index))) }
        bytes[11] = last ? 1 : 0
        // Twelve bytes is the one size ChaChaPoly.Nonce takes, so this cannot fail.
        return (try? ChaChaPoly.Nonce(data: bytes)) ?? ChaChaPoly.Nonce()
    }

    private static func randomBytes(_ count: Int) -> Data {
        Data(SymmetricKey(size: SymmetricKeySize(bitCount: count * 8)).withUnsafeBytes { Array($0) })
    }

    private static func isBase64Character(_ byte: UInt8) -> Bool {
        (0x41...0x5A).contains(byte) || (0x61...0x7A).contains(byte) || (0x30...0x39).contains(byte) || byte == 0x2B || byte == 0x2F
    }

    private static func rawBase64(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "=", with: "")
    }

    /// A stanza's body in unpadded base64, wrapped at 64 columns and ending with a shorter line, which may be empty.
    private static func wrappedBase64(_ data: Data) -> String {
        let encoded = rawBase64(data)
        var lines: [String] = []
        var index = encoded.startIndex
        while true {
            let next = encoded.index(index, offsetBy: 64, limitedBy: encoded.endIndex) ?? encoded.endIndex
            let piece = String(encoded[index..<next])
            lines.append(piece)
            index = next
            if piece.count < 64 { break }
        }
        return lines.joined(separator: "\n") + "\n"
    }

    /// Unpadded base64 that is the one encoding of its bytes, or nil.
    private static func canonicalRawBase64(_ text: String) -> Data? {
        guard text.utf8.allSatisfy(isBase64Character), text.count % 4 != 1 else { return nil }
        let padded = text + String(repeating: "=", count: (4 - text.count % 4) % 4)
        guard let data = Data(base64Encoded: padded), rawBase64(data) == text else { return nil }
        return data
    }
}

/// BIP 173's Bech32, without its length limit, as age uses it for keys.
enum Bech32 {
    private static let alphabet = Array("qpzry9x8gf2tvdw0s3jn54khce6mua7l")
    private static let generators: [UInt32] = [0x3B6A_57B2, 0x2650_8E6D, 0x1EA1_19FA, 0x3D42_33DD, 0x2A14_62B3]

    private static func polymod(_ values: [UInt8]) -> UInt32 {
        var checksum: UInt32 = 1
        for value in values {
            let top = checksum >> 25
            checksum = (checksum & 0x1FF_FFFF) << 5 ^ UInt32(value)
            for (index, generator) in generators.enumerated() where (top >> UInt32(index)) & 1 == 1 { checksum ^= generator }
        }
        return checksum
    }

    private static func expand(_ hrp: String) -> [UInt8] {
        let bytes = Array(hrp.utf8)
        return bytes.map { $0 >> 5 } + [0] + bytes.map { $0 & 31 }
    }

    /// Regroups bits from `from` to `to` per value. Padding is added when encoding and must be zero when decoding.
    private static func regroup(_ values: [UInt8], from: Int, to: Int, pad: Bool) -> [UInt8]? {
        var accumulator = 0
        var bits = 0
        var result: [UInt8] = []
        let mask = (1 << to) - 1
        for value in values {
            guard Int(value) >> from == 0 else { return nil }
            accumulator = (accumulator << from) | Int(value)
            bits += from
            while bits >= to {
                bits -= to
                result.append(UInt8((accumulator >> bits) & mask))
            }
        }
        if pad {
            if bits > 0 { result.append(UInt8((accumulator << (to - bits)) & mask)) }
        } else if bits >= from || (accumulator << (to - bits)) & mask != 0 {
            return nil
        }
        return result
    }

    static func encode(hrp: String, data: Data) -> String {
        let values = regroup(Array(data), from: 8, to: 5, pad: true) ?? []
        let mod = polymod(expand(hrp) + values + [0, 0, 0, 0, 0, 0]) ^ 1
        let checksum = (0..<6).map { UInt8((mod >> UInt32(5 * (5 - $0))) & 31) }
        return hrp + "1" + String((values + checksum).map { alphabet[Int($0)] })
    }

    /// The human-readable part, in lower case, and the data, or nil for a string of mixed case, a bad
    /// character or a bad checksum.
    static func decode(_ text: String) -> (String, Data)? {
        guard text == text.lowercased() || text == text.uppercased() else { return nil }
        let lower = text.lowercased()
        guard let separator = lower.lastIndex(of: "1"), separator != lower.startIndex else { return nil }
        let hrp = String(lower[..<separator])
        let part = lower[lower.index(after: separator)...]
        guard part.count >= 6, hrp.utf8.allSatisfy({ (33...126).contains($0) }) else { return nil }
        var values: [UInt8] = []
        for character in part {
            guard let index = alphabet.firstIndex(of: character) else { return nil }
            values.append(UInt8(index))
        }
        guard polymod(expand(hrp) + values) == 1, let data = regroup(Array(values.dropLast(6)), from: 5, to: 8, pad: false) else { return nil }
        return (hrp, Data(data))
    }
}
