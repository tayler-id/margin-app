import Foundation
import SQLite3

/// SQLite through the system library. A connection is read-only unless its writes switch is on, and
/// SQLite itself enforces that (SPEC "Databases").
final class SQLiteDriver: DatabaseDriver, @unchecked Sendable {
    /// Every call on the handle runs here, one at a time. Only `sqlite3_interrupt` runs off it.
    private let queue = DispatchQueue(label: "com.tayler.margin.sqlite")
    private let lock = NSLock()
    private var handle: OpaquePointer?
    private var running = false
    private var stopped: DatabaseFailure?

    deinit {
        sqlite3_close_v2(handle)
    }

    private func onQueue<Value: Sendable>(_ work: @escaping @Sendable () throws -> Value) async throws -> Value {
        try await withCheckedThrowingContinuation { done in
            queue.async { done.resume(with: Result(catching: work)) }
        }
    }

    private static func message(_ db: OpaquePointer?) -> String {
        sqlite3_errmsg(db).map { String(cString: $0) } ?? "SQLite refused this."
    }

    func open(_ connection: Connection, password: String?) async throws {
        let writes = connection.allowWrites
        let path = connection.database
        try await onQueue { [self] in
            var opened: OpaquePointer?
            // Neither flag asks for SQLITE_OPEN_CREATE, so a mistyped path makes no file.
            let status = sqlite3_open_v2(path, &opened, writes ? SQLITE_OPEN_READWRITE : SQLITE_OPEN_READONLY, nil)
            guard status == SQLITE_OK, let opened else {
                let reason = Self.message(opened)
                sqlite3_close_v2(opened)
                throw DatabaseFailure.refused(reason)
            }
            if !writes {
                sqlite3_exec(opened, "PRAGMA query_only = ON", nil, nil, nil)
                // ATTACH and VACUUM INTO each open a second file, which a read-only handle would not cover.
                sqlite3_limit(opened, SQLITE_LIMIT_ATTACHED, 0)
            }
            lock.withLock {
                sqlite3_close_v2(handle)
                handle = opened
            }
        }
    }

    /// Interrupts what is running, and records why, so the query can say which it was.
    private func stop(_ reason: DatabaseFailure) {
        lock.withLock {
            guard running, stopped == nil, let handle else { return }
            stopped = reason
            sqlite3_interrupt(handle)
        }
    }

    func cancel() async {
        stop(.cancelled)
    }

    private static func text(_ statement: OpaquePointer?, _ column: Int32) -> String? {
        switch sqlite3_column_type(statement, column) {
        case SQLITE_NULL: return nil
        case SQLITE_BLOB: return "\(sqlite3_column_bytes(statement, column)) bytes"
        default: return sqlite3_column_text(statement, column).map { String(cString: $0) }
        }
    }

    private func execute(_ db: OpaquePointer, _ sql: String, limit: Int) throws -> QueryResult {
        var result = QueryResult()
        try sql.withCString { start in
            var next: UnsafePointer<CChar>? = start
            while let cursor = next, cursor.pointee != 0 {
                var statement: OpaquePointer?
                var rest: UnsafePointer<CChar>?
                guard sqlite3_prepare_v2(db, cursor, -1, &statement, &rest) == SQLITE_OK else { throw DatabaseFailure.refused(Self.message(db)) }
                next = rest
                // Blank text or a comment compiles to no statement.
                guard let statement else { continue }
                defer { sqlite3_finalize(statement) }
                result = try step(db, statement, limit: limit)
            }
        }
        return result
    }

    private func step(_ db: OpaquePointer, _ statement: OpaquePointer, limit: Int) throws -> QueryResult {
        var result = QueryResult()
        let count = sqlite3_column_count(statement)
        result.columns = (0..<count).map { sqlite3_column_name(statement, $0).map { String(cString: $0) } ?? "" }
        while true {
            let status = sqlite3_step(statement)
            if status == SQLITE_DONE { break }
            guard status == SQLITE_ROW else { throw DatabaseFailure.refused(Self.message(db)) }
            if result.rows.count == limit {
                result.truncated = true
                break
            }
            result.rows.append((0..<count).map { Self.text(statement, $0) })
        }
        if count == 0 { result.affected = Int(sqlite3_changes(db)) }
        return result
    }

    func run(_ sql: String, limit: Int, timeout: Duration) async throws -> QueryResult {
        try await onQueue { [self] in
            guard let db = lock.withLock({ () -> OpaquePointer? in
                running = handle != nil
                stopped = nil
                return handle
            }) else { throw DatabaseFailure.notOpen }
            let clock = DispatchWorkItem { [weak self] in self?.stop(.timedOut) }
            DispatchQueue.global().asyncAfter(deadline: .now() + Double(timeout.components.seconds) + Double(timeout.components.attoseconds) / 1e18, execute: clock)
            defer {
                clock.cancel()
                lock.withLock { running = false }
            }
            // The handle stays cached, so a transaction a block leaves open would hold every later
            // run and lock other programs out of the file. An interrupt ends a statement, not it.
            let ended = { () -> Bool in
                guard sqlite3_get_autocommit(db) == 0 else { return false }
                sqlite3_exec(db, "ROLLBACK", nil, nil, nil)
                return true
            }
            do {
                let result = try execute(db, sql, limit: limit)
                if ended() { throw DatabaseFailure.refused("This left a transaction open, so Margin rolled it back. End it with COMMIT in the same block to keep it") }
                return result
            } catch {
                _ = ended()
                // An interrupt reads as a failed step, and why it stopped is the better answer.
                if let reason = lock.withLock({ stopped }) { throw reason }
                throw error
            }
        }
    }

    /// Tables and indexes only, as Import Schema promises. A view or trigger would read back as a
    /// statement Margin cannot check, and a trigger's body holds semicolons of its own.
    func schema() async throws -> String {
        let result = try await run("SELECT sql FROM sqlite_master WHERE type IN ('table', 'index') AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid", limit: 100_000, timeout: .seconds(30))
        return result.rows.compactMap { $0.first ?? nil }.map { "\($0);\n" }.joined()
    }
}
