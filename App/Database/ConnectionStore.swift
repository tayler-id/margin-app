import Foundation

enum DatabaseEngine: String, Codable, CaseIterable, Sendable { case sqlite, postgresql, mysql }

/// Named so it does not collide with SwiftUI's `Environment`.
enum DatabaseEnvironment: String, Codable, CaseIterable, Sendable { case development, test, production }

/// A connection, with no secret in it. A password lives only in `ConnectionPasswords`.
struct Connection: Codable, Equatable, Identifiable, Sendable {
    let id: UUID
    var name: String
    var engine: DatabaseEngine
    var host: String
    var port: Int?
    var database: String
    var user: String?
    var environment: DatabaseEnvironment
    var allowWrites = false
}

protocol ConnectionPasswords: Sendable {
    func read(_ id: UUID) -> String?
    func write(_ password: String, for id: UUID) throws
    func delete(_ id: UUID) throws
}

final class MemoryPasswords: ConnectionPasswords, @unchecked Sendable {
    private let lock = NSLock()
    private var held: [UUID: String] = [:]
    func read(_ id: UUID) -> String? { lock.withLock { held[id] } }
    func write(_ password: String, for id: UUID) throws { lock.withLock { held[id] = password } }
    func delete(_ id: UUID) throws { _ = lock.withLock { held.removeValue(forKey: id) } }
}

struct KeychainPasswords: ConnectionPasswords {
    struct Failure: Error, Equatable {
        let status: OSStatus
    }

    /// Security's calls, so a test can stand in for the Keychain and never touch the user's.
    struct Calls: @unchecked Sendable {
        var add: (CFDictionary) -> OSStatus = { SecItemAdd($0, nil) }
        var update: (CFDictionary, CFDictionary) -> OSStatus = { SecItemUpdate($0, $1) }
        var delete: (CFDictionary) -> OSStatus = { SecItemDelete($0) }
    }

    var calls = Calls()

    static let service = "com.tayler.margin.database"

    /// One item a connection, by its id, so a rename leaves the password where it is.
    static func query(for id: UUID) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: id.uuidString]
    }

    func read(_ id: UUID) -> String? {
        var query = Self.query(for: id)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func write(_ password: String, for id: UUID) throws {
        // The saved password changes in place, so a write that fails leaves it (M27-P3-4).
        let changed = calls.update(Self.query(for: id) as CFDictionary, [kSecValueData as String: Data(password.utf8)] as CFDictionary)
        guard changed == errSecItemNotFound else {
            guard changed == errSecSuccess else { throw Failure(status: changed) }
            return
        }
        var item = Self.query(for: id)
        item[kSecValueData as String] = Data(password.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlocked
        let status = calls.add(item as CFDictionary)
        guard status == errSecSuccess else { throw Failure(status: status) }
    }

    func delete(_ id: UUID) throws {
        let status = calls.delete(Self.query(for: id) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure(status: status) }
    }
}

/// The connections on this Mac, in `connections.json`, which holds no secret (SPEC "Databases").
@MainActor final class ConnectionStore {
    enum Failure: Error, Equatable {
        /// The file exists and cannot be read, so nothing may write over it.
        case damaged
        /// The connection is gone, and its password is still in the Keychain.
        case passwordLeft
        case nameTaken(String)
    }

    private struct Saved: Codable {
        var version = 1
        var connections: [Connection]
    }

    static var standardFile: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Margin/connections.json")
    }

    /// Nil keeps connections in memory, for an isolated run.
    let file: URL?
    let passwords: any ConnectionPasswords
    private var memory: [Connection] = []

    init(file: URL?, passwords: any ConnectionPasswords) {
        self.file = file
        self.passwords = passwords
    }

    func load() throws -> [Connection] {
        guard let file else { return memory }
        guard FileManager.default.fileExists(atPath: file.path) else { return [] }
        guard let data = try? Data(contentsOf: file), let saved = try? JSONDecoder().decode(Saved.self, from: data) else { throw Failure.damaged }
        return saved.connections
    }

    private func save(_ list: [Connection]) throws {
        guard let file else {
            memory = list
            return
        }
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        try encoder.encode(Saved(connections: list)).write(to: file, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }

    private func refuseTaken(_ name: String, in list: [Connection], besides id: UUID) throws {
        if list.contains(where: { $0.id != id && $0.name.caseInsensitiveCompare(name) == .orderedSame }) { throw Failure.nameTaken(name) }
    }

    func add(_ connection: Connection, password: String?) throws {
        var list = try load()
        try refuseTaken(connection.name, in: list, besides: connection.id)
        list.append(connection)
        try save(list)
        if let password { try passwords.write(password, for: connection.id) }
    }

    /// A nil password leaves the one held.
    func update(_ connection: Connection, password: String?) throws {
        var list = try load()
        try refuseTaken(connection.name, in: list, besides: connection.id)
        guard let at = list.firstIndex(where: { $0.id == connection.id }) else { return }
        list[at] = connection
        try save(list)
        if let password { try passwords.write(password, for: connection.id) }
    }

    func remove(_ id: UUID) throws {
        try save(try load().filter { $0.id != id })
        // The connection is gone by now, so a Keychain that keeps its password says that and not that nothing was saved.
        do { try passwords.delete(id) } catch { throw Failure.passwordLeft }
    }

    /// The name a note gives in `connection:`, which means nothing off this Mac.
    func named(_ name: String) throws -> Connection? {
        try load().first { $0.name.caseInsensitiveCompare(name) == .orderedSame }
    }
}
