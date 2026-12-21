import Foundation

/// PostgreSQL over its own wire protocol, on Network.framework and CryptoKit (M27.1's pick). A
/// read-only connection holds twice, as a session can lift the first (SPEC "Databases").
final class PostgresDriver: DatabaseDriver, @unchecked Sendable {
    typealias Transport = DatabaseTransport

    private struct Session {
        let wire: PostgresWire
        let process: UInt32
        let secret: UInt32
    }

    private struct Target {
        var connection: Connection
        var password: String?
    }

    private struct Step {
        var columns: [String] = []
        var rows: [[String?]] = []
        var tag: String?
        var failure: DatabaseFailure?
        var status = UInt8(ascii: "I")

        func result(limit: Int) -> QueryResult {
            var result = QueryResult(columns: columns, rows: Array(rows.prefix(limit)), truncated: rows.count > limit)
            if columns.isEmpty { result.affected = tag.flatMap { PostgresBackend.affected($0) } ?? 0 }
            return result
        }
    }

    private static let inTransaction = UInt8(ascii: "T")
    private static let idle = UInt8(ascii: "I")
    /// Taken after BEGIN and after every statement. Its snapshot stops `SET TRANSACTION READ WRITE`,
    /// which PostgreSQL allows until a transaction's first one, and its status byte shows a COMMIT.
    private static let holdCheck = "SELECT pg_catalog.current_setting('transaction_read_only')"
    private static let ended = DatabaseFailure.refused("A statement here ended the read-only transaction, so Margin stopped the run there")

    let transport: Transport
    /// Every call on a session runs here, one at a time. Only a cancel and a stop run off it.
    private let queue = DispatchQueue(label: "com.tayler.margin.postgres")
    private let lock = NSLock()
    private var session: Session?
    /// The number of the run in progress, or 0.
    private var running = 0
    private var runs = 0
    private var stopped: DatabaseFailure?
    /// The last cancel request, which the next run waits for, since one that lands after its run
    /// ended would stop the next run's statement.
    private var cancelling: DispatchGroup?
    /// Read and written on the queue alone.
    private var target: Target?

    init(transport: Transport = .standard) {
        self.transport = transport
    }

    deinit {
        session?.wire.close()
    }

    static func usesTLS(host: String, transport: Transport) -> Bool {
        transport.loopbackTLS || !PostgresHost.isLoopback(host)
    }

    private func onQueue<Value: Sendable>(_ work: @escaping @Sendable () throws -> Value) async throws -> Value {
        try await withCheckedThrowingContinuation { done in
            queue.async { done.resume(with: Result(catching: work)) }
        }
    }

    private static func seconds(_ duration: Duration) -> Double {
        Double(duration.components.seconds) + Double(duration.components.attoseconds) / 1e18
    }

    func open(_ connection: Connection, password: String?) async throws {
        try await onQueue { [self] in
            target = Target(connection: connection, password: password)
            _ = try connect()
        }
    }

    private func connect() throws -> Session {
        guard let target else { throw DatabaseFailure.notOpen }
        let connection = target.connection
        let host = connection.host.trimmingCharacters(in: .whitespaces)
        guard !host.isEmpty else { throw DatabaseFailure.refused("A PostgreSQL connection needs a host") }
        guard let user = connection.user, !user.isEmpty else { throw DatabaseFailure.refused("A PostgreSQL connection needs a user") }
        let port = connection.port ?? DatabaseEngine.postgresql.defaultPort ?? 5432
        guard (1...65_535).contains(port) else { throw DatabaseFailure.refused("\(port) is not a port") }
        let wire = PostgresWire(host: host, port: port, tls: Self.usesTLS(host: host, transport: transport), anchors: transport.trusted, through: transport.through)
        // A host that takes the connection and never answers would otherwise hold the sign-in forever.
        let late = Flag()
        let alarm = DispatchWorkItem {
            late.raise()
            wire.close()
        }
        DispatchQueue.global().asyncAfter(deadline: .now() + 10, execute: alarm)
        defer { alarm.cancel() }
        do {
            try wire.open(within: 10)
            var parameters = [("user", user), ("database", connection.database), ("application_name", "Margin"), ("client_encoding", "UTF8")]
            if !connection.allowWrites { parameters.append(("default_transaction_read_only", "on")) }
            try wire.send(PostgresFrontend.startup(parameters))
            let key = try login(wire, password: target.password)
            let fresh = Session(wire: wire, process: key.process, secret: key.secret)
            let old = lock.withLock { () -> Session? in
                defer { session = fresh }
                return session
            }
            old?.wire.close()
            return fresh
        } catch {
            wire.close()
            if late.raised { throw DatabaseFailure.refused("\(host) did not finish signing in within 10 seconds") }
            throw error
        }
    }

    private func login(_ wire: PostgresWire, password: String?) throws -> (process: UInt32, secret: UInt32) {
        var client: SCRAMClient?
        var serverFinal: String?
        var proven = false
        var key: (process: UInt32, secret: UInt32) = (0, 0)
        while true {
            let (type, body) = try wire.message()
            var reader = PostgresReader(body)
            switch type {
            case UInt8(ascii: "E"):
                throw DatabaseFailure.refused(PostgresBackend.fields(body)[UInt8(ascii: "M")] ?? "The server refused the sign-in")
            case UInt8(ascii: "R"):
                switch try reader.int32() {
                case 0:
                    // A server that starts SCRAM must finish it, or anyone could answer for it.
                    if client != nil, !proven { throw DatabaseFailure.refused("The server ended the sign-in without proving it holds this password") }
                case 10:
                    var mechanisms: [String] = []
                    while let name = try? reader.text(), !name.isEmpty { mechanisms.append(name) }
                    guard mechanisms.contains("SCRAM-SHA-256") else { throw DatabaseFailure.refused("This server offers \(mechanisms.joined(separator: ", ")), and Margin signs in with SCRAM-SHA-256") }
                    guard password != nil else { throw DatabaseFailure.refused("This connection needs a password") }
                    let started = SCRAMClient(nonce: SCRAMClient.newNonce())
                    client = started
                    try wire.send(PostgresFrontend.saslInitial("SCRAM-SHA-256", started.first))
                case 11:
                    guard let client, let password else { throw PostgresReader.damaged }
                    let reply = try client.final(serverFirst: String(decoding: reader.rest(), as: UTF8.self), password: password)
                    serverFinal = reply.serverFinal
                    try wire.send(PostgresFrontend.saslResponse(reply.message))
                case 12:
                    guard let serverFinal, String(decoding: reader.rest(), as: UTF8.self) == serverFinal else { throw DatabaseFailure.refused("The server could not prove it holds this password") }
                    proven = true
                case 3:
                    throw DatabaseFailure.refused("This server asks for the password in plain text, which Margin does not send")
                case 5:
                    throw DatabaseFailure.refused("This server asks for an MD5 password, which Margin does not send. Store the role's password with scram-sha-256")
                default:
                    throw DatabaseFailure.refused("This server asks for a sign-in Margin does not speak")
                }
            case UInt8(ascii: "K"):
                key = (UInt32(bitPattern: try reader.int32()), UInt32(bitPattern: try reader.int32()))
            case UInt8(ascii: "Z"):
                wire.status = body.first ?? Self.idle
                return key
            default:
                continue
            }
        }
    }

    /// Reads one statement's answer, through ReadyForQuery. A body Margin cannot read leaves the rest
    /// of the answer unread, so the session goes with it.
    private func read(_ wire: PostgresWire, limit: Int) throws -> Step {
        do {
            return try readAnswer(wire, limit: limit)
        } catch {
            if error as? DatabaseFailure == PostgresReader.damaged { wire.close() }
            throw error
        }
    }

    private func readAnswer(_ wire: PostgresWire, limit: Int) throws -> Step {
        var step = Step()
        while true {
            let (type, body) = try wire.message()
            switch type {
            case UInt8(ascii: "T"):
                step.columns = try PostgresBackend.columns(body)
            case UInt8(ascii: "D"):
                if step.rows.count <= limit { step.rows.append(try PostgresBackend.row(body)) }
            case UInt8(ascii: "C"):
                var reader = PostgresReader(body)
                step.tag = try reader.text()
            case UInt8(ascii: "E"):
                step.failure = .refused(PostgresBackend.fields(body)[UInt8(ascii: "M")] ?? "The server refused this")
            case UInt8(ascii: "G"):
                // The server ignores Sync while it waits for COPY data, so it would wait for the clock.
                try wire.send(PostgresFrontend.copyFail("Margin sends no COPY data"))
            case UInt8(ascii: "Z"):
                step.status = body.first ?? Self.idle
                wire.status = step.status
                return step
            default:
                continue
            }
        }
    }

    private func expect(_ wire: PostgresWire, _ sql: String) throws {
        try wire.send(PostgresFrontend.extended(sql, maxRows: 0))
        if let failure = try read(wire, limit: 0).failure { throw failure }
    }

    private func holds(_ check: Step) -> Bool {
        check.failure == nil && check.status == Self.inTransaction && check.rows == [["on"]]
    }

    private func execute(_ wire: PostgresWire, _ sql: String, limit: Int, timeout: Duration, readOnly: Bool) throws -> QueryResult {
        let statements = PostgresScript.statements(sql)
        if readOnly, let reason = statements.lazy.compactMap(PostgresScript.refusal).first { throw DatabaseFailure.refused(reason) }
        // The server's limit sits a second past Margin's, so Margin's clock speaks first, and the
        // server still stops a statement Margin lost hold of.
        try expect(wire, "SET statement_timeout = \(Int(Self.seconds(timeout) * 1000) + 1000)")
        var result = QueryResult()
        do {
            if readOnly {
                try wire.send(PostgresFrontend.extended("BEGIN TRANSACTION READ ONLY", maxRows: 0) + PostgresFrontend.extended(Self.holdCheck, maxRows: 1))
                let begun = try read(wire, limit: 0)
                let check = try read(wire, limit: 1)
                if let failure = begun.failure ?? check.failure { throw failure }
                guard holds(check) else { throw Self.ended }
            }
            for statement in statements {
                // Each statement goes alone, so nothing can follow a SET in the same Parse, and the
                // check goes with it, so the next statement waits for its answer.
                try wire.send(PostgresFrontend.extended(statement, maxRows: limit + 1) + (readOnly ? PostgresFrontend.extended(Self.holdCheck, maxRows: 1) : Data()))
                let step = try read(wire, limit: limit)
                let check = readOnly ? try read(wire, limit: 1) : nil
                if let failure = step.failure { throw failure }
                result = step.result(limit: limit)
                if let check, !holds(check) { throw Self.ended }
            }
        } catch {
            if wire.isOpen, wire.status != Self.idle { try? expect(wire, "ROLLBACK") }
            throw error
        }
        if readOnly { try expect(wire, "ROLLBACK") } else if wire.status != Self.idle {
            try expect(wire, "ROLLBACK")
            throw DatabaseFailure.refused("This left a transaction open, so Margin rolled it back. End it with COMMIT in the same block to keep it")
        }
        return result
    }

    func run(_ sql: String, limit: Int, timeout: Duration) async throws -> QueryResult {
        try await onQueue { [self] in
            guard let target else { throw DatabaseFailure.notOpen }
            // A request gives up within seven seconds, five to connect and two to be read.
            _ = lock.withLock { cancelling }?.wait(timeout: .now() + 10)
            let held = lock.withLock { session }
            let current = try held.flatMap { $0.wire.isOpen ? $0 : nil } ?? connect()
            let run = lock.withLock { () -> Int in
                runs += 1
                running = runs
                stopped = nil
                return runs
            }
            let clock = DispatchWorkItem { [weak self] in self?.stop(.timedOut, run: run) }
            DispatchQueue.global().asyncAfter(deadline: .now() + Self.seconds(timeout), execute: clock)
            defer {
                clock.cancel()
                lock.withLock { running = 0 }
            }
            do {
                return try execute(current.wire, sql, limit: limit, timeout: timeout, readOnly: !target.connection.allowWrites)
            } catch {
                // A session where a statement ended the hold may carry what it set, so it goes.
                if error as? DatabaseFailure == Self.ended { current.wire.close() }
                if let reason = lock.withLock({ stopped }) { throw reason }
                throw error
            }
        }
    }

    /// Asks the server to stop the run in progress, over a second connection as PostgreSQL requires.
    /// A server that never answers loses the session five seconds later instead.
    private func stop(_ reason: DatabaseFailure, run: Int? = nil) {
        let sent = DispatchGroup()
        guard let (held, current) = lock.withLock({ () -> (Session, Int)? in
            guard running != 0, run == nil || run == running, stopped == nil, let session else { return nil }
            stopped = reason
            sent.enter()
            cancelling = sent
            return (session, running)
        }) else { return }
        let anchors = transport.trusted
        let transport = transport
        DispatchQueue.global().async {
            defer { sent.leave() }
            transport.pauseBeforeCancel()
            let line = PostgresWire(host: held.wire.host, port: held.wire.port, tls: held.wire.tls, anchors: anchors, through: transport.through)
            if (try? line.open(within: 5)) != nil, (try? line.send(PostgresFrontend.cancel(process: held.process, secret: held.secret))) != nil {
                line.drain(within: 2)
            }
            line.close()
        }
        DispatchQueue.global().asyncAfter(deadline: .now() + 5) { [weak self] in
            guard let self, lock.withLock({ running == current }) else { return }
            held.wire.close()
        }
    }

    func cancel() async {
        stop(.cancelled)
    }

    /// Enum types, then tables with their columns and constraints, then the indexes no constraint
    /// made, each as one statement, read from the catalog. PostgreSQL has no `sqlite_master`, and
    /// the app has no `pg_dump`. Views, functions and triggers stay out, as Import Schema promises.
    private static let schemaQuery = #"""
        WITH spaces AS (
          SELECT oid, nspname FROM pg_catalog.pg_namespace
          WHERE nspname NOT IN ('pg_catalog', 'information_schema') AND nspname NOT LIKE 'pg\_%'
        ), tables AS (
          SELECT c.oid, c.relname, c.relkind, s.nspname FROM pg_catalog.pg_class c JOIN spaces s ON s.oid = c.relnamespace
          WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
        )
        SELECT statement FROM (
          SELECT 0 AS phase, s.nspname AS space, t.typname AS name,
            format('CREATE TYPE %s AS ENUM (%s);', t.oid::pg_catalog.regtype, string_agg(pg_catalog.quote_literal(e.enumlabel), ', ' ORDER BY e.enumsortorder)) AS statement
          FROM pg_catalog.pg_type t JOIN spaces s ON s.oid = t.typnamespace JOIN pg_catalog.pg_enum e ON e.enumtypid = t.oid
          GROUP BY s.nspname, t.typname, t.oid
          UNION ALL
          SELECT 1, t.nspname, t.relname,
            format(E'CREATE TABLE %s (\n%s\n)%s;', t.oid::pg_catalog.regclass,
              (SELECT string_agg('  ' || item, E',\n' ORDER BY part, place, item) FROM (
                SELECT 0 AS part, a.attnum AS place,
                  format('%I %s', a.attname, CASE WHEN serial THEN CASE a.atttypid WHEN 'int2'::pg_catalog.regtype THEN 'smallserial' WHEN 'int8'::pg_catalog.regtype THEN 'bigserial' ELSE 'serial' END
                                                  ELSE pg_catalog.format_type(a.atttypid, a.atttypmod) END)
                  || CASE a.attidentity WHEN 'a' THEN ' GENERATED ALWAYS AS IDENTITY' WHEN 'd' THEN ' GENERATED BY DEFAULT AS IDENTITY' ELSE '' END
                  || CASE WHEN a.attgenerated = 's' THEN ' GENERATED ALWAYS AS (' || pg_catalog.pg_get_expr(d.adbin, d.adrelid) || ') STORED'
                          WHEN d.adbin IS NOT NULL AND NOT serial THEN ' DEFAULT ' || pg_catalog.pg_get_expr(d.adbin, d.adrelid) ELSE '' END
                  || CASE WHEN a.attnotnull AND NOT serial THEN ' NOT NULL' ELSE '' END AS item
                FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                -- A serial column's sequence belongs to it, so it reads back as the serial it was written as.
                CROSS JOIN LATERAL (SELECT a.attidentity = '' AND d.adbin IS NOT NULL AND a.atttypid IN ('int2'::pg_catalog.regtype, 'int4'::pg_catalog.regtype, 'int8'::pg_catalog.regtype)
                  AND pg_catalog.pg_get_expr(d.adbin, d.adrelid) LIKE 'nextval(%'
                  AND pg_catalog.pg_get_serial_sequence(t.oid::pg_catalog.regclass::text, a.attname) IS NOT NULL AS serial) AS kind
                WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
                UNION ALL
                SELECT 1, pg_catalog.strpos('pufcx', k.contype::text), format('CONSTRAINT %I %s', k.conname, pg_catalog.pg_get_constraintdef(k.oid))
                FROM pg_catalog.pg_constraint k WHERE k.conrelid = t.oid AND k.contype IN ('p', 'u', 'c', 'f', 'x')
              ) AS items),
              CASE WHEN t.relkind = 'p' THEN ' PARTITION BY ' || pg_catalog.pg_get_partkeydef(t.oid) ELSE '' END)
          FROM tables t
          UNION ALL
          SELECT 2, t.nspname, c.relname, pg_catalog.pg_get_indexdef(i.indexrelid) || ';'
          FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid JOIN tables t ON t.oid = i.indrelid
          WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint k WHERE k.conindid = i.indexrelid AND k.contype IN ('p', 'u', 'x'))
        ) AS statements
        ORDER BY phase, space, name
        """#

    func schema() async throws -> String {
        let result = try await run(Self.schemaQuery, limit: 100_000, timeout: .seconds(30))
        return result.rows.compactMap { $0.first ?? nil }.map { "\($0)\n" }.joined()
    }
}
