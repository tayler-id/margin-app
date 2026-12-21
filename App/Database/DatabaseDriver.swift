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
    /// The engine's driver, or for a server connection that names an SSH host, one that goes through it (D48).
    static func make(_ connection: Connection) -> any DatabaseDriver {
        let engine = connection.engine
        guard engine != .sqlite, connection.ssh?.trimmingCharacters(in: .whitespaces).isEmpty == false else { return direct(engine, transport: .standard) }
        return TunneledDriver(openTunnel: { try await SSHTunnel.open($0) }, makeDriver: { through(engine, port: $0) })
    }

    /// The engine's driver, dialing a tunnel's port on this Mac.
    static func through(_ engine: DatabaseEngine, port: Int) -> any DatabaseDriver {
        var transport = DatabaseTransport.standard
        transport.through = port
        return direct(engine, transport: transport)
    }

    static func direct(_ engine: DatabaseEngine, transport: DatabaseTransport) -> any DatabaseDriver {
        switch engine {
        case .sqlite: SQLiteDriver()
        case .postgresql: PostgresDriver(transport: transport)
        case .mysql: MySQLDriver(transport: transport)
        }
    }
}

protocol DatabaseDriver: Sendable {
    func open(_ connection: Connection, password: String?) async throws
    func run(_ sql: String, limit: Int, timeout: Duration) async throws -> QueryResult
    func cancel() async
    func schema() async throws -> String
}
