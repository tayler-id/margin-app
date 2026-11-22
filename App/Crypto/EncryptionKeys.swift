import Foundation
import LocalAuthentication
import Security

/// Where this Mac's age identity for encrypted notes is kept (M42.31, D60).
protocol EncryptionKeyStore: Sendable {
    /// The identity, which may ask the user first, such as for Touch ID. Nil when none was made yet.
    func identity() async throws -> Age.Identity?
    /// Makes and keeps a new identity, for the first note this Mac encrypts.
    func make() async throws -> Age.Identity
}

/// Why Margin has no key to open an encrypted note with.
struct EncryptionKeyMissing: LocalizedError {
    var errorDescription: String? { "This Mac has no key for encrypted notes. Import one with Import Encryption Key…" }
}

/// The key as a generic password in the login keychain, then Touch ID or the login password through
/// LocalAuthentication before Margin uses it. An item Touch ID guards itself needs the data
/// protection keychain, whose access groups need a provisioning profile, and Margin's Developer ID
/// build carries none (TN3137). Margin made the item, so its access list lets Margin read it without
/// the keychain asking, and any other app is asked about.
struct KeychainEncryptionKeys: EncryptionKeyStore {
    struct Calls: Sendable {
        var read: @Sendable () throws -> Data?
        var add: @Sendable (Data) throws -> Void
        var ask: @Sendable (String) async throws -> Void
    }

    var calls: Calls

    init(calls: Calls = .system) {
        self.calls = calls
    }

    func identity() async throws -> Age.Identity? {
        guard let data = try calls.read() else { return nil }
        try await calls.ask("open your encrypted notes")
        guard let identity = Age.Identity(encoded: String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)) else {
            throw KeyItemUnreadable()
        }
        return identity
    }

    func make() async throws -> Age.Identity {
        let identity = Age.Identity.generate()
        try calls.add(Data(identity.encoded.utf8))
        return identity
    }
}

struct KeyItemUnreadable: LocalizedError {
    var errorDescription: String? { "The Keychain item for encrypted notes holds no key Margin can read." }
}

extension KeychainEncryptionKeys.Calls {
    private static let service = "com.tayler.margin.encryption"
    private static let account = "identity"

    static let system = Self(
        read: {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account,
                kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne,
            ]
            var found: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &found)
            if status == errSecItemNotFound { return nil }
            guard status == errSecSuccess, let data = found as? Data else {
                throw NSError(domain: NSOSStatusErrorDomain, code: Int(status), userInfo: [NSLocalizedDescriptionKey: "Margin could not read the key for encrypted notes from the Keychain."])
            }
            return data
        },
        add: { data in
            let item: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account,
                kSecAttrLabel as String: "Margin encrypted notes", kSecValueData as String: data,
            ]
            let status = SecItemAdd(item as CFDictionary, nil)
            guard status == errSecSuccess else {
                throw NSError(domain: NSOSStatusErrorDomain, code: Int(status), userInfo: [NSLocalizedDescriptionKey: "Margin could not keep a key for encrypted notes in the Keychain."])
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
    private var kept: Age.Identity?
    private var refusing = false
    /// How many times a reader asked, which is how often a real store would ask for Touch ID.
    private var asked = 0

    init(_ identity: Age.Identity? = nil) {
        kept = identity
    }

    var asks: Int { lock.withLock { asked } }

    func refuse(_ refuse: Bool) {
        lock.withLock { refusing = refuse }
    }

    func identity() async throws -> Age.Identity? {
        try lock.withLock {
            asked += 1
            if refusing { throw CocoaError(.userCancelled) }
            return kept
        }
    }

    func make() async throws -> Age.Identity {
        lock.withLock {
            let made = Age.Identity.generate()
            kept = made
            return made
        }
    }
}
