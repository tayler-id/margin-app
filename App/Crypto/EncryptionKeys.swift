import Foundation
import LocalAuthentication
import Security

/// Where this Mac's age identities for encrypted notes are kept (M42.31, D60).
protocol EncryptionKeyStore: Sendable {
    /// Every key this Mac holds, its own first, after asking the user, such as for Touch ID. Empty
    /// when none was made or imported yet, which asks nothing.
    func identities() async throws -> [Age.Identity]
    /// Makes and keeps a new identity, for the first note this Mac encrypts.
    func make() async throws -> Age.Identity
    /// Keeps imported keys after the ones already here, so this Mac's own stays the one new notes are
    /// encrypted for (M42.5).
    func add(_ added: [Age.Identity]) async throws
}

/// Why Margin has no key to open an encrypted note with.
struct EncryptionKeyMissing: LocalizedError {
    var errorDescription: String? { "This Mac has no key for encrypted notes. Import one with Import Encryption Key…" }
}

/// An age identity file as `age-keygen` writes one: `#` comments, blank lines, and one
/// `AGE-SECRET-KEY-1…` a line (M42.5).
enum AgeKeyFile {
    /// The identities the file holds, in order, leaving out every line that is not one.
    static func identities(in text: String) -> [Age.Identity] {
        text.split(whereSeparator: \.isNewline).compactMap { line in
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            return trimmed.hasPrefix("#") ? nil : Age.Identity(encoded: trimmed)
        }
    }

    /// `kept`, then each of `added` that is not there yet, once.
    static func joined(_ kept: [Age.Identity], _ added: [Age.Identity]) -> [Age.Identity] {
        var all = kept
        for key in added where !all.contains(where: { $0.encoded == key.encoded }) { all.append(key) }
        return all
    }

    /// Each identity with its public key above it, as `age-keygen` writes them.
    static func text(for identities: [Age.Identity], exported: Date) -> String {
        var text = "# Margin's key for encrypted notes, exported \(exported.ISO8601Format())\n"
        for identity in identities {
            if let recipient = identity.recipient { text += "# public key: \(recipient.encoded)\n" }
            text += identity.encoded + "\n"
        }
        return text
    }
}

/// The keys as a generic password in the login keychain, then Touch ID or the login password through
/// LocalAuthentication before Margin uses them. An item Touch ID guards itself needs the data
/// protection keychain, whose access groups need a provisioning profile, and Margin's Developer ID
/// build carries none (TN3137). Margin made the item, so its access list lets Margin read it without
/// the keychain asking, and any other app is asked about.
struct KeychainEncryptionKeys: EncryptionKeyStore {
    struct Calls: Sendable {
        var read: @Sendable () throws -> Data?
        var write: @Sendable (Data) throws -> Void
        var ask: @Sendable (String) async throws -> Void
    }

    var calls: Calls

    init(calls: Calls = .system) {
        self.calls = calls
    }

    func identities() async throws -> [Age.Identity] {
        guard let data = try calls.read() else { return [] }
        try await calls.ask("open your encrypted notes")
        let found = AgeKeyFile.identities(in: String(decoding: data, as: UTF8.self))
        guard !found.isEmpty else { throw KeyItemUnreadable() }
        return found
    }

    /// A key the item already holds comes back, after the prompt, rather than a new one written over
    /// it, which would leave every note sealed for the old key unopenable (M42.F1).
    func make() async throws -> Age.Identity {
        if try calls.read() != nil, let kept = try await identities().first { return kept }
        let identity = Age.Identity.generate()
        try calls.write(Data((identity.encoded + "\n").utf8))
        return identity
    }

    func add(_ added: [Age.Identity]) async throws {
        let kept = try calls.read().map { AgeKeyFile.identities(in: String(decoding: $0, as: UTF8.self)) } ?? []
        try calls.write(Data(AgeKeyFile.joined(kept, added).map { $0.encoded + "\n" }.joined().utf8))
    }
}

struct KeyItemUnreadable: LocalizedError {
    var errorDescription: String? { "The Keychain item for encrypted notes holds no key Margin can read." }
}

extension KeychainEncryptionKeys.Calls {
    private static let service = "com.tayler.margin.encryption"
    private static let account = "identity"
    private static var item: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }

    static let system = Self(
        read: {
            var query = item
            query[kSecReturnData as String] = true
            query[kSecMatchLimit as String] = kSecMatchLimitOne
            var found: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &found)
            if status == errSecItemNotFound { return nil }
            guard status == errSecSuccess, let data = found as? Data else {
                throw NSError(domain: NSOSStatusErrorDomain, code: Int(status), userInfo: [NSLocalizedDescriptionKey: "Margin could not read the key for encrypted notes from the Keychain."])
            }
            return data
        },
        write: { data in
            var status = SecItemUpdate(item as CFDictionary, [kSecValueData as String: data] as CFDictionary)
            if status == errSecItemNotFound {
                var added = item
                added[kSecAttrLabel as String] = "Margin encrypted notes"
                added[kSecValueData as String] = data
                status = SecItemAdd(added as CFDictionary, nil)
            }
            guard status == errSecSuccess else {
                throw NSError(domain: NSOSStatusErrorDomain, code: Int(status), userInfo: [NSLocalizedDescriptionKey: "Margin could not keep the key for encrypted notes in the Keychain."])
            }
        },
        ask: { reason in
            let context = LAContext()
            do {
                _ = try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
            } catch let refused as LAError where [.userCancel, .appCancel, .systemCancel, .authenticationFailed, .userFallback].contains(refused.code) {
                throw CocoaError(.userCancelled)
            }
        }
    )
}

/// A key store in memory, for tests and previews, that can refuse as a cancelled Touch ID would.
final class MemoryEncryptionKeys: EncryptionKeyStore, @unchecked Sendable {
    private let lock = NSLock()
    private var kept: [Age.Identity]
    private var refusing = false
    /// How many times a reader asked, which is how often a real store would ask for Touch ID.
    private var asked = 0

    init(_ identity: Age.Identity? = nil) {
        kept = identity.map { [$0] } ?? []
    }

    var asks: Int { lock.withLock { asked } }

    func refuse(_ refuse: Bool) {
        lock.withLock { refusing = refuse }
    }

    func identities() async throws -> [Age.Identity] {
        try lock.withLock {
            guard !kept.isEmpty else { return [] }
            asked += 1
            if refusing { throw CocoaError(.userCancelled) }
            return kept
        }
    }

    func make() async throws -> Age.Identity {
        lock.withLock {
            if let first = kept.first { return first }
            let made = Age.Identity.generate()
            kept = [made]
            return made
        }
    }

    func add(_ added: [Age.Identity]) async throws {
        lock.withLock {
            kept = AgeKeyFile.joined(kept, added)
        }
    }
}
