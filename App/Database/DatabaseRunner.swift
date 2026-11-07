import Foundation

struct QueryTargetInfo: Codable, Equatable, Sendable {
    var name: String
    var engine: DatabaseEngine
    var environment: DatabaseEnvironment
    var allowWrites: Bool
}

/// The reply to queryTarget. No target means no connection of that name on this Mac.
struct QueryTargetReply: Codable, Equatable, Sendable { var target: QueryTargetInfo? }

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

/// Runs what a note asks, and only when the user pressed Run (SPEC "Databases").
@MainActor final class DatabaseRunner {
    private static let rowCap = 1000
    private static let timeout = Duration.seconds(30)

    let store: ConnectionStore
    var makeDriver: (Connection) -> (any DatabaseDriver)? = DatabaseDrivers.make
    /// One open driver for each way a connection runs. A key holds what was opened, so an edit opens a new one.
    private var open: [String: (connection: Connection, driver: any DatabaseDriver)] = [:]

    init(store: ConnectionStore) {
        self.store = store
    }

    func target(named name: String) -> QueryTargetReply {
        guard let found = try? store.named(name) else { return QueryTargetReply() }
        return QueryTargetReply(target: QueryTargetInfo(name: found.name, engine: found.engine, environment: found.environment, allowWrites: found.allowWrites))
    }

    private func driver(for connection: Connection) async throws -> any DatabaseDriver {
        let key = "\(connection.id) \(connection.allowWrites)"
        if let held = open[key], held.connection == connection { return held.driver }
        guard let driver = makeDriver(connection) else { throw DatabaseFailure.refused("Margin cannot reach \(connection.engine.title) yet.") }
        try await driver.open(connection, password: store.passwords.read(connection.id))
        open[key] = (connection, driver)
        return driver
    }

    func run(_ query: RunQuery) async -> QueryReply {
        guard var connection = try? store.named(query.connection) else { return QueryReply(failure: "No connection named \(query.connection) on this Mac.") }
        // The classifier decides when to ask, so a run nobody confirmed cannot write, whatever it said.
        connection.allowWrites = connection.allowWrites && query.confirmed
        do {
            let result = try await driver(for: connection).run(query.sql, limit: Self.rowCap, timeout: Self.timeout)
            return QueryReply(columns: result.columns, rows: result.rows, truncated: result.truncated, affected: result.affected)
        } catch DatabaseFailure.refused(let reason) {
            return QueryReply(failure: reason)
        } catch DatabaseFailure.timedOut {
            return QueryReply(failure: "This ran past 30 seconds, so Margin stopped it.")
        } catch DatabaseFailure.cancelled {
            return QueryReply(failure: "Stopped.")
        } catch {
            return QueryReply(failure: "Margin could not run this.")
        }
    }

    /// Reads a connection's schema for Import Schema, always read-only, as reading changes nothing.
    func schema(named name: String) async -> SchemaReply {
        guard var connection = try? store.named(name) else { return SchemaReply(failure: "No connection named \(name) on this Mac.") }
        connection.allowWrites = false
        do {
            return SchemaReply(sql: try await driver(for: connection).schema(), engine: connection.engine)
        } catch DatabaseFailure.refused(let reason) {
            return SchemaReply(failure: reason)
        } catch DatabaseFailure.timedOut {
            return SchemaReply(failure: "Reading the schema ran past 30 seconds, so Margin stopped it.")
        } catch {
            return SchemaReply(failure: "Margin could not read this schema.")
        }
    }

    func cancel(_ name: String) async {
        guard let connection = try? store.named(name) else { return }
        for (_, held) in open where held.connection.id == connection.id { await held.driver.cancel() }
    }
}
