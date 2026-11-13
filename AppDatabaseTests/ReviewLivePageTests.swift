// The trust hook this needs exists only in Debug builds, as in PostgresDriverTests.
#if DEBUG
import WebKit
import XCTest
@testable import Margin

/// M23.8 across the real bridge and a real PostgreSQL: the built editor page in a web view that is
/// in no window, the real model, and the runner on the server `make db-test` starts. The page's own
/// tests script every reply, so this is where the statements the page writes meet a database, and
/// where a plan the database gives meets the review's rules.
@MainActor
final class ReviewLivePageTests: XCTestCase {
    private struct Server {
        let port: Int
        let password: String
        let anchor: Data
        let bin: String
    }

    private var server: Server!
    private var root: URL!
    private var host: EditorHost!
    private var model: AppModel!
    private var runner: DatabaseRunner!

    /// psql, so a check never trusts the driver for what the server holds.
    @discardableResult
    private func psql(_ sql: String) throws -> String {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "\(server.bin)/psql")
        process.arguments = ["-h", "127.0.0.1", "-p", "\(server.port)", "-U", "margin", "-d", "postgres", "-Atqc", sql]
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

    private func note(connection: String) -> String {
        """
        ---
        connection: \(connection)
        ---
        # Orders

        ```sql
        CREATE TABLE review_users (id bigint PRIMARY KEY);
        CREATE TABLE review_orders (id bigint PRIMARY KEY, user_id bigint NOT NULL REFERENCES review_users (id), note text);
        CREATE TABLE review_logs (id bigint PRIMARY KEY);

        SELECT id FROM review_orders WHERE note = 'late';
        UPDATE review_orders SET note = 'seen' WHERE note = 'late';
        ```

        """
    }

    override func setUp() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let port = env["MARGIN_PG_PORT"].flatMap({ Int($0) }), let password = env["MARGIN_PG_PASSWORD"], let ca = env["MARGIN_PG_CA"], let bin = env["MARGIN_PG_BIN"] else { throw PostgresDriverTests.NoServer() }
        server = Server(port: port, password: password, anchor: try Data(contentsOf: URL(fileURLWithPath: ca)), bin: bin)
        // 200,000 orders, 200 of them late, and no index on note. One worker, so a plan's counts are of the whole scan.
        try psql("""
            DROP TABLE IF EXISTS review_orders, review_users, review_logs;
            CREATE TABLE review_users (id bigint PRIMARY KEY);
            CREATE TABLE review_orders (id bigint PRIMARY KEY, user_id bigint NOT NULL REFERENCES review_users (id), note text) WITH (parallel_workers = 0);
            INSERT INTO review_users SELECT n FROM generate_series(1, 100) n;
            INSERT INTO review_orders SELECT n, n % 100 + 1, CASE WHEN n % 1000 = 0 THEN 'late' ELSE 'on time' END FROM generate_series(1, 200000) n;
            ANALYZE review_users;
            ANALYZE review_orders;
            """)
        root = FileManager.default.temporaryDirectory.appendingPathComponent("ReviewLivePageTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let web = try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: web.appendingPathComponent("index.html").path), "the test host holds the built page")
        host = EditorHost(webRoot: web)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ReviewLivePageTests-\(UUID().uuidString)"))
        model = AppModel(editor: host, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        host.onSave = { [model] save in await model?.save(save) ?? SaveResult(outcome: .failed) }
        // Two connections to the one server: pg as a new connection is, read-only, and pgw with writes on.
        let store = ConnectionStore(file: nil, passwords: MemoryPasswords())
        for (name, writes) in [("pg", false), ("pgw", true)] {
            try store.add(Connection(id: UUID(), name: name, engine: .postgresql, host: "127.0.0.1", port: server.port, database: "postgres", user: "margin", environment: .development, allowWrites: writes), password: server.password)
        }
        let runner = DatabaseRunner(store: store)
        let transport = PostgresDriver.Transport(anchors: [server.anchor], tlsOnLoopback: true)
        runner.makeDriver = { _ in PostgresDriver(transport: transport) }
        host.onQueryTarget = { runner.target(named: $0) }
        host.onRunQuery = { await runner.run($0) }
        self.runner = runner
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    /// Opens the note with the connection it names, and puts the caret in the statement that holds `text`.
    private func open(connection: String, caretAfter text: String) async throws {
        try Data(note(connection: connection).utf8).write(to: root.appendingPathComponent("Orders.md"))
        try await model.choose(root, remember: false)
        await model.stopWatching()
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Orders.md"))
        try await host.send(.runCommand(RunCommand(name: "caret", text: text)))
    }

    private func page(_ script: String) async throws -> Any? {
        try await host.webView.callAsyncJavaScript(script, arguments: [:], contentWorld: .page)
    }

    /// The Review list's rows, each as its lines: its group's kicker when it leads the group, its mark and title, its detail.
    private func rows() async throws -> [[String]] {
        let found = try await page("""
            return [...document.querySelectorAll('[role=listbox][aria-label="Review"] [role=option]')].map((item) =>
              [...item.children].filter((child) => !child.classList.contains("cm-review-below")).map((child) =>
                [...child.childNodes].map((node) => (node.classList && node.classList.contains("cm-list-lead") ? node.textContent + "  " : node.textContent)).join("")));
            """)
        return found as? [[String]] ?? []
    }

    private func text(of selector: String) async throws -> String? {
        try await host.webView.callAsyncJavaScript("return document.querySelector(selector)?.textContent ?? null", arguments: ["selector": selector], contentWorld: .page) as? String
    }

    private func wait(for what: String, until done: () async throws -> Bool) async throws {
        let deadline = Date().addingTimeInterval(20)
        while Date() < deadline {
            if try await done() { return }
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTFail("timed out waiting for \(what)")
    }

    private var late: Int { get throws { Int(try psql("SELECT count(*) FROM review_orders WHERE note = 'late'")) ?? -1 } }

    func testReadTableSizesTakesTheServersOwnNumberForEachTableItHolds() async throws {
        try await open(connection: "pg", caretAfter: "# Orders")
        try await host.send(.runCommand(RunCommand(name: "database.readSizes")))
        try await wait(for: "the list with the server's sizes") { try await self.text(of: ".cm-review .cm-outline-empty")?.isEmpty == false }
        // What the page says is what psql reads from the same catalog, and not a number the test wrote.
        let held = try XCTUnwrap(Int(try psql("SELECT reltuples::bigint FROM pg_class WHERE oid = 'review_orders'::regclass")))
        XCTAssertGreaterThan(held, 100_000, "the table is large enough for the finding to be a warning")
        let said = held.formatted(.number.locale(Locale(identifier: "en_US")))
        let found = try await rows()
        XCTAssertEqual(found, [
            ["Indexes", "! Warning  review_orders.user_id references review_users and has no index, and pg holds about \(said) rows in review_orders", "Inferred · line 8"],
            ["Queries", "! Warning  review_orders.note is filtered on, and no index starts with it, and pg holds about \(said) rows in review_orders", "Inferred · line 11"],
            ["! Warning  review_orders.note is filtered on, and no index starts with it, and pg holds about \(said) rows in review_orders", "Inferred · line 12"],
        ])
        // The server has no review_logs, which the note defines.
        let last = try await text(of: ".cm-review .cm-outline-empty")
        XCTAssertEqual(last, "Table sizes are from pg. It gave none for review_logs.")
    }

    func testRunPlanGetsAFindingFromALivePlanOnAReadOnlyConnection() async throws {
        try await open(connection: "pg", caretAfter: "SELECT id FROM review_orders")
        try await host.send(.runCommand(RunCommand(name: "database.runPlan")))
        try await wait(for: "the plan's finding") { try await self.rows().count == 4 }
        let found = try await rows()
        XCTAssertEqual(found.last, ["Plans", "i Note  Seq Scan on review_orders reads every row and keeps those where (note = 'late'::text)", "Observed on pg · line 11"])
        let chosen = try await page("return document.querySelector('[role=listbox][aria-label=\"Review\"] [role=option][aria-selected=true]')?.textContent ?? null") as? String
        XCTAssertEqual(chosen?.contains("Seq Scan on review_orders"), true, "the finding that came is the chosen row")
    }

    func testRunPlanWithAnalyzeMeasuresASelectWithNoSheetAndTheFindingHoldsWhatHappened() async throws {
        try await open(connection: "pg", caretAfter: "SELECT id FROM review_orders")
        try await host.send(.runCommand(RunCommand(name: "database.runPlanAnalyze")))
        try await wait(for: "the measured plan's finding") { try await self.rows().count == 4 }
        let found = try await rows()
        XCTAssertEqual(found.last, ["Plans", "i Note  Seq Scan on review_orders read 200,000 rows to keep 200", "Observed on pg · line 11"])
        let sheet = try await text(of: "[role=dialog][aria-label=\"Run Statement\"]")
        XCTAssertNil(sheet, "a SELECT runs as Run runs it, with no sheet")
    }

    func testAnalyzeOfAWriteShowsTheSheetAndTheStatementRunsOnlyAfterRun() async throws {
        try await open(connection: "pgw", caretAfter: "UPDATE review_orders")
        XCTAssertEqual(try late, 200)
        try await host.send(.runCommand(RunCommand(name: "database.runPlanAnalyze")))
        try await wait(for: "the sheet") { try await self.text(of: "[role=dialog][aria-label=\"Run Statement\"]") != nil }
        let target = try await text(of: ".run-sheet-target")
        XCTAssertEqual(target, "pgw, Development")
        let operation = try await text(of: ".run-sheet-operations li")
        XCTAssertEqual(operation, "EXPLAIN ANALYZE UPDATE on review_orders")
        let effects = try await text(of: ".run-sheet-effects")
        XCTAssertEqual(effects, "This changes rows, and Margin cannot undo it.")
        XCTAssertEqual(try late, 200, "nothing ran while the sheet waited")
        _ = try await page("[...document.querySelectorAll('.run-sheet button')].find((button) => button.textContent === 'Run').click(); return null")
        // EXPLAIN ANALYZE runs the statement, which is why the sheet came first.
        try await wait(for: "the update to land") { try self.late == 0 }
        XCTAssertEqual(try psql("SELECT count(*) FROM review_orders WHERE note = 'seen'"), "200")
    }

    func testAReadOnlyConnectionRefusesAnalyzeOfAWriteAndStillGivesItsPlainPlan() async throws {
        try await open(connection: "pg", caretAfter: "UPDATE review_orders")
        try await host.send(.runCommand(RunCommand(name: "database.runPlanAnalyze")))
        try await wait(for: "the refusal") { try await self.text(of: ".toast") != nil }
        let refusal = try await text(of: ".toast")
        XCTAssertEqual(refusal, "pg is read-only, so Margin did not run EXPLAIN ANALYZE UPDATE on review_orders.")
        XCTAssertEqual(try late, 200)
        // A plain EXPLAIN runs nothing, so the same statement's plan comes over the read-only connection.
        try await host.send(.runCommand(RunCommand(name: "database.runPlan")))
        try await wait(for: "the plain plan's finding") { try await self.rows().count == 4 }
        let found = try await rows()
        XCTAssertEqual(found.last, ["Plans", "i Note  Seq Scan on review_orders reads every row and keeps those where (note = 'late'::text)", "Observed on pg · line 12"])
        XCTAssertEqual(try late, 200, "explaining an update changed no row")
    }
}
#endif
