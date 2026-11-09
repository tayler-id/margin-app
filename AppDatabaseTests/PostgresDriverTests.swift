// The trust hook these tests need exists only in Debug builds, and make perf-search builds every
// test bundle in Perf, so the file compiles in Debug alone. make db-test runs it in Debug.
#if DEBUG
import Darwin
import XCTest
@testable import Margin

/// Runs against the throwaway server `make db-test` starts, and only there, since `make check` opens no port.
final class PostgresDriverTests: XCTestCase {
    struct NoServer: Error, CustomStringConvertible {
        var description: String { "These tests need the server make db-test starts, so run them through make db-test." }
    }

    private struct Server {
        let port: Int
        let password: String
        let anchor: Data
        let bin: String
    }

    private var server: Server!

    private var transport: PostgresDriver.Transport { .init(anchors: [server.anchor], tlsOnLoopback: true) }

    /// psql, so a check never trusts the driver for what the server holds.
    @discardableResult
    private func psql(_ sql: String, database: String = "postgres") throws -> String {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "\(server.bin)/psql")
        process.arguments = ["-h", "127.0.0.1", "-p", "\(server.port)", "-U", "margin", "-d", database, "-Atqc", sql]
        process.environment = ["PGPASSWORD": server.password, "PGSSLMODE": "require"]
        let output = Pipe()
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        try process.run()
        let data = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { throw DatabaseFailure.refused("psql exited \(process.terminationStatus) on \(sql)") }
        return String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func count() throws -> Int {
        guard let rows = Int(try psql("SELECT count(*) FROM notes")) else { throw DatabaseFailure.refused("psql gave no count") }
        return rows
    }

    private func connection(writes: Bool = false, host: String = "127.0.0.1", user: String = "margin") -> Connection {
        Connection(id: UUID(), name: "pg", engine: .postgresql, host: host, port: server.port, database: "postgres", user: user, environment: .development, allowWrites: writes)
    }

    private func driver(writes: Bool = false) async throws -> PostgresDriver {
        let driver = PostgresDriver(transport: transport)
        try await driver.open(connection(writes: writes), password: server.password)
        return driver
    }

    private static func failure(_ work: () async throws -> QueryResult) async -> DatabaseFailure? {
        do {
            _ = try await work()
            return nil
        } catch {
            return error as? DatabaseFailure
        }
    }

    private static func openFailure(_ driver: PostgresDriver, _ connection: Connection, _ password: String?) async -> DatabaseFailure? {
        do {
            try await driver.open(connection, password: password)
            return nil
        } catch {
            return error as? DatabaseFailure ?? .refused("\(error)")
        }
    }

    private static func sleepLong(_ driver: PostgresDriver, timeout: Duration = .seconds(60)) async -> DatabaseFailure? {
        await failure { try await driver.run("SELECT pg_sleep(30)", limit: 10, timeout: timeout) }
    }

    override func setUp() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let port = env["MARGIN_PG_PORT"].flatMap({ Int($0) }), let password = env["MARGIN_PG_PASSWORD"], let ca = env["MARGIN_PG_CA"], let bin = env["MARGIN_PG_BIN"] else { throw NoServer() }
        server = Server(port: port, password: password, anchor: try Data(contentsOf: URL(fileURLWithPath: ca)), bin: bin)
        try psql("DROP TABLE IF EXISTS notes; CREATE TABLE notes (id int PRIMARY KEY, title text); INSERT INTO notes VALUES (1, 'First'), (2, NULL), (3, 'Third')")
    }

    private static let repository = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()

    /// web/src/schema/import.test.ts reads the same fixture back, so the two halves of Import Schema meet.
    /// A mismatch leaves what the driver gave in build/, to read before it replaces the fixture.
    func testSchemaGivesTheImportFixture() async throws {
        try psql("DROP DATABASE IF EXISTS import_fixture")
        try psql("CREATE DATABASE import_fixture")
        try psql("""
            CREATE TYPE mood AS ENUM ('calm', 'busy');
            CREATE TABLE authors (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL UNIQUE, born date);
            CREATE TABLE books (id bigserial PRIMARY KEY, author_id integer NOT NULL REFERENCES authors (id) ON DELETE CASCADE, title varchar(200) NOT NULL, pages integer CHECK (pages > 0), feeling mood DEFAULT 'calm', price numeric(8,2) DEFAULT 0, made timestamptz DEFAULT now());
            CREATE INDEX books_author ON books (author_id);
            CREATE UNIQUE INDEX books_title ON books (lower(title));
            CREATE VIEW long_books AS SELECT * FROM books WHERE pages > 500;
            CREATE SEQUENCE spare;
            """, database: "import_fixture")
        var target = connection()
        target.database = "import_fixture"
        let driver = PostgresDriver(transport: transport)
        try await driver.open(target, password: server.password)
        let schema = try await driver.schema()
        let expected = (try? String(contentsOf: Self.repository.appendingPathComponent("web/src/schema/import-fixtures/postgres-import.sql"), encoding: .utf8)) ?? ""
        if schema != expected { try schema.write(to: Self.repository.appendingPathComponent("build/postgres-import.actual.sql"), atomically: true, encoding: .utf8) }
        XCTAssertEqual(schema, expected)
    }

    func testItReadsATableOverVerifiedTLS() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT id, title FROM notes ORDER BY id", limit: 1000, timeout: .seconds(10))
        XCTAssertEqual(result.columns, ["id", "title"])
        XCTAssertEqual(result.rows, [["1", "First"], ["2", nil], ["3", "Third"]])
        XCTAssertFalse(result.truncated)
        let secure = try await driver.run("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(secure.rows, [["t"]])
    }

    func testTheLastStatementGivesTheResult() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT 1; SELECT 'two' AS two", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.columns, ["two"])
        XCTAssertEqual(result.rows, [["two"]])
    }

    func testTheRowCapStopsReading() async throws {
        let driver = try await driver()
        let over = try await driver.run("SELECT n FROM generate_series(1, 5000) AS n", limit: 1000, timeout: .seconds(10))
        XCTAssertEqual(over.rows.count, 1000)
        XCTAssertEqual(over.rows.last, ["1000"])
        XCTAssertTrue(over.truncated)
        let exact = try await driver.run("SELECT n FROM generate_series(1, 1000) AS n", limit: 1000, timeout: .seconds(10))
        XCTAssertEqual(exact.rows.count, 1000)
        XCTAssertFalse(exact.truncated)
    }

    /// Row 1,002 divides by zero, so this fails if the server goes on past the cap. The divisor is
    /// `n - n`, as the planner folds a constant `1 / 0` before any row runs.
    func testTheServerStopsAtTheCapToo() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT CASE WHEN n > 1001 THEN 1 / (n - n) ELSE n END AS n FROM generate_series(1, 5000) AS n", limit: 1000, timeout: .seconds(10))
        XCTAssertEqual(result.rows.count, 1000)
        XCTAssertTrue(result.truncated)
    }

    func testAReadOnlySessionStartsReadOnly() async throws {
        let reader = try await driver()
        let held = try await reader.run("SHOW default_transaction_read_only", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(held.rows, [["on"]])
        let writer = try await driver(writes: true)
        let open = try await writer.run("SHOW default_transaction_read_only", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(open.rows, [["off"]])
    }

    /// The startup setting is one hold, and a session can lift it, so each of these must still leave the table whole.
    func testAReadOnlyRunCannotWriteWhateverItSets() async throws {
        let driver = try await driver()
        let attempts = [
            "SET default_transaction_read_only = off; DELETE FROM notes",
            "SET default_transaction_read_only = off; COMMIT; DELETE FROM notes",
            "SET transaction_read_only = off; DELETE FROM notes",
            "SET TRANSACTION READ WRITE; DELETE FROM notes",
            "SET TRANSACTION READ WRITE; DELETE FROM notes; COMMIT",
            "COMMIT; DELETE FROM notes",
            "ROLLBACK; DELETE FROM notes",
            "END; DELETE FROM notes",
            "COMMIT AND CHAIN; SET TRANSACTION READ WRITE; DELETE FROM notes",
            "SET SESSION CHARACTERISTICS AS TRANSACTION READ WRITE; COMMIT; DELETE FROM notes",
            "BEGIN READ WRITE; DELETE FROM notes",
            "SAVEPOINT s; SET TRANSACTION READ WRITE; DELETE FROM notes",
            "DO $$ BEGIN DELETE FROM notes; END $$",
            "DELETE FROM notes",
        ]
        for sql in attempts {
            let found = await Self.failure { try await driver.run(sql, limit: 10, timeout: .seconds(10)) }
            XCTAssertNotNil(found, sql)
            XCTAssertEqual(try count(), 3, sql)
        }
    }

    func testTheSetThatLiftsTheStartupHoldStillMeetsTheServer() async throws {
        let driver = try await driver()
        let found = await Self.failure { try await driver.run("SET default_transaction_read_only = off; DELETE FROM notes", limit: 10, timeout: .seconds(10)) }
        XCTAssertEqual(found, .refused("cannot execute DELETE in a read-only transaction"))
    }

    func testAStatementThatEndsTheReadOnlyTransactionStopsTheRun() async throws {
        let driver = try await driver()
        let found = await Self.failure { try await driver.run("SET default_transaction_read_only = off; COMMIT; DELETE FROM notes", limit: 10, timeout: .seconds(10)) }
        XCTAssertEqual(found, .refused("A statement here ended the read-only transaction, so Margin stopped the run there"))
        let after = try await driver.run("SHOW default_transaction_read_only", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(after.rows, [["on"]])
    }

    @MainActor
    func testTheRunnerKeepsARunNobodyConfirmedReadOnly() async throws {
        let store = ConnectionStore(file: nil, passwords: MemoryPasswords())
        try store.add(connection(writes: true), password: server.password)
        let runner = DatabaseRunner(store: store)
        let transport = transport
        runner.makeDriver = { _ in PostgresDriver(transport: transport) }
        let refused = await runner.run(RunQuery(connection: "pg", sql: "DELETE FROM notes", confirmed: false))
        XCTAssertEqual(refused.failure, "cannot execute DELETE in a read-only transaction")
        XCTAssertEqual(try count(), 3)
        let allowed = await runner.run(RunQuery(connection: "pg", sql: "DELETE FROM notes", confirmed: true))
        XCTAssertNil(allowed.failure)
        XCTAssertEqual(allowed.affected, 3)
        XCTAssertEqual(try count(), 0)
    }

    @MainActor
    func testAWrongPasswordSaysWhyAndARightOneConnects() async throws {
        let controller = DatabaseController(store: ConnectionStore(file: nil, passwords: MemoryPasswords()))
        let transport = transport
        controller.makeDriver = { _ in PostgresDriver(transport: transport) }
        var draft = ConnectionDraft()
        draft.name = "pg"
        draft.engine = .postgresql
        draft.host = "127.0.0.1"
        draft.port = "\(server.port)"
        draft.database = "postgres"
        draft.user = "margin"
        draft.password = "not it"
        let wrong = await controller.test(draft)
        XCTAssertEqual(wrong, "Password authentication failed for user \"margin\".")
        draft.password = server.password
        let right = await controller.test(draft)
        XCTAssertEqual(right, "Connected.")
    }

    /// A run can set its own limit and commit it, so each run sets the server's limit again.
    func testEveryRunSetsTheServersTimeoutAgain() async throws {
        let driver = try await driver(writes: true)
        _ = try await driver.run("SET statement_timeout = 0; COMMIT", limit: 10, timeout: .seconds(10))
        let result = try await driver.run("SHOW statement_timeout", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.rows, [["11s"]])
    }

    func testAWriteRunWritesAndSaysHowMany() async throws {
        let driver = try await driver(writes: true)
        let result = try await driver.run("UPDATE notes SET title = 'x' WHERE id < 3", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.columns, [])
        XCTAssertEqual(result.affected, 2)
        XCTAssertEqual(try psql("SELECT title FROM notes WHERE id = 1"), "x")
        let made = try await driver.run("DROP TABLE IF EXISTS extra; CREATE TABLE extra (a int)", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(made.affected, 0, "as SQLite says for a statement that changes no rows")
    }

    func testATransactionLeftOpenIsRolledBack() async throws {
        let driver = try await driver(writes: true)
        let found = await Self.failure { try await driver.run("BEGIN; DELETE FROM notes", limit: 10, timeout: .seconds(10)) }
        XCTAssertEqual(found, .refused("This left a transaction open, so Margin rolled it back. End it with COMMIT in the same block to keep it"))
        XCTAssertEqual(try count(), 3)
        let kept = try await driver.run("BEGIN; DELETE FROM notes WHERE id = 1; COMMIT", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(kept.columns, [])
        XCTAssertEqual(try count(), 2)
    }

    func testAnErrorLeavesTheConnectionUsable() async throws {
        let driver = try await driver()
        let found = await Self.failure { try await driver.run("SELECT nothing FROM nowhere", limit: 10, timeout: .seconds(10)) }
        XCTAssertEqual(found, .refused("relation \"nowhere\" does not exist"))
        let result = try await driver.run("SELECT 1", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.rows, [["1"]])
    }

    func testCopyFromStdinEndsWithoutHanging() async throws {
        let driver = try await driver(writes: true)
        let found = await Self.failure { try await driver.run("COPY notes FROM STDIN", limit: 10, timeout: .seconds(10)) }
        XCTAssertEqual(found, .refused("COPY from stdin failed: Margin sends no COPY data"))
        XCTAssertEqual(try count(), 3)
        let result = try await driver.run("SELECT 1", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.rows, [["1"]])
    }

    func testACancelStopsALongQuery() async throws {
        let driver = try await driver()
        let start = ContinuousClock.now
        async let found = Self.sleepLong(driver)
        try await Task.sleep(for: .milliseconds(300))
        await driver.cancel()
        let answer = await found
        XCTAssertEqual(answer, .cancelled)
        XCTAssertLessThan(ContinuousClock.now - start, .seconds(5))
        let result = try await driver.run("SELECT 1", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.rows, [["1"]])
    }

    func testATimeoutStopsALongQuery() async throws {
        let driver = try await driver()
        let start = ContinuousClock.now
        let answer = await Self.sleepLong(driver, timeout: .milliseconds(500))
        XCTAssertEqual(answer, .timedOut)
        XCTAssertLessThan(ContinuousClock.now - start, .seconds(5))
        let result = try await driver.run("SELECT 1", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.rows, [["1"]])
    }

    /// PostgreSQL runs SASLprep on the password it stores, so a client that skips it cannot sign in with this one.
    func testAPasswordOutsideASCIISignsIn() async throws {
        try psql("DROP ROLE IF EXISTS ligature; CREATE ROLE ligature LOGIN PASSWORD 'pa\u{FB01}'")
        let driver = PostgresDriver(transport: transport)
        try await driver.open(connection(user: "ligature"), password: "pa\u{FB01}")
        let result = try await driver.run("SELECT current_user", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.rows, [["ligature"]])
    }

    func testACertificateThisMacDoesNotTrustIsRefused() async throws {
        let driver = PostgresDriver(transport: .init(tlsOnLoopback: true))
        let found = await Self.openFailure(driver, connection(), server.password)
        XCTAssertEqual(found, .refused("Margin does not trust the certificate 127.0.0.1 sent"))
    }

    func testANameTheCertificateDoesNotCoverIsRefused() async throws {
        let driver = PostgresDriver(transport: transport)
        let found = await Self.openFailure(driver, connection(host: "localhost"), server.password)
        XCTAssertEqual(found, .refused("Margin does not trust the certificate localhost sent"))
    }

    private func signIn(to fake: FakeServer, transport: PostgresDriver.Transport = .standard) async -> DatabaseFailure? {
        var target = connection()
        target.port = fake.port
        return await Self.openFailure(PostgresDriver(transport: transport), target, "pencil")
    }

    func testAServerWithoutTLSIsRefusedOffThisMac() async throws {
        let fake = try FakeServer { client in
            _ = try client.read(8)
            try client.send(Data("N".utf8))
        }
        defer { fake.stop() }
        let found = await signIn(to: fake, transport: .init(tlsOnLoopback: true))
        XCTAssertEqual(found, .refused("127.0.0.1 does not offer TLS, and Margin needs it for a server off this Mac"))
    }

    func testAServerThatSkipsItsSCRAMProofIsRefused() async throws {
        let fake = try FakeServer { client in try client.scram(final: nil) }
        defer { fake.stop() }
        let found = await signIn(to: fake)
        XCTAssertEqual(found, .refused("The server ended the sign-in without proving it holds this password"))
    }

    func testAServerWithTheWrongSCRAMProofIsRefused() async throws {
        let fake = try FakeServer { client in try client.scram(final: "v=AAAA") }
        defer { fake.stop() }
        let found = await signIn(to: fake)
        XCTAssertEqual(found, .refused("The server could not prove it holds this password"))
    }

    /// The cancel request reaches nothing here, so only the five-second hard stop ends the run.
    func testAServerThatStopsAnsweringMidQueryLetsGo() async throws {
        let fake = try FakeServer { client in
            _ = try client.startup()
            try client.send(PostgresFrontend.message(UInt8(ascii: "R"), PostgresFrontend.int32(0)))
            try client.send(PostgresFrontend.message(UInt8(ascii: "K"), PostgresFrontend.int32(1) + PostgresFrontend.int32(2)))
            try client.send(PostgresFrontend.message(UInt8(ascii: "Z"), Data("I".utf8)))
            while (try? client.read(1)) != nil {}
        }
        defer { fake.stop() }
        var target = connection()
        target.port = fake.port
        let driver = PostgresDriver()
        try await driver.open(target, password: nil)
        let start = ContinuousClock.now
        let answer = await Self.failure { try await driver.run("SELECT 1", limit: 10, timeout: .milliseconds(500)) }
        XCTAssertEqual(answer, .timedOut)
        XCTAssertLessThan(ContinuousClock.now - start, .seconds(8))
    }

    private static func trusted(_ client: FakeClient) throws {
        _ = try client.startup()
        try client.send(PostgresFrontend.message(UInt8(ascii: "R"), PostgresFrontend.int32(0)))
        try client.send(PostgresFrontend.message(UInt8(ascii: "K"), PostgresFrontend.int32(1) + PostgresFrontend.int32(2)))
        try client.send(PostgresFrontend.message(UInt8(ascii: "Z"), Data("I".utf8)))
    }

    /// M27.R P2.1: a message Margin cannot read leaves the rest of the answer unread, so the session
    /// goes with it, and the next run signs in again instead of reading what the first left behind.
    func testAMessageMarginCannotReadEndsTheSession() async throws {
        let damages = ["a bad length": Data([0x5A, 0, 0, 0, 3]), "a length past 64 MB": Data([0x44, 0x7F, 0xFF, 0xFF, 0xFF]), "a damaged RowDescription": PostgresFrontend.message(0x54, Data([0, 1]))]
        for (name, damage) in damages {
            let fake = try FakeServer([
                { client in
                    try Self.trusted(client)
                    _ = try client.read(1)
                    try client.send(damage)
                    while (try? client.read(1)) != nil {}
                },
                { client in
                    _ = try client.startup()
                    try client.send(PostgresFrontend.message(UInt8(ascii: "E"), Data("SERROR\0Msecond sign-in\0\0".utf8)))
                },
            ])
            defer { fake.stop() }
            var target = connection()
            target.port = fake.port
            let driver = PostgresDriver()
            try await driver.open(target, password: nil)
            let first = await Self.failure { try await driver.run("SELECT 1", limit: 10, timeout: .seconds(5)) }
            XCTAssertNotNil(first, name)
            let second = await Self.failure { try await driver.run("SELECT 1", limit: 10, timeout: .seconds(5)) }
            XCTAssertEqual(second, .refused("second sign-in"), name)
        }
    }

    func testAServerThatNeverAnswersTheSignInLetsGo() async throws {
        let fake = try FakeServer { client in
            _ = try client.startup()
            _ = try? client.read(1)
        }
        defer { fake.stop() }
        let start = ContinuousClock.now
        let found = await signIn(to: fake)
        XCTAssertEqual(found, .refused("127.0.0.1 did not finish signing in within 10 seconds"))
        XCTAssertLessThan(ContinuousClock.now - start, .seconds(13))
    }

    func testARemoteHostAlwaysGetsTLS() {
        XCTAssertTrue(PostgresDriver.usesTLS(host: "db.example.com", transport: .standard))
        XCTAssertTrue(PostgresDriver.usesTLS(host: "10.0.0.5", transport: .standard))
        XCTAssertFalse(PostgresDriver.usesTLS(host: "127.0.0.1", transport: .standard))
    }
}

/// One scripted client of a fake server, on a blocking socket.
private struct FakeClient {
    struct Hangup: Error {}
    let socket: Int32

    func read(_ count: Int) throws -> Data {
        var data = Data()
        while data.count < count {
            var chunk = [UInt8](repeating: 0, count: count - data.count)
            let got = Darwin.read(socket, &chunk, chunk.count)
            guard got > 0 else { throw Hangup() }
            data.append(contentsOf: chunk[0..<got])
        }
        return data
    }

    func send(_ data: Data) throws {
        let sent = data.withUnsafeBytes { Darwin.write(socket, $0.baseAddress, data.count) }
        guard sent == data.count else { throw Hangup() }
    }

    private static func size(_ data: Data) -> Int { data.reduce(0) { $0 << 8 | Int($1) } }

    func startup() throws -> Data {
        let length = Self.size(try read(4))
        return try read(length - 4)
    }

    func message() throws -> (type: UInt8, body: Data) {
        let head = try read(5)
        return (head[head.startIndex], try read(Self.size(head.dropFirst()) - 4))
    }

    private func auth(_ code: Int, _ body: Data = Data()) throws {
        try send(PostgresFrontend.message(UInt8(ascii: "R"), PostgresFrontend.int32(code) + body))
    }

    /// SCRAM up to the server's final message, which it sends as given, or skips when nil.
    func scram(final: String?) throws {
        _ = try startup()
        try auth(10, Data("SCRAM-SHA-256\0\0".utf8))
        let first = String(decoding: try message().body, as: UTF8.self)
        guard let nonce = first.components(separatedBy: "r=").last else { throw Hangup() }
        try auth(11, Data("r=\(nonce)server,s=c2FsdHNhbHQ=,i=4096".utf8))
        _ = try message()
        if let final { try auth(12, Data(final.utf8)) }
        try auth(0)
        try send(PostgresFrontend.message(UInt8(ascii: "Z"), Data("I".utf8)))
        _ = try? read(1)
    }
}

/// A server on loopback that plays one script for the first client, for what a real server never does.
private final class FakeServer: @unchecked Sendable {
    let port: Int
    private let listener: Int32

    convenience init(_ script: @escaping @Sendable (FakeClient) throws -> Void) throws {
        try self.init([script])
    }

    /// Plays each script for the next client to connect, in order.
    init(_ scripts: [@Sendable (FakeClient) throws -> Void]) throws {
        let waiting = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        var size = socklen_t(MemoryLayout<sockaddr_in>.size)
        let bound = withUnsafeMutablePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(waiting, $0, size) == 0 && getsockname(waiting, $0, &size) == 0 }
        }
        guard bound, Darwin.listen(waiting, 4) == 0 else {
            Darwin.close(waiting)
            throw FakeClient.Hangup()
        }
        listener = waiting
        port = Int(UInt16(bigEndian: address.sin_port))
        Thread.detachNewThread {
            for script in scripts {
                let client = Darwin.accept(waiting, nil, nil)
                guard client >= 0 else { return }
                try? script(FakeClient(socket: client))
                Darwin.close(client)
            }
        }
    }

    func stop() {
        Darwin.shutdown(listener, SHUT_RDWR)
        Darwin.close(listener)
    }
}

#endif
