import Foundation

/// MySQL and MariaDB over their own wire protocol, on Network.framework and CryptoKit, the pick
/// M27.1 made for PostgreSQL (M27.9). A read-only connection holds three ways: the session's
/// transactions are read-only, each run is one READ ONLY transaction checked after every
/// statement, and a statement that runs stored code is refused, since a procedure can end the
/// transaction and write before any check sees it (SPEC "Databases").
final class MySQLDriver: DatabaseDriver, @unchecked Sendable {
    typealias Transport = DatabaseTransport

    private struct Target {
        var connection: Connection
        var password: String?
    }

    private struct Session {
        let wire: MySQLWire
        let id: UInt32
        let capabilities: UInt32
        let mariaDB: Bool
        /// What a second connection needs to stop this one's query.
        let target: Target

        var deprecateEOF: Bool { capabilities & MySQLCapability.deprecateEOF != 0 }
        /// MariaDB before 11.1 knows the session's read-only setting by its older name alone.
        var readOnlyVariable: String { mariaDB ? "@@session.tx_read_only" : "@@session.transaction_read_only" }
    }

    private struct Step {
        var columns: [String] = []
        var rows: [[String?]] = []
        var affected: UInt64 = 0
        var status: UInt16 = 0
        var failure: DatabaseFailure?

        func result(limit: Int) -> QueryResult {
            var result = QueryResult(columns: columns, rows: Array(rows.prefix(limit)), truncated: rows.count > limit)
            if columns.isEmpty { result.affected = Int(clamping: affected) }
            return result
        }
    }

    private static let ended = DatabaseFailure.refused("A statement here ended the read-only transaction, so Margin stopped the run there")
    private static let readOnlyHeld = MySQLStatus.inTransaction | MySQLStatus.inReadOnlyTransaction

    let transport: Transport
    /// Every call on a session runs here, one at a time. Only a cancel and a stop run off it.
    private let queue = DispatchQueue(label: "com.tayler.margin.mysql")
    private let lock = NSLock()
    private var session: Session?
    /// The number of the run in progress, or 0.
    private var running = 0
    private var runs = 0
    private var stopped: DatabaseFailure?
    /// The last KILL QUERY, which the next run waits for, since one that lands after its run ended
    /// would stop the next run's statement.
    private var cancelling: DispatchGroup?
    /// Read and written on the queue alone.
    private var target: Target?

    init(transport: Transport = .standard) {
        self.transport = transport
    }

    deinit {
        session?.wire.close()
    }

    /// A server off this Mac always gets checked TLS. One on this Mac gets TLS when it offers it,
    /// with any certificate, as no other machine sits between the two, and plain TCP when it offers none.
    static func security(host: String, transport: Transport) -> DatabaseSocket.Security {
        transport.loopbackTLS || !PostgresHost.isLoopback(host) ? .checked(anchors: transport.trusted) : .unchecked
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
        let fresh = try Self.openSession(target, transport: transport)
        let old = lock.withLock { () -> Session? in
            defer { session = fresh }
            return session
        }
        old?.wire.close()
        return fresh
    }

    private static func openSession(_ target: Target, transport: Transport) throws -> Session {
        let connection = target.connection
        let host = connection.host.trimmingCharacters(in: .whitespaces)
        guard !host.isEmpty else { throw DatabaseFailure.refused("A MySQL connection needs a host") }
        guard let user = connection.user, !user.isEmpty else { throw DatabaseFailure.refused("A MySQL connection needs a user") }
        let port = connection.port ?? DatabaseEngine.mysql.defaultPort ?? 3306
        guard (1...65_535).contains(port) else { throw DatabaseFailure.refused("\(port) is not a port") }
        let database = connection.database.trimmingCharacters(in: .whitespaces)
        var security = Self.security(host: host, transport: transport)
        while true {
            let wire = MySQLWire(host: host, port: port, security: security, database: !database.isEmpty, through: transport.through)
            let late = Flag()
            let alarm = DispatchWorkItem {
                late.raise()
                wire.close()
            }
            defer { alarm.cancel() }
            do {
                if let error = wire.socket.connect(within: 10) {
                    if error == DatabaseSocket.noTLS, security == .unchecked {
                        security = .none
                        continue
                    }
                    if let said = wire.box.refusal { throw DatabaseFailure.refused(said) }
                    // TLS waits on the greeting, so a server that takes the connection and stays quiet runs out this clock.
                    if error == .posix(.ETIMEDOUT), wire.box.wasReached { throw DatabaseFailure.refused("\(host) did not finish signing in within 10 seconds") }
                    throw wire.socket.refusal(for: error)
                }
                // A host that takes the connection and never answers would otherwise hold the sign-in forever.
                DispatchQueue.global().asyncAfter(deadline: .now() + 10, execute: alarm)
                let payload: Data
                let asked: UInt32
                let sequence: UInt8
                if let kept = wire.box.greeting {
                    (payload, asked, sequence) = (kept.payload, kept.capabilities, 2)
                } else {
                    payload = try wire.packet().payload
                    asked = MySQLCapability.client(server: try MySQLGreeting.read(payload).capabilities, database: !database.isEmpty, tls: false)
                    sequence = 1
                }
                let greeting = try MySQLGreeting.read(payload)
                try login(wire, greeting: greeting, capabilities: asked, sequence: sequence, user: user, database: database.isEmpty ? nil : database, password: target.password ?? "")
                return Session(wire: wire, id: greeting.connection, capabilities: asked, mariaDB: greeting.version.contains("MariaDB"), target: target)
            } catch {
                wire.close()
                if late.raised { throw DatabaseFailure.refused("\(host) did not finish signing in within 10 seconds") }
                throw error
            }
        }
    }

    private static func noTLS(_ wire: MySQLWire) -> DatabaseFailure {
        .refused("This server wants the whole password, which Margin sends only over TLS, and \(wire.host) offers none")
    }

    /// What a password answers for a sign-in plugin. Only TLS carries a password whole.
    private static func answer(_ plugin: String, _ password: String, _ scramble: Data, wire: MySQLWire) throws -> Data {
        switch plugin {
        case "caching_sha2_password": return MySQLAuth.cachingSHA2(password, scramble: scramble)
        case "mysql_native_password": return MySQLAuth.nativePassword(password, scramble: scramble)
        case "sha256_password":
            guard wire.socket.tls else { throw noTLS(wire) }
            return Data(password.utf8) + [0]
        case "mysql_clear_password": throw DatabaseFailure.refused("This server asks for the password in plain text, which Margin does not send")
        default: throw DatabaseFailure.refused("This server asks for a sign-in Margin does not speak, \(plugin)")
        }
    }

    private static func login(_ wire: MySQLWire, greeting: MySQLGreeting, capabilities: UInt32, sequence: UInt8, user: String, database: String?, password: String) throws {
        var plugin = greeting.plugin
        let first = try answer(plugin, password, greeting.scramble, wire: wire)
        try wire.send(MySQLFrontend.handshakeResponse(capabilities: capabilities, user: user, auth: first, database: database, plugin: plugin), sequence: sequence)
        while true {
            let (number, payload) = try wire.packet()
            switch payload.first {
            case 0x00:
                return
            case 0xFF:
                throw DatabaseFailure.refused(MySQLBackend.message(payload))
            case 0xFE:
                var reader = MySQLReader(payload)
                _ = try reader.byte()
                plugin = String(decoding: try reader.nulTerminated(), as: UTF8.self)
                var scramble = reader.rest()
                if scramble.last == 0 { scramble = scramble.dropLast() }
                try wire.send(try answer(plugin, password, Data(scramble), wire: wire), sequence: number &+ 1)
            case 0x01 where plugin == "caching_sha2_password" && payload.count == 2:
                switch payload[payload.startIndex + 1] {
                case 0x03:
                    continue
                case 0x04:
                    guard wire.socket.tls else { throw noTLS(wire) }
                    try wire.send(Data(password.utf8) + [0], sequence: number &+ 1)
                default:
                    throw MySQLReader.damaged
                }
            default:
                throw MySQLReader.damaged
            }
        }
    }

    /// Sends one statement and reads its whole answer. A body Margin cannot read leaves the rest
    /// unread, so the session goes with it.
    private static func query(_ session: Session, _ sql: String, limit: Int) throws -> Step {
        do {
            try session.wire.send(packets: MySQLFrontend.query(sql))
            return try readAnswer(session, limit: limit)
        } catch {
            if error as? DatabaseFailure == MySQLReader.damaged { session.wire.close() }
            throw error
        }
    }

    private static func readAnswer(_ session: Session, limit: Int) throws -> Step {
        let wire = session.wire
        var step = Step()
        while true {
            let (number, payload) = try wire.packet()
            switch payload.first {
            case 0x00:
                let done = try MySQLBackend.done(payload)
                step = Step(affected: done.affected, status: done.status)
                if done.status & MySQLStatus.moreResults == 0 { return step }
            case 0xFF:
                step.failure = .refused(MySQLBackend.message(payload))
                return step
            case 0xFB:
                // LOAD DATA LOCAL asks for a file from this Mac. Margin never offered one, so it sends none.
                try wire.send(Data(), sequence: number &+ 1)
            case nil, 0xFE:
                throw MySQLReader.damaged
            default:
                var reader = MySQLReader(payload)
                guard let count = try reader.lengthEncoded(), (1...4096).contains(count), reader.isAtEnd else { throw MySQLReader.damaged }
                var columns: [String] = []
                for _ in 0..<count { columns.append(try MySQLBackend.columnName(try wire.packet().payload)) }
                if !session.deprecateEOF, !MySQLBackend.ends(try wire.packet().payload) { throw MySQLReader.damaged }
                var rows: [[String?]] = []
                while true {
                    let row = try wire.packet().payload
                    if MySQLBackend.ends(row) {
                        step = Step(columns: columns, rows: rows, status: try MySQLBackend.done(row).status)
                        break
                    }
                    if row.first == 0xFF {
                        step.failure = .refused(MySQLBackend.message(row))
                        return step
                    }
                    let values = try MySQLBackend.row(row, columns: columns.count)
                    if rows.count <= limit { rows.append(values) }
                }
                if step.status & MySQLStatus.moreResults == 0 { return step }
            }
        }
    }

    @discardableResult
    private static func expect(_ session: Session, _ sql: String) throws -> Step {
        let step = try query(session, sql, limit: 1)
        if let failure = step.failure { throw failure }
        return step
    }

    /// Taken after START TRANSACTION and after every statement. The session must still be
    /// read-only, so no later transaction can write, and this one must still be open and read-only.
    private static func holds(_ session: Session) throws -> Bool {
        let check = try expect(session, "SELECT \(session.readOnlyVariable)")
        return check.rows == [["1"]] && check.status & readOnlyHeld == readOnlyHeld
    }

    private func execute(_ session: Session, _ sql: String, limit: Int, timeout: Duration, readOnly: Bool) throws -> QueryResult {
        let statements = MySQLScript.statements(sql)
        if readOnly, let reason = statements.lazy.compactMap(MySQLScript.refusal).first { throw DatabaseFailure.refused(reason) }
        // The server's limit sits a second past Margin's clock, so Margin's speaks first, and the server
        // still stops a statement Margin lost hold of. Each run sets both again, as a run can change them.
        let seconds = Self.seconds(timeout) + 1
        let clock = session.mariaDB ? "SESSION max_statement_time = \(seconds)" : "SESSION max_execution_time = \(Int(seconds * 1000))"
        try Self.expect(session, "SET \(clock), SESSION sql_select_limit = \(limit + 1)")
        if readOnly {
            try Self.expect(session, "SET SESSION TRANSACTION READ ONLY")
            try Self.expect(session, "START TRANSACTION READ ONLY")
            guard try Self.holds(session) else { throw Self.ended }
        }
        var result = QueryResult()
        var status: UInt16 = 0
        do {
            for statement in statements {
                let step = try Self.query(session, statement, limit: limit)
                if let failure = step.failure { throw failure }
                result = step.result(limit: limit)
                status = step.status
                if readOnly, try !Self.holds(session) { throw Self.ended }
            }
        } catch {
            // ROLLBACK outside a transaction does nothing, and after a failure Margin cannot tell.
            if session.wire.isOpen { _ = try? Self.query(session, "ROLLBACK", limit: 0) }
            throw error
        }
        if readOnly {
            try Self.expect(session, "ROLLBACK")
        } else if status & MySQLStatus.inTransaction != 0 {
            try Self.expect(session, "ROLLBACK")
            throw DatabaseFailure.refused("This left a transaction open, so Margin rolled it back. End it with COMMIT in the same block to keep it")
        }
        return result
    }

    func run(_ sql: String, limit: Int, timeout: Duration) async throws -> QueryResult {
        try await onQueue { [self] in
            guard let target else { throw DatabaseFailure.notOpen }
            // The second session's sign-in gives up within ten seconds.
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
                let result = try execute(current, sql, limit: limit, timeout: timeout, readOnly: !target.connection.allowWrites)
                // A stopped SLEEP() answers 1 rather than an error, so a run that looks whole may have been stopped.
                if let reason = lock.withLock({ stopped }) { throw reason }
                return result
            } catch {
                // A session where a statement ended the hold may carry what it set, so it goes.
                if error as? DatabaseFailure == Self.ended { current.wire.close() }
                if let reason = lock.withLock({ stopped }) { throw reason }
                throw error
            }
        }
    }

    /// Stops the run in progress with KILL QUERY from a second session, as MySQL has no cancel message.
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
        let transport = transport
        DispatchQueue.global().async {
            defer { sent.leave() }
            transport.pauseBeforeCancel()
            guard let killer = try? Self.openSession(held.target, transport: transport) else { return }
            _ = try? Self.query(killer, "KILL QUERY \(held.id)", limit: 0)
            killer.wire.close()
        }
        DispatchQueue.global().asyncAfter(deadline: .now() + 5) { [weak self] in
            guard let self, lock.withLock({ running == current }) else { return }
            held.wire.close()
        }
    }

    func cancel() async {
        stop(.cancelled)
    }

    /// Each table of the connection's database as MySQL writes it, one statement each. Views,
    /// procedures and triggers stay out, as Import Schema promises.
    func schema() async throws -> String {
        let tables = try await run("SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name", limit: 100_000, timeout: .seconds(30))
        var statements = ""
        for row in tables.rows {
            guard let name = row.first ?? nil else { continue }
            let made = try await run("SHOW CREATE TABLE `\(name.replacingOccurrences(of: "`", with: "``"))`", limit: 1, timeout: .seconds(30))
            guard let found = made.rows.first, found.count > 1, let statement = found[1] else { continue }
            statements += Self.withoutCounter(statement) + ";\n"
        }
        return statements
    }

    /// `AUTO_INCREMENT=n` counts the rows a table has held, which is its data, not its schema.
    static func withoutCounter(_ statement: String) -> String {
        statement.replacingOccurrences(of: #" AUTO_INCREMENT=\d+"#, with: "", options: .regularExpression)
    }
}
