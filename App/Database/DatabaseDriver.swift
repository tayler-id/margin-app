import Foundation

struct QueryResult: Equatable, Sendable {
    var columns: [String] = []
    var rows: [[String?]] = []
    /// More rows waited past the limit.
    var truncated = false
    /// Rows a statement changed, when it returned none.
    var affected: Int?
}

enum DatabaseFailure: Error, Equatable {
    /// What the database itself said.
    case refused(String)
    case timedOut
    case cancelled
    case notOpen
}

enum DatabaseDrivers {
    /// Nil for an engine Margin cannot reach yet.
    static func make(_ connection: Connection) -> (any DatabaseDriver)? {
        switch connection.engine {
        case .sqlite: SQLiteDriver()
        case .postgresql: PostgresDriver()
        case .mysql: nil
        }
    }
}

protocol DatabaseDriver: Sendable {
    func open(_ connection: Connection, password: String?) async throws
    func run(_ sql: String, limit: Int, timeout: Duration) async throws -> QueryResult
    func cancel() async
    func schema() async throws -> String
}
