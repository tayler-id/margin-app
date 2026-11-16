import Foundation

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

/// Runs what a note asks, and only when the user pressed Run (SPEC "Databases").
@MainActor final class DatabaseRunner {
    private static let rowCap = 1000
    private static let timeout = Duration.seconds(30)

    let store: ConnectionStore
    var makeDriver: (Connection) -> any DatabaseDriver = DatabaseDrivers.make
    /// One open driver for each way a connection runs. A key holds what was opened, so an edit opens a new one.
    private var open: [String: (connection: Connection, driver: any DatabaseDriver)] = [:]

    init(store: ConnectionStore) {
        self.store = store
    }

    /// The connection a note names, or what to say when there is none. A damaged file says so,
    /// where it read as no such connection (M27-P3-5).
    private func lookup(_ name: String) -> Result<Connection, Missing> {
        do {
            guard let found = try store.named(name) else { return .failure(Missing(sentence: "No connection named \(name) on this Mac.", damaged: false)) }
            return .success(found)
        } catch {
            return .failure(Missing(sentence: "Margin cannot read connections.json, so it does not know \(name). Settings, under Databases, says why.", damaged: true))
        }
    }

    private struct Missing: Error {
        let sentence: String
        let damaged: Bool
    }

    func target(named name: String) -> QueryTargetReply {
        let found: Connection
        switch lookup(name) {
        case .success(let connection): found = connection
        case .failure(let missing): return QueryTargetReply(problem: missing.damaged ? missing.sentence : nil)
        }
        return QueryTargetReply(target: QueryTargetInfo(name: found.name, engine: found.engine, environment: found.environment, allowWrites: found.allowWrites))
    }

    private func driver(for connection: Connection) async throws -> any DatabaseDriver {
        let key = "\(connection.id) \(connection.allowWrites)"
        if let held = open[key], held.connection == connection { return held.driver }
        let driver = makeDriver(connection)
        try await driver.open(connection, password: store.passwords.read(connection.id))
        open[key] = (connection, driver)
        return driver
    }

    func run(_ query: RunQuery) async -> QueryReply {
        var connection: Connection
        switch lookup(query.connection) {
        case .success(let found): connection = found
        case .failure(let missing): return QueryReply(failure: missing.sentence)
        }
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
        var connection: Connection
        switch lookup(name) {
        case .success(let found): connection = found
        case .failure(let missing): return SchemaReply(failure: missing.sentence)
        }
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

    /// Lets go of the sessions of connections the store no longer holds as they were, so a removed
    /// connection, or one whose writes went off, keeps no session on its server (M27-P3-6). A driver
    /// closes its session as it goes. A read-only session stays through a change to writes alone.
    func prune() {
        let held = (try? store.load()) ?? []
        open = open.filter { _, entry in
            guard var stored = held.first(where: { $0.id == entry.connection.id }) else { return false }
            let writes = stored.allowWrites
            stored.allowWrites = entry.connection.allowWrites
            return stored == entry.connection && (writes || !entry.connection.allowWrites)
        }
    }

    func cancel(_ name: String) async {
        guard let connection = try? store.named(name) else { return }
        for (_, held) in open where held.connection.id == connection.id { await held.driver.cancel() }
    }
}
