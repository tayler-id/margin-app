import Foundation
import Security

/// Where the Anthropic key lives. Nothing else holds it (SPEC "AI").
protocol KeyStore: Sendable {
    func read() -> String?
    func write(_ key: String) throws
    func delete() throws
}

struct KeychainStore: KeyStore {
    struct Failure: Error, Equatable {
        let status: OSStatus
    }

    static let anthropic = "com.tayler.margin.anthropic"

    /// The Keychain service its item lives under: Claude's, or a hosted provider's own (M41.15).
    let service: String

    init(service: String = KeychainStore.anthropic) {
        self.service = service
    }

    /// The one item Margin keeps for a service.
    static func query(service: String = KeychainStore.anthropic) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "api-key"]
    }

    func read() -> String? {
        var query = Self.query(service: service)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func write(_ key: String) throws {
        try delete()
        var item = Self.query(service: service)
        item[kSecValueData as String] = Data(key.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlocked
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw Failure(status: status) }
    }

    func delete() throws {
        let status = SecItemDelete(Self.query(service: service) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure(status: status) }
    }
}

/// A key in memory, for tests and isolated runs, which never touch the user's Keychain.
final class MemoryKeyStore: KeyStore, @unchecked Sendable {
    private let lock = NSLock()
    private var key: String?

    init(_ key: String? = nil) {
        self.key = key
    }

    func read() -> String? { lock.withLock { key } }
    func write(_ key: String) { lock.withLock { self.key = key } }
    func delete() { lock.withLock { key = nil } }
}
