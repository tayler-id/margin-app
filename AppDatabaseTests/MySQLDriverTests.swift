// The trust hook these tests need exists only in Debug builds, so the file compiles in Debug alone.
#if DEBUG
import XCTest
@testable import Margin

/// Runs against the throwaway MySQL `make db-test` starts, and only there, since `make check` opens no port (M27.9).
final class MySQLDriverTests: XCTestCase {
    struct NoServer: Error, CustomStringConvertible {
        var description: String { "These tests need the MySQL server make db-test starts, so run them through make db-test." }
    }

    private struct Server {
        let port: Int
        let password: String
        let anchor: Data
        let bin: String
        let socket: String
    }

    private var server: Server!

    private var transport: MySQLDriver.Transport { .init(anchors: [server.anchor], tlsOnLoopback: true) }

    /// The mysql client as root over the server's socket, so a check never trusts the driver for what the server holds.
    @discardableResult
    private func mysql(_ sql: String) throws -> String {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "\(server.bin)/mysql")
        process.arguments = ["--no-defaults", "-uroot", "--socket=\(server.socket)", "-N", "-B"]
        let input = Pipe()
        let output = Pipe()
        process.standardInput = input
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        try process.run()
        input.fileHandleForWriting.write(Data(sql.utf8))
        try input.fileHandleForWriting.close()
        let data = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { throw DatabaseFailure.refused("mysql exited \(process.terminationStatus) on \(sql)") }
        return String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func count() throws -> Int {
        guard let rows = Int(try mysql("SELECT count(*) FROM margin_test.notes")) else { throw DatabaseFailure.refused("mysql gave no count") }
        return rows
    }

    private func connection(writes: Bool = false, host: String = "127.0.0.1", user: String = "margin", database: String = "margin_test") -> Connection {
        Connection(id: UUID(), name: "my", engine: .mysql, host: host, port: server.port, database: database, user: user, environment: .development, allowWrites: writes)
    }

    private func driver(writes: Bool = false) async throws -> MySQLDriver {
        let driver = MySQLDriver(transport: transport)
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

    private static func openFailure(_ driver: MySQLDriver, _ connection: Connection, _ password: String?) async -> DatabaseFailure? {
        do {
            try await driver.open(connection, password: password)
            return nil
        } catch {
            return error as? DatabaseFailure ?? .refused("\(error)")
        }
    }

    private static func sleepLong(_ driver: MySQLDriver, timeout: Duration = .seconds(60)) async -> DatabaseFailure? {
        await failure { try await driver.run("SELECT SLEEP(30)", limit: 10, timeout: timeout) }
    }

    private static func answer(_ driver: MySQLDriver, _ sql: String) async -> Result<[[String?]], DatabaseFailure> {
        do {
            return .success(try await driver.run(sql, limit: 10, timeout: .seconds(10)).rows)
        } catch {
            return .failure(error as? DatabaseFailure ?? .refused("\(error)"))
        }
    }

    /// M27-P3-1's MySQL side: a KILL QUERY that reached the server after its run ended cut the next
    /// run's SLEEP short, which then answered 1 as though it were whole.
    func testAStopThatArrivesLateStopsNoLaterRun() async throws {
        var late = transport
        late.cancelPause = 0.8
        let driver = MySQLDriver(transport: late)
        try await driver.open(connection(), password: server.password)
        async let first = Self.answer(driver, "SELECT SLEEP(0.3)")
        try await Task.sleep(for: .milliseconds(100))
        await driver.cancel()
        let ended = await first
        XCTAssertEqual(ended, .failure(.cancelled))
        let next = await Self.answer(driver, "SELECT SLEEP(1)")
        XCTAssertEqual(next, .success([["0"]]))
    }

    /// M27-P3-9: a host typed as an IPv6 address in brackets, as a URL writes one, reached the
    /// network with its brackets on.
    func testAnIPv6HostConnectsWithOrWithoutBrackets() async throws {
        for host in ["[::1]", "::1"] {
            let driver = MySQLDriver(transport: transport)
            let found = await Self.openFailure(driver, connection(host: host), server.password)
            XCTAssertNil(found, host)
            let from = await Self.answer(driver, "SELECT SUBSTRING_INDEX(USER(), '@', -1)")
            XCTAssertEqual(from, .success([["::1"]]), host)
        }
    }

    override func setUp() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let port = env["MARGIN_MY_PORT"].flatMap({ Int($0) }), let password = env["MARGIN_MY_PASSWORD"], let ca = env["MARGIN_MY_CA"], let bin = env["MARGIN_MY_BIN"], let socket = env["MARGIN_MY_SOCKET"] else { throw NoServer() }
        server = Server(port: port, password: password, anchor: try Data(contentsOf: URL(fileURLWithPath: ca)), bin: bin, socket: socket)
        try mysql("""
            CREATE DATABASE IF NOT EXISTS margin_test;
            USE margin_test;
            DROP TABLE IF EXISTS notes, extra;
            CREATE TABLE notes (id int PRIMARY KEY, title text);
            INSERT INTO notes VALUES (1, 'First'), (2, NULL), (3, 'Third');
            CREATE TABLE IF NOT EXISTS numbers (n int PRIMARY KEY);
            SET SESSION cte_max_recursion_depth = 10000;
            INSERT IGNORE INTO numbers WITH RECURSIVE s (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 5000) SELECT n FROM s;
            DROP PROCEDURE IF EXISTS escape;
            DELIMITER //
            CREATE PROCEDURE escape() BEGIN SET SESSION TRANSACTION READ WRITE; COMMIT; DELETE FROM notes; END//
            DELIMITER ;
            """)
    }

    private static let repository = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()

    /// web/src/schema/import.test.ts reads the same fixture back. A mismatch leaves what the driver
    /// gave in build/, to read before it replaces the fixture.
    func testSchemaGivesTheImportFixture() async throws {
        try mysql("""
            DROP DATABASE IF EXISTS import_fixture;
            CREATE DATABASE import_fixture;
            USE import_fixture;
            CREATE TABLE authors (id int AUTO_INCREMENT PRIMARY KEY, name varchar(100) NOT NULL UNIQUE, born date);
            CREATE TABLE books (
              id bigint AUTO_INCREMENT PRIMARY KEY,
              author_id int NOT NULL,
              title varchar(200) NOT NULL,
              pages int CHECK (pages > 0),
              feeling ENUM('calm', 'busy') DEFAULT 'calm',
              price decimal(8,2) DEFAULT 0,
              made timestamp DEFAULT CURRENT_TIMESTAMP,
              words int GENERATED ALWAYS AS (pages * 300) STORED,
              FOREIGN KEY (author_id) REFERENCES authors (id) ON DELETE CASCADE,
              INDEX books_author (author_id),
              UNIQUE INDEX books_title ((lower(title)))
            );
            CREATE VIEW long_books AS SELECT * FROM books WHERE pages > 500;
            INSERT INTO authors (name) VALUES ('Ann'), ('Bo');
            """)
        let driver = MySQLDriver(transport: transport)
        try await driver.open(connection(database: "import_fixture"), password: server.password)
        let schema = try await driver.schema()
        let expected = (try? String(contentsOf: Self.repository.appendingPathComponent("web/src/schema/import-fixtures/mysql-import.sql"), encoding: .utf8)) ?? ""
        if schema != expected { try schema.write(to: Self.repository.appendingPathComponent("build/mysql-import.actual.sql"), atomically: true, encoding: .utf8) }
        XCTAssertEqual(schema, expected)
    }

    func testItReadsATableOverVerifiedTLS() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT id, title FROM notes ORDER BY id", limit: 1000, timeout: .seconds(10))
        XCTAssertEqual(result.columns, ["id", "title"])
        XCTAssertEqual(result.rows, [["1", "First"], ["2", nil], ["3", "Third"]])
        XCTAssertFalse(result.truncated)
        let secure = try await driver.run("SHOW SESSION STATUS LIKE 'Ssl_version'", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(secure.rows.first?.last ?? nil, "TLSv1.3")
    }

    /// No certificate Margin could check sits on this Mac, so the connection there is encrypted without one.
    func testOnThisMacTheConnectionIsEncryptedWithoutACertificateCheck() async throws {
        let driver = MySQLDriver()
        try await driver.open(connection(), password: server.password)
        let secure = try await driver.run("SHOW SESSION STATUS LIKE 'Ssl_version'", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(secure.rows.first?.last ?? nil, "TLSv1.3")
    }

    func testTheLastStatementGivesTheResult() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT 1; SELECT 'two' AS two", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.columns, ["two"])
        XCTAssertEqual(result.rows, [["two"]])
    }

    func testTheRowCapStopsReading() async throws {
        let driver = try await driver()
        let over = try await driver.run("SELECT n FROM numbers ORDER BY n", limit: 1000, timeout: .seconds(10))
        XCTAssertEqual(over.rows.count, 1000)
        XCTAssertEqual(over.rows.last, ["1000"])
        XCTAssertTrue(over.truncated)
        let exact = try await driver.run("SELECT n FROM numbers WHERE n <= 1000 ORDER BY n", limit: 1000, timeout: .seconds(10))
        XCTAssertEqual(exact.rows.count, 1000)
        XCTAssertFalse(exact.truncated)
    }

    /// Row 1,002 is not JSON, so this fails if the server goes on past the cap. The rows sort by the
    /// table's key, as sorting by the computed value would make the server compute every row first.
    func testTheServerStopsAtTheCapToo() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT CASE WHEN n > 1001 THEN JSON_EXTRACT(CONCAT('{', n), '$') ELSE n END AS v FROM numbers ORDER BY n", limit: 1000, timeout: .seconds(10))
        XCTAssertEqual(result.rows.count, 1000)
        XCTAssertTrue(result.truncated)
    }

    func testAReadOnlySessionStartsReadOnly() async throws {
        let reader = try await driver()
        let held = try await reader.run("SELECT @@session.transaction_read_only", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(held.rows, [["1"]])
        let writer = try await driver(writes: true)
        let open = try await writer.run("SELECT @@session.transaction_read_only", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(open.rows, [["0"]])
    }

    /// Each hold can be lifted from inside a session, so each of these must still leave the table whole.
    func testAReadOnlyRunCannotWriteWhateverItSets() async throws {
        let driver = try await driver()
        let attempts = [
            "SET SESSION TRANSACTION READ WRITE; DELETE FROM notes",
            "SET SESSION transaction_read_only = 0; DELETE FROM notes",
            "SET SESSION TRANSACTION READ WRITE; COMMIT; DELETE FROM notes",
            "SET SESSION TRANSACTION READ WRITE; CREATE TABLE extra (a int)",
            "COMMIT; DELETE FROM notes",
            "ROLLBACK; DELETE FROM notes",
            "SET autocommit = 1; DELETE FROM notes",
            "START TRANSACTION READ WRITE; DELETE FROM notes",
            "BEGIN; DELETE FROM notes",
            "CALL escape()",
            "PREPARE s FROM 'CALL escape()'; EXECUTE s",
            "/*!50000 SET SESSION TRANSACTION READ WRITE */; COMMIT; DELETE FROM notes",
            "CREATE TABLE extra (a int)",
            "TRUNCATE notes",
            "DELETE FROM notes",
        ]
        for sql in attempts {
            let found = await Self.failure { try await driver.run(sql, limit: 10, timeout: .seconds(10)) }
            XCTAssertNotNil(found, sql)
            XCTAssertEqual(try count(), 3, sql)
            XCTAssertEqual(try mysql("SHOW TABLES FROM margin_test LIKE 'extra'"), "", sql)
        }
    }

    func testTheSetThatLiftsTheHoldStopsTheRunBeforeTheNextStatement() async throws {
        let driver = try await driver()
        let found = await Self.failure { try await driver.run("SET @kept = 1; SET SESSION TRANSACTION READ WRITE; DELETE FROM notes", limit: 10, timeout: .seconds(10)) }
        XCTAssertEqual(found, .refused("A statement here ended the read-only transaction, so Margin stopped the run there"))
        let after = try await driver.run("SELECT @@session.transaction_read_only, @kept", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(after.rows, [["1", nil]], "the next run signs in again, read-only, without what the last session set")
    }

    func testAWriteMeetsTheServersOwnHold() async throws {
        let driver = try await driver()
        let found = await Self.failure { try await driver.run("DELETE FROM notes", limit: 10, timeout: .seconds(10)) }
        XCTAssertEqual(found, .refused("Cannot execute statement in a READ ONLY transaction."))
    }

    /// M28.F2: INTO OUTFILE writes a file on the server, which a read-only transaction allows.
    func testAReadOnlyRunWritesNoFileOnTheServer() async throws {
        let driver = try await driver()
        let found = await Self.failure { try await driver.run("SELECT * FROM notes INTO OUTFILE '/tmp/margin-outfile-test'", limit: 10, timeout: .seconds(10)) }
        XCTAssertEqual(found, .refused("A read-only run does not write files on the server, which INTO OUTFILE and INTO DUMPFILE do. Run it from a connection that allows writes."))
    }

    func testAStoredProcedureIsRefusedOnAReadOnlyConnection() async throws {
        let driver = try await driver()
        let found = await Self.failure { try await driver.run("CALL escape()", limit: 10, timeout: .seconds(10)) }
        XCTAssertEqual(found, .refused("A read-only run does not call stored procedures, which can end the read-only transaction and write. Run it from a connection that allows writes."))
        XCTAssertEqual(try count(), 3)
    }

    @MainActor
    func testTheRunnerKeepsARunNobodyConfirmedReadOnly() async throws {
        let store = ConnectionStore(file: nil, passwords: MemoryPasswords())
        try store.add(connection(writes: true), password: server.password)
        let runner = DatabaseRunner(store: store)
        let transport = transport
        runner.makeDriver = { _ in MySQLDriver(transport: transport) }
        let refused = await runner.run(RunQuery(connection: "my", sql: "DELETE FROM notes", confirmed: false))
        XCTAssertEqual(refused.failure, "Cannot execute statement in a READ ONLY transaction.")
        XCTAssertEqual(try count(), 3)
        let allowed = await runner.run(RunQuery(connection: "my", sql: "DELETE FROM notes", confirmed: true))
        XCTAssertNil(allowed.failure)
        XCTAssertEqual(allowed.affected, 3)
        XCTAssertEqual(try count(), 0)
    }

    @MainActor
    func testAWrongPasswordSaysWhyAndARightOneConnects() async throws {
        let controller = DatabaseController(store: ConnectionStore(file: nil, passwords: MemoryPasswords()))
        let transport = transport
        controller.makeDriver = { _ in MySQLDriver(transport: transport) }
        var draft = ConnectionDraft()
        draft.name = "my"
        draft.engine = .mysql
        draft.host = "127.0.0.1"
        draft.port = "\(server.port)"
        draft.database = "margin_test"
        draft.user = "margin"
        draft.password = "not it"
        let wrong = await controller.test(draft)
        XCTAssertEqual(wrong, "Access denied for user 'margin'@'127.0.0.1' (using password: YES).")
        draft.password = server.password
        let right = await controller.test(draft)
        XCTAssertEqual(right, "Connected.")
    }

    /// A run can set its own limit, so each run sets the server's limit again.
    func testEveryRunSetsTheServersTimeoutAgain() async throws {
        let driver = try await driver(writes: true)
        _ = try await driver.run("SET SESSION max_execution_time = 0", limit: 10, timeout: .seconds(10))
        let result = try await driver.run("SELECT @@session.max_execution_time", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.rows, [["11000"]])
    }

    func testAWriteRunWritesAndSaysHowMany() async throws {
        let driver = try await driver(writes: true)
        let result = try await driver.run("UPDATE notes SET title = 'x' WHERE id < 3", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.columns, [])
        XCTAssertEqual(result.affected, 2)
        XCTAssertEqual(try mysql("SELECT title FROM margin_test.notes WHERE id = 1"), "x")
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
        XCTAssertEqual(found, .refused("Table 'margin_test.nowhere' doesn't exist"))
        let result = try await driver.run("SELECT 1", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.rows, [["1"]])
    }

    func testLoadDataLocalSendsNoFile() async throws {
        let driver = try await driver(writes: true)
        let found = await Self.failure { try await driver.run("LOAD DATA LOCAL INFILE '/etc/hosts' INTO TABLE notes", limit: 10, timeout: .seconds(10)) }
        XCTAssertNotNil(found)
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

    func testAPasswordOutsideASCIISignsIn() async throws {
        try mysql("DROP USER IF EXISTS ligature; CREATE USER ligature IDENTIFIED WITH caching_sha2_password BY 'pa\u{FB01}'; GRANT SELECT ON margin_test.* TO ligature")
        let driver = MySQLDriver(transport: transport)
        try await driver.open(connection(user: "ligature"), password: "pa\u{FB01}")
        let result = try await driver.run("SELECT current_user()", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.rows, [["ligature@%"]])
    }

    func testACertificateThisMacDoesNotTrustIsRefused() async throws {
        let driver = MySQLDriver(transport: .init(tlsOnLoopback: true))
        let found = await Self.openFailure(driver, connection(), server.password)
        XCTAssertEqual(found, .refused("Margin does not trust the certificate 127.0.0.1 sent"))
    }

    func testANameTheCertificateDoesNotCoverIsRefused() async throws {
        let driver = MySQLDriver(transport: transport)
        let found = await Self.openFailure(driver, connection(host: "localhost"), server.password)
        XCTAssertEqual(found, .refused("Margin does not trust the certificate localhost sent"))
    }

    // MARK: Servers that misbehave

    private func signIn(to fake: FakeServer, transport: MySQLDriver.Transport = .standard, writes: Bool = false) async -> DatabaseFailure? {
        var target = connection(writes: writes)
        target.port = fake.port
        return await Self.openFailure(MySQLDriver(transport: transport), target, "pencil")
    }

    func testAServerWithoutTLSIsRefusedOffThisMac() async throws {
        let fake = try FakeServer { client in
            try client.packet(FakeClient.greeting(tls: false), 0)
            _ = try? client.read(1)
        }
        defer { fake.stop() }
        let found = await signIn(to: fake, transport: .init(tlsOnLoopback: true))
        XCTAssertEqual(found, .refused("127.0.0.1 does not offer TLS, and Margin needs it for a server off this Mac"))
    }

    /// On this Mac a server without TLS gets a second, plain connection, and the scramble alone crosses it.
    func testAServerOnThisMacWithoutTLSGetsPlainTCP() async throws {
        let response = Mailbox<Data>()
        let fake = try FakeServer(FakeClient.plain { client in
            try client.packet(FakeClient.greeting(tls: false), 0)
            let answer = try client.packet()
            response.put(answer.payload)
            try client.packet(FakeClient.ok, 2)
            _ = try client.packet()
            try client.packet(FakeClient.ok, 1)
            _ = try? client.read(1)
        })
        defer { fake.stop() }
        let found = await signIn(to: fake)
        XCTAssertNil(found)
        let sent = try XCTUnwrap(response.take(by: .now() + 1))
        XCTAssertEqual(sent.prefix(4).reversed().reduce(0) { $0 << 8 | UInt32($1) } & MySQLCapability.ssl, 0)
        XCTAssertNotNil(sent.range(of: MySQLAuth.cachingSHA2("pencil", scramble: FakeClient.scramble)), "the scrambled answer, never the password")
        XCTAssertNil(sent.range(of: Data("pencil".utf8)))
    }

    func testAServerWantingTheWholePasswordWithoutTLSIsRefused() async throws {
        let fake = try FakeServer(FakeClient.plain { client in
            try client.packet(FakeClient.greeting(tls: false), 0)
            _ = try client.packet()
            try client.packet(Data([0x01, 0x04]), 2)
            _ = try? client.read(1)
        })
        defer { fake.stop() }
        let found = await signIn(to: fake)
        XCTAssertEqual(found, .refused("This server wants the whole password, which Margin sends only over TLS, and 127.0.0.1 offers none"))
    }

    func testAServerAskingForAPlainTextPasswordIsRefused() async throws {
        let fake = try FakeServer(FakeClient.plain { client in
            try client.packet(FakeClient.greeting(tls: false), 0)
            _ = try client.packet()
            try client.packet(Data([0xFE]) + Data("mysql_clear_password\0".utf8), 2)
            _ = try? client.read(1)
        })
        defer { fake.stop() }
        let found = await signIn(to: fake)
        XCTAssertEqual(found, .refused("This server asks for the password in plain text, which Margin does not send"))
    }

    /// A server can ask for any file at all, so Margin answers with an empty one, whatever it names.
    func testAServerAskingForALocalFileGetsNone() async throws {
        let asked = Mailbox<Data>()
        let fake = try FakeServer(FakeClient.plain { client in
            try client.packet(FakeClient.greeting(tls: false), 0)
            _ = try client.packet()
            try client.packet(FakeClient.ok, 2)
            _ = try client.packet()
            try client.packet(FakeClient.ok, 1)
            _ = try client.packet()
            try client.packet(Data([0xFB]) + Data("/Users/someone/.ssh/id_ed25519".utf8), 1)
            asked.put(try client.packet().payload)
            try client.packet(Data([0xFF, 0x10, 0x04]) + Data("#HY000no file".utf8), 3)
            while let next = try? client.packet() { try client.packet(FakeClient.ok, next.sequence &+ 1) }
        })
        defer { fake.stop() }
        var target = connection(writes: true)
        target.port = fake.port
        let driver = MySQLDriver()
        try await driver.open(target, password: "pencil")
        let found = await Self.failure { try await driver.run("SELECT 1", limit: 10, timeout: .seconds(5)) }
        XCTAssertEqual(found, .refused("no file"))
        XCTAssertEqual(asked.take(by: .now() + 1), Data())
    }

    /// A packet Margin cannot read leaves the rest of the answer unread, so the session goes with
    /// it, and the next run signs in again instead of reading what the first left behind.
    func testAPacketMarginCannotReadEndsTheSession() async throws {
        let damages = ["a column count past 4,096": Data([0xFC, 0xFF, 0xFF]), "a row past its packet": Data([0x01]), "a packet past 64 MB": Data([0xFF, 0xFF, 0xFF, 1])]
        for (name, damage) in damages {
            let fake = try FakeServer(FakeClient.plain(
                { client in
                    try client.packet(FakeClient.greeting(tls: false), 0)
                    _ = try client.packet()
                    try client.packet(FakeClient.ok, 2)
                    _ = try client.packet()
                    try client.packet(FakeClient.ok, 1)
                    _ = try client.packet()
                    if name == "a packet past 64 MB" {
                        for number in 1...5 { try client.send(damage.prefix(3) + [UInt8(number)] + Data(repeating: 0, count: 0xFF_FFFF)) }
                    } else if name == "a row past its packet" {
                        try client.packet(damage, 1)
                        try client.packet(Data([3]) + Data("def".utf8) + Data([0, 0, 0, 1, 0x6E, 0]) + Data(repeating: 0, count: 13), 2)
                        try client.packet(Data([0x09, 0x31]), 3)
                    } else {
                        try client.packet(damage, 1)
                    }
                    while (try? client.read(1)) != nil {}
                },
                { client in
                    try client.packet(Data([0xFF, 0x10, 0x04]) + Data("second sign-in".utf8), 0)
                }
            ))
            defer { fake.stop() }
            var target = connection(writes: true)
            target.port = fake.port
            let driver = MySQLDriver()
            try await driver.open(target, password: "pencil")
            let first = await Self.failure { try await driver.run("SELECT 1", limit: 10, timeout: .seconds(5)) }
            XCTAssertNotNil(first, name)
            let second = await Self.failure { try await driver.run("SELECT 1", limit: 10, timeout: .seconds(5)) }
            XCTAssertEqual(second, .refused("second sign-in"), name)
        }
    }

    func testAServerThatNeverAnswersTheSignInLetsGo() async throws {
        let fake = try FakeServer { client in
            _ = try? client.read(1)
        }
        defer { fake.stop() }
        let start = ContinuousClock.now
        let found = await signIn(to: fake)
        XCTAssertEqual(found, .refused("127.0.0.1 did not finish signing in within 10 seconds"))
        XCTAssertLessThan(ContinuousClock.now - start, .seconds(13))
    }

    /// KILL QUERY reaches nothing here, so only the five-second hard stop ends the run.
    func testAServerThatStopsAnsweringMidQueryLetsGo() async throws {
        let fake = try FakeServer(FakeClient.plain { client in
            try client.packet(FakeClient.greeting(tls: false), 0)
            _ = try client.packet()
            try client.packet(FakeClient.ok, 2)
            _ = try client.packet()
            try client.packet(FakeClient.ok, 1)
            while (try? client.read(1)) != nil {}
        })
        defer { fake.stop() }
        var target = connection(writes: true)
        target.port = fake.port
        let driver = MySQLDriver()
        try await driver.open(target, password: "pencil")
        let start = ContinuousClock.now
        let answer = await Self.failure { try await driver.run("SELECT 1", limit: 10, timeout: .milliseconds(500)) }
        XCTAssertEqual(answer, .timedOut)
        XCTAssertLessThan(ContinuousClock.now - start, .seconds(8))
    }
}

/// MySQL's side of a fake server's script.
private extension FakeClient {
    /// On this Mac the driver tries TLS first, and a greeting without it sends the driver back over
    /// plain TCP, so a plain script needs a first client that only greets.
    static func plain(_ scripts: [@Sendable (FakeClient) throws -> Void]) -> [@Sendable (FakeClient) throws -> Void] {
        [{ client in
            try client.packet(greeting(tls: false), 0)
            _ = try? client.read(1)
        }] + scripts
    }

    static func plain(_ script: @escaping @Sendable (FakeClient) throws -> Void) -> [@Sendable (FakeClient) throws -> Void] {
        plain([script])
    }

    static func plain(_ first: @escaping @Sendable (FakeClient) throws -> Void, _ second: @escaping @Sendable (FakeClient) throws -> Void) -> [@Sendable (FakeClient) throws -> Void] {
        plain([first, second])
    }

    static let scramble = Data(1...20)
    /// OK, with no rows changed and autocommit on.
    static let ok = Data([0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00])

    /// A greeting like MySQL 26.10's, offering TLS only when told to.
    static func greeting(tls: Bool, plugin: String = "caching_sha2_password") -> Data {
        let capabilities: UInt32 = tls ? 0xDFFF_FFFF : 0xDFFF_FFFF & ~MySQLCapability.ssl
        var data = Data([10]) + Data("26.10.0\0".utf8) + MySQLFrontend.integer(7, 4)
        data += scramble.prefix(8) + [0]
        data += MySQLFrontend.integer(UInt64(capabilities & 0xFFFF), 2) + [45] + MySQLFrontend.integer(2, 2)
        data += MySQLFrontend.integer(UInt64(capabilities >> 16), 2) + [21] + Data(count: 10)
        data += scramble.suffix(12) + [0] + Data(plugin.utf8) + [0]
        return data
    }

    func packet() throws -> (sequence: UInt8, payload: Data) {
        let head = try read(4)
        let length = Int(head[head.startIndex]) | Int(head[head.startIndex + 1]) << 8 | Int(head[head.startIndex + 2]) << 16
        return (head[head.startIndex + 3], length == 0 ? Data() : try read(length))
    }

    func packet(_ payload: Data, _ sequence: UInt8) throws {
        try send(MySQLFrontend.packet(payload, sequence: sequence))
    }
}
#endif
