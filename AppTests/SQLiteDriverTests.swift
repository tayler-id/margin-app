import SQLite3
import XCTest
@testable import Margin

final class SQLiteDriverTests: XCTestCase {
    private var folder: URL!
    private var file: URL { folder.appendingPathComponent("test.db") }
    private static let endless = "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c"

    /// Set up with SQLite itself, so these tests never trust the driver for what the file holds.
    private func direct(_ sql: String) throws {
        var db: OpaquePointer?
        XCTAssertEqual(sqlite3_open(file.path, &db), SQLITE_OK)
        defer { sqlite3_close(db) }
        var message: UnsafeMutablePointer<CChar>?
        let status = sqlite3_exec(db, sql, nil, nil, &message)
        XCTAssertEqual(status, SQLITE_OK, message.map { String(cString: $0) } ?? "")
    }

    private func count() throws -> Int {
        var db: OpaquePointer?
        XCTAssertEqual(sqlite3_open(file.path, &db), SQLITE_OK)
        defer { sqlite3_close(db) }
        var statement: OpaquePointer?
        sqlite3_prepare_v2(db, "SELECT count(*) FROM notes", -1, &statement, nil)
        defer { sqlite3_finalize(statement) }
        sqlite3_step(statement)
        return Int(sqlite3_column_int(statement, 0))
    }

    private func connection(writes: Bool = false, path: String? = nil) -> Connection {
        Connection(id: UUID(), name: "local", engine: .sqlite, host: "", port: nil, database: path ?? file.path, user: nil, environment: .development, allowWrites: writes)
    }

    private func driver(writes: Bool = false) async throws -> SQLiteDriver {
        let driver = SQLiteDriver()
        try await driver.open(connection(writes: writes), password: nil)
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

    private static func runForever(_ driver: SQLiteDriver) async -> DatabaseFailure? {
        await failure { try await driver.run(endless, limit: 10, timeout: .seconds(60)) }
    }

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("SQLiteDriverTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try direct("CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT, body BLOB, score REAL); INSERT INTO notes VALUES (1, 'First', x'0102', 1.5), (2, NULL, NULL, 2), (3, 'Third', NULL, NULL); CREATE INDEX notes_title ON notes (title);")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    func testAQueryReadsColumnsAndRows() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT id, title, score FROM notes ORDER BY id", limit: 100, timeout: .seconds(5))
        XCTAssertEqual(result.columns, ["id", "title", "score"])
        XCTAssertEqual(result.rows, [["1", "First", "1.5"], ["2", nil, "2.0"], ["3", "Third", nil]])
        XCTAssertFalse(result.truncated)
        XCTAssertNil(result.affected)
    }

    func testABlobShowsItsSize() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT body FROM notes WHERE id = 1", limit: 100, timeout: .seconds(5))
        XCTAssertEqual(result.rows, [["2 bytes"]])
    }

    func testRowsStopAtTheLimit_andSaySo() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT id FROM notes ORDER BY id", limit: 2, timeout: .seconds(5))
        XCTAssertEqual(result.rows, [["1"], ["2"]])
        XCTAssertTrue(result.truncated)
    }

    func testExactlyTheLimitIsNotTruncated() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT id FROM notes", limit: 3, timeout: .seconds(5))
        XCTAssertFalse(result.truncated)
    }

    func testSeveralStatementsReturnTheLast() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT 1; SELECT 2 AS two;", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(result, QueryResult(columns: ["two"], rows: [["2"]]))
    }

    func testATrailingCommentIsNoStatement() async throws {
        let driver = try await driver()
        let result = try await driver.run("SELECT 1 AS one; -- done\n", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(result.rows, [["1"]])
    }

    func testABadQuerySaysWhatTheDatabaseSaid() async throws {
        let driver = try await driver()
        let found = await Self.failure { try await driver.run("SELECT id FROM nowhere", limit: 10, timeout: .seconds(5)) }
        XCTAssertEqual(found, .refused("no such table: nowhere"))
    }

    func testADeleteFailsFromTheDriverItself() async throws {
        let driver = try await driver()
        let found = await Self.failure { try await driver.run("DELETE FROM notes", limit: 10, timeout: .seconds(5)) }
        XCTAssertEqual(found, .refused("attempt to write a readonly database"))
        XCTAssertEqual(try count(), 3)
    }

    func testBothLocksAreOn() async throws {
        let driver = try await driver()
        let result = try await driver.run("PRAGMA query_only", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(result.rows, [["1"]])
    }

    func testAConnectionWithWritesOnHasNoQueryOnlyLock() async throws {
        let driver = try await driver(writes: true)
        let result = try await driver.run("PRAGMA query_only", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(result.rows, [["0"]])
    }

    func testAPragmaCannotTurnReadOnlyOff() async throws {
        let driver = try await driver()
        _ = await Self.failure { try await driver.run("PRAGMA query_only = OFF", limit: 10, timeout: .seconds(5)) }
        let found = await Self.failure { try await driver.run("DELETE FROM notes", limit: 10, timeout: .seconds(5)) }
        XCTAssertNotNil(found)
        XCTAssertEqual(try count(), 3)
    }

    func testAReadOnlyConnectionCannotAttachAnotherFile() async throws {
        let driver = try await driver()
        let other = folder.appendingPathComponent("other.db").path
        let found = await Self.failure { try await driver.run("ATTACH DATABASE '\(other)' AS o; CREATE TABLE o.t (a)", limit: 10, timeout: .seconds(5)) }
        XCTAssertNotNil(found)
        XCTAssertFalse(FileManager.default.fileExists(atPath: other))
    }

    func testAReadOnlyConnectionCannotCopyTheDatabaseOut() async throws {
        let driver = try await driver()
        let copy = folder.appendingPathComponent("copy.db").path
        let found = await Self.failure { try await driver.run("VACUUM INTO '\(copy)'", limit: 10, timeout: .seconds(5)) }
        XCTAssertNotNil(found)
        XCTAssertFalse(FileManager.default.fileExists(atPath: copy))
    }

    func testAConnectionNeverCreatesAFile() async {
        let missing = folder.appendingPathComponent("missing.db").path
        let driver = SQLiteDriver()
        do {
            try await driver.open(connection(path: missing), password: nil)
            XCTFail("it opened")
        } catch {
            XCTAssertEqual(error as? DatabaseFailure, .refused("unable to open database file"))
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: missing))
    }

    func testWritesOnNeverCreatesAFileEither() async {
        let missing = folder.appendingPathComponent("missing.db").path
        let driver = SQLiteDriver()
        try? await driver.open(connection(writes: true, path: missing), password: nil)
        XCTAssertFalse(FileManager.default.fileExists(atPath: missing))
    }

    func testAWriteRunsOnlyWhereWritesAreOn() async throws {
        let driver = try await driver(writes: true)
        let result = try await driver.run("DELETE FROM notes WHERE id = 1", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(result.affected, 1)
        XCTAssertEqual(result.columns, [])
        XCTAssertEqual(try count(), 2)
    }

    private static let leftOpen = DatabaseFailure.refused("This left a transaction open, so Margin rolled it back. End it with COMMIT in the same block to keep it")

    /// M27.R P1.1: the handle stays cached, so a transaction left open would hold every later run
    /// and lock other programs out of the file.
    func testATransactionLeftOpenIsRolledBackAndSaysSo() async throws {
        let driver = try await driver(writes: true)
        let found = await Self.failure { try await driver.run("BEGIN; DELETE FROM notes", limit: 10, timeout: .seconds(5)) }
        XCTAssertEqual(found, Self.leftOpen)
        try direct("DELETE FROM notes WHERE id = 3")
        _ = try await driver.run("DELETE FROM notes WHERE id = 1", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(try count(), 1)
        _ = try await driver.run("BEGIN; DELETE FROM notes WHERE id = 2; COMMIT", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(try count(), 0)
    }

    func testAReadOnlyTransactionLeftOpenIsEndedToo() async throws {
        let driver = try await driver()
        let found = await Self.failure { try await driver.run("BEGIN; SELECT count(*) FROM notes", limit: 10, timeout: .seconds(5)) }
        XCTAssertEqual(found, Self.leftOpen)
        try direct("DELETE FROM notes WHERE id = 3")
        XCTAssertEqual(try count(), 2)
    }

    func testAStoppedRunEndsItsTransaction() async throws {
        let driver = try await driver(writes: true)
        let found = await Self.failure { try await driver.run("BEGIN; DELETE FROM notes WHERE id = 1; \(Self.endless)", limit: 10, timeout: .milliseconds(200)) }
        XCTAssertEqual(found, .timedOut)
        try direct("DELETE FROM notes WHERE id = 3")
        XCTAssertEqual(try count(), 2)
    }

    func testATimeoutStopsALongQuery() async throws {
        let driver = try await driver()
        let start = ContinuousClock.now
        let found = await Self.failure { try await driver.run(Self.endless, limit: 10, timeout: .milliseconds(100)) }
        XCTAssertEqual(found, .timedOut)
        XCTAssertLessThan(ContinuousClock.now - start, .seconds(5))
    }

    func testACancelStopsALongQuery() async throws {
        let driver = try await driver()
        async let found = Self.runForever(driver)
        try await Task.sleep(for: .milliseconds(100))
        await driver.cancel()
        let answer = await found
        XCTAssertEqual(answer, .cancelled)
    }

    func testTheConnectionWorksAfterATimeoutAndACancel() async throws {
        let driver = try await driver()
        _ = await Self.failure { try await driver.run(Self.endless, limit: 10, timeout: .milliseconds(50)) }
        let result = try await driver.run("SELECT count(*) FROM notes", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(result.rows, [["3"]])
    }

    func testAnErrorAfterATimeoutSaysItself() async throws {
        let driver = try await driver()
        _ = await Self.failure { try await driver.run(Self.endless, limit: 10, timeout: .milliseconds(50)) }
        let found = await Self.failure { try await driver.run("SELECT id FROM nowhere", limit: 10, timeout: .seconds(5)) }
        XCTAssertEqual(found, .refused("no such table: nowhere"))
    }

    func testACancelWithNothingRunningLeavesTheNextQueryAlone() async throws {
        let driver = try await driver()
        await driver.cancel()
        let result = try await driver.run("SELECT 1", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(result.rows, [["1"]])
    }

    func testSchemaLeavesOutSQLitesOwnTables() async throws {
        try direct("CREATE TABLE counted (id INTEGER PRIMARY KEY AUTOINCREMENT); INSERT INTO counted DEFAULT VALUES;")
        let driver = try await driver()
        let schema = try await driver.schema()
        XCTAssertTrue(schema.contains("CREATE TABLE counted"))
        XCTAssertFalse(schema.contains("sqlite_sequence"), schema)
    }

    /// web/src/schema/import.test.ts reads this same file back, so the two halves of Import Schema meet.
    func testSchemaGivesTheImportFixtureAndLeavesOutViewsAndTriggers() async throws {
        let fixture = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("web/src/schema/import-fixtures/sqlite-import.sql")
        let tables = try String(contentsOf: fixture, encoding: .utf8)
        try FileManager.default.removeItem(at: file)
        try direct(tables + "CREATE VIEW long_books AS SELECT * FROM books WHERE pages > 500; CREATE TRIGGER books_touch AFTER UPDATE ON books BEGIN UPDATE books SET price = price WHERE id = NEW.id; END;")
        let driver = try await driver()
        let schema = try await driver.schema()
        XCTAssertEqual(schema, tables)
    }

    func testSchemaReturnsTheCreateStatements() async throws {
        let driver = try await driver()
        let schema = try await driver.schema()
        XCTAssertEqual(schema, "CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT, body BLOB, score REAL);\nCREATE INDEX notes_title ON notes (title);\n")
    }

    func testARunBeforeOpenSaysSo() async {
        let driver = SQLiteDriver()
        let found = await Self.failure { try await driver.run("SELECT 1", limit: 10, timeout: .seconds(5)) }
        XCTAssertEqual(found, .notOpen)
    }
}
