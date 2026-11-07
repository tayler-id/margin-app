import SQLite3
import XCTest
@testable import Margin

@MainActor
final class DatabaseRunnerTests: XCTestCase {
    private var folder: URL!
    private var database: String { folder.appendingPathComponent("test.db").path }
    private let passwords = MemoryPasswords()
    private var store: ConnectionStore!
    private var runner: DatabaseRunner!

    private func direct(_ sql: String, at path: String? = nil) {
        var db: OpaquePointer?
        XCTAssertEqual(sqlite3_open(path ?? database, &db), SQLITE_OK)
        defer { sqlite3_close(db) }
        XCTAssertEqual(sqlite3_exec(db, sql, nil, nil, nil), SQLITE_OK)
    }

    private func rows() -> Int {
        var db: OpaquePointer?
        sqlite3_open(database, &db)
        defer { sqlite3_close(db) }
        var statement: OpaquePointer?
        sqlite3_prepare_v2(db, "SELECT count(*) FROM notes", -1, &statement, nil)
        defer { sqlite3_finalize(statement) }
        sqlite3_step(statement)
        return Int(sqlite3_column_int(statement, 0))
    }

    @discardableResult
    private func add(_ name: String = "local", writes: Bool = false, environment: DatabaseEnvironment = .development, password: String? = nil, path: String? = nil) throws -> Connection {
        let connection = Connection(id: UUID(), name: name, engine: .sqlite, host: "", port: nil, database: path ?? database, user: nil, environment: environment, allowWrites: writes)
        try store.add(connection, password: password)
        return connection
    }

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("DatabaseRunnerTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        direct("CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT); INSERT INTO notes VALUES (1, 'First'), (2, NULL);")
        store = ConnectionStore(file: nil, passwords: passwords)
        runner = DatabaseRunner(store: store)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    func testAQueryRunsByTheConnectionsName() async throws {
        try add("Local")
        let reply = await runner.run(RunQuery(connection: "local", sql: "SELECT id, title FROM notes ORDER BY id", confirmed: false))
        XCTAssertEqual(reply, QueryReply(columns: ["id", "title"], rows: [["1", "First"], ["2", nil]]))
    }

    func testANameThisMacDoesNotHaveSaysSo() async {
        let reply = await runner.run(RunQuery(connection: "staging", sql: "SELECT 1", confirmed: false))
        XCTAssertEqual(reply.failure, "No connection named staging on this Mac.")
    }

    func testTheTargetDescribesTheConnection() throws {
        try add("staging", writes: true, environment: .production)
        XCTAssertEqual(runner.target(named: "STAGING").target, QueryTargetInfo(name: "staging", engine: .sqlite, environment: .production, allowWrites: true))
        XCTAssertNil(runner.target(named: "gone").target)
    }

    /// The classifier decides when to ask. Should it call a write a read, the database still refuses.
    func testAnUnconfirmedRunIsReadOnly_evenWhereWritesAreOn() async throws {
        try add(writes: true)
        let reply = await runner.run(RunQuery(connection: "local", sql: "DELETE FROM notes", confirmed: false))
        XCTAssertEqual(reply.failure, "attempt to write a readonly database")
        XCTAssertEqual(rows(), 2)
    }

    func testAConfirmedRunWritesWhereWritesAreOn() async throws {
        try add(writes: true)
        let reply = await runner.run(RunQuery(connection: "local", sql: "DELETE FROM notes WHERE id = 1", confirmed: true))
        XCTAssertNil(reply.failure)
        XCTAssertEqual(reply.affected, 1)
        XCTAssertEqual(rows(), 1)
    }

    func testConfirmingCannotOpenAReadOnlyConnection() async throws {
        try add(writes: false)
        let reply = await runner.run(RunQuery(connection: "local", sql: "DELETE FROM notes", confirmed: true))
        XCTAssertEqual(reply.failure, "attempt to write a readonly database")
        XCTAssertEqual(rows(), 2)
    }

    func testAConfirmedRunLeavesTheNextRunReadOnly() async throws {
        try add(writes: true)
        _ = await runner.run(RunQuery(connection: "local", sql: "DELETE FROM notes WHERE id = 1", confirmed: true))
        let reply = await runner.run(RunQuery(connection: "local", sql: "DELETE FROM notes", confirmed: false))
        XCTAssertEqual(reply.failure, "attempt to write a readonly database")
        XCTAssertEqual(rows(), 1)
    }

    func testRowsStopAtAThousand() async throws {
        try add()
        let reply = await runner.run(RunQuery(connection: "local", sql: "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 1500) SELECT x FROM c", confirmed: false))
        XCTAssertEqual(reply.rows.count, 1000)
        XCTAssertTrue(reply.truncated)
    }

    func testAnEditToTheConnectionTakesEffect() async throws {
        var connection = try add()
        _ = await runner.run(RunQuery(connection: "local", sql: "SELECT 1", confirmed: false))
        let other = folder.appendingPathComponent("other.db").path
        direct("CREATE TABLE elsewhere (a int);", at: other)
        connection.database = other
        try store.update(connection, password: nil)
        let reply = await runner.run(RunQuery(connection: "local", sql: "SELECT name FROM sqlite_master", confirmed: false))
        XCTAssertEqual(reply.rows, [["elsewhere"]])
    }

    func testTurningWritesOffTakesEffectAtOnce() async throws {
        var connection = try add(writes: true)
        _ = await runner.run(RunQuery(connection: "local", sql: "DELETE FROM notes WHERE id = 1", confirmed: true))
        connection.allowWrites = false
        try store.update(connection, password: nil)
        let reply = await runner.run(RunQuery(connection: "local", sql: "DELETE FROM notes", confirmed: true))
        XCTAssertEqual(reply.failure, "attempt to write a readonly database")
        XCTAssertEqual(rows(), 1)
    }

    func testAnEngineWithNoDriverSaysSo() async throws {
        let connection = Connection(id: UUID(), name: "my", engine: .mysql, host: "h", port: nil, database: "d", user: nil, environment: .development)
        try store.add(connection, password: nil)
        let reply = await runner.run(RunQuery(connection: "my", sql: "SELECT 1", confirmed: false))
        XCTAssertEqual(reply.failure, "Margin cannot reach MySQL yet.")
    }

    func testAPostgreSQLConnectionGetsTheDriverWithTheSystemsChecks() {
        let connection = Connection(id: UUID(), name: "pg", engine: .postgresql, host: "db", port: nil, database: "app", user: "me", environment: .development)
        let driver = runner.makeDriver(connection) as? PostgresDriver
        XCTAssertNotNil(driver)
        XCTAssertEqual(driver?.transport.trusted, [])
    }

    func testACancelStopsARunAndSaysSo() async throws {
        try add()
        let forever = "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c"
        let running: DatabaseRunner = runner
        async let reply = running.run(RunQuery(connection: "local", sql: forever, confirmed: false))
        try await Task.sleep(for: .milliseconds(150))
        await running.cancel("local")
        let answer = await reply
        XCTAssertEqual(answer.failure, "Stopped.")
    }

    private final class Catcher: DatabaseDriver, @unchecked Sendable {
        var opened: [(writes: Bool, password: String?)] = []
        var limit = 0
        var timeout = Duration.zero
        func open(_ connection: Connection, password: String?) async throws { opened.append((connection.allowWrites, password)) }
        func run(_ sql: String, limit: Int, timeout: Duration) async throws -> QueryResult {
            self.limit = limit
            self.timeout = timeout
            return QueryResult()
        }
        func cancel() async {}
        func schema() async throws -> String { "" }
    }

    func testTheHeldPasswordAndTheBudgetsReachTheDriver() async throws {
        let catcher = Catcher()
        runner.makeDriver = { _ in catcher }
        try add(writes: true, password: "secret")
        _ = await runner.run(RunQuery(connection: "local", sql: "SELECT 1", confirmed: false))
        XCTAssertEqual(catcher.opened.first?.password, "secret")
        XCTAssertEqual(catcher.opened.first?.writes, false)
        XCTAssertEqual(catcher.limit, 1000)
        XCTAssertEqual(catcher.timeout, .seconds(30))
    }

    func testImportSchemaReadsTheConnectionAndNamesItsEngine() async throws {
        try add()
        let reply = await runner.schema(named: "local")
        XCTAssertEqual(reply, SchemaReply(sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT);\n", engine: .sqlite))
    }

    func testImportSchemaOpensReadOnlyWhereWritesAreOn() async throws {
        let catcher = Catcher()
        runner.makeDriver = { _ in catcher }
        try add(writes: true)
        _ = await runner.schema(named: "local")
        XCTAssertEqual(catcher.opened.map(\.writes), [false])
    }

    func testImportSchemaNamesAConnectionThisMacDoesNotHave() async {
        let reply = await runner.schema(named: "staging")
        XCTAssertEqual(reply, SchemaReply(failure: "No connection named staging on this Mac."))
    }

    func testImportSchemaSaysWhatTheDatabaseRefused() async throws {
        try add(path: folder.appendingPathComponent("absent.db").path)
        let reply = await runner.schema(named: "local")
        XCTAssertEqual(reply, SchemaReply(failure: "unable to open database file"))
    }

    /// The driver works on its own queue, so a query that takes a second leaves the main actor, where
    /// the bridge answers the page, free throughout. Ten 10 ms sleeps on it each come back on time.
    func testALongQueryLeavesTheMainActorFree() async throws {
        try add()
        let running: DatabaseRunner = runner
        let long = "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 3000000) SELECT count(*) FROM c"
        let start = ContinuousClock.now
        async let answer = running.run(RunQuery(connection: "local", sql: long, confirmed: false))
        var late = Duration.zero
        for _ in 0..<10 {
            let asked = ContinuousClock.now
            try await Task.sleep(for: .milliseconds(10))
            late = max(late, ContinuousClock.now - asked - .milliseconds(10))
        }
        let measured = ContinuousClock.now - start
        let reply = await answer
        XCTAssertEqual(reply.rows, [["3000000"]])
        XCTAssertLessThan(measured, ContinuousClock.now - start, "the hops ended before the query did")
        XCTAssertLessThan(late, .milliseconds(50))
    }

    func testAPasswordNeverReachesAReply() async throws {
        try add(password: "planted-secret-4471")
        let reply = await runner.run(RunQuery(connection: "local", sql: "SELECT id FROM nowhere", confirmed: false))
        XCTAssertFalse(String(describing: reply).contains("planted-secret-4471"))
        XCTAssertFalse(String(describing: runner.target(named: "local")).contains("planted-secret-4471"))
    }
}
