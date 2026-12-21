import Foundation

// The database bridge's value types, which the phone compiles with the bridge (M37.4) while the
// connections and drivers stay on the Mac (D55).

enum DatabaseEngine: String, Codable, CaseIterable, Sendable { case sqlite, postgresql, mysql }

/// Named so it does not collide with SwiftUI's `Environment`.
enum DatabaseEnvironment: String, Codable, CaseIterable, Sendable { case development, test, production }

struct QueryTargetInfo: Codable, Equatable, Sendable {
    var name: String
    var engine: DatabaseEngine
    var environment: DatabaseEnvironment
    var allowWrites: Bool
}

/// The reply to queryTarget. No target means no connection of that name on this Mac.
struct QueryTargetReply: Codable, Equatable, Sendable {
    var target: QueryTargetInfo?
    /// Why native could not look the connection up, as when connections.json is damaged.
    var problem: String?
}

/// The reply to runQuery.
struct QueryReply: Codable, Equatable, Sendable {
    var columns: [String] = []
    var rows: [[String?]] = []
    var truncated = false
    var affected: Int?
    var failure: String?
}

/// The reply to importSchema: the connection's tables and indexes as DDL, or why not.
struct SchemaReply: Codable, Equatable, Sendable {
    var sql: String?
    var engine: DatabaseEngine?
    var failure: String?
}
