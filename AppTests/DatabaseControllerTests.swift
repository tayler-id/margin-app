import SQLite3
import XCTest
@testable import Margin

@MainActor
final class DatabaseControllerTests: XCTestCase {
    private var folder: URL!
    private var file: URL { folder.appendingPathComponent("connections.json") }
    private var database: String { folder.appendingPathComponent("test.db").path }
    private let passwords = MemoryPasswords()
    private var controller: DatabaseController!

    private func draft(_ name: String = "local", path: String? = nil) -> ConnectionDraft {
        var draft = ConnectionDraft()
        draft.name = name
        draft.database = path ?? database
        return draft
    }

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("DatabaseControllerTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var db: OpaquePointer?
        XCTAssertEqual(sqlite3_open(database, &db), SQLITE_OK)
        sqlite3_exec(db, "CREATE TABLE t (a int)", nil, nil, nil)
        sqlite3_close(db)
        controller = DatabaseController(store: ConnectionStore(file: file, passwords: passwords))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    func testANewDraftIsReadOnlySQLiteInDevelopment() {
        let draft = ConnectionDraft()
        XCTAssertEqual(draft.engine, .sqlite)
        XCTAssertEqual(draft.environment, .development)
        XCTAssertFalse(draft.allowWrites)
    }

    func testADraftRoundTripsThroughAConnection() {
        let connection = Connection(id: UUID(), name: "staging", engine: .postgresql, host: "db", port: nil, database: "app", user: "me", environment: .production, allowWrites: true)
        XCTAssertEqual(ConnectionDraft(connection).connection, connection)
    }

    func testANameLosesItsSpacesAndAnEmptyUserIsNone() {
        var one = draft("  local ")
        one.user = ""
        XCTAssertEqual(one.connection.name, "local")
        XCTAssertNil(one.connection.user)
    }

    func testAnEmptyPasswordFieldLeavesTheOneHeld() {
        var one = draft()
        XCTAssertNil(one.newPassword)
        one.password = "secret"
        XCTAssertEqual(one.newPassword, "secret")
    }

    func testTheSummaryNamesEngineEnvironmentAndWrites() {
        var one = draft()
        XCTAssertEqual(one.connection.summary, "SQLite, Development, read-only")
        one.environment = .production
        one.allowWrites = true
        XCTAssertEqual(one.connection.summary, "SQLite, Production, writes on")
    }

    func testTheWritesSwitchSaysWhatItMeans() {
        var one = draft()
        XCTAssertNil(one.writesWarning)
        one.allowWrites = true
        XCTAssertEqual(one.writesWarning, "Each write here asks you first.")
        one.environment = .production
        XCTAssertEqual(one.writesWarning, "Each write here asks you to type this connection's name.")
    }

    func testSavingAddsAndThenUpdates() {
        var one = draft()
        XCTAssertNil(controller.save(one))
        one.name = "renamed"
        XCTAssertNil(controller.save(one))
        XCTAssertEqual(controller.connections().list.map(\.name), ["renamed"])
    }

    func testAConnectionNeedsANameAndADatabase() {
        XCTAssertEqual(controller.save(draft("  ")), "A connection needs a name.")
        XCTAssertEqual(controller.save(draft("local", path: "")), "A connection needs a database.")
        XCTAssertEqual(controller.connections().list, [])
    }

    func testATakenNameSaysSo() {
        XCTAssertNil(controller.save(draft("local")))
        XCTAssertEqual(controller.save(draft("LOCAL")), "A connection is already named LOCAL.")
    }

    func testADamagedFileSaysSoEverywhere() throws {
        try Data("not json".utf8).write(to: file)
        XCTAssertEqual(controller.connections().problem, "Margin cannot read connections.json, so it left the file alone.")
        XCTAssertEqual(controller.save(draft()), "Margin cannot read connections.json, so it left the file alone.")
    }

    func testRemovingGoesThrough() {
        let one = draft()
        XCTAssertNil(controller.save(one))
        XCTAssertNil(controller.remove(one.id))
        XCTAssertEqual(controller.connections().list, [])
    }

    func testTestingARealFileConnects() async {
        let answer = await controller.test(draft())
        XCTAssertEqual(answer, "Connected.")
    }

    func testTestingAMissingFileSaysWhatSQLiteSaid() async {
        let answer = await controller.test(draft(path: folder.appendingPathComponent("gone.db").path))
        XCTAssertEqual(answer, "Unable to open database file.")
    }

    func testTestingSavesNothing() async {
        var one = draft()
        one.password = "secret"
        _ = await controller.test(one)
        XCTAssertEqual(controller.connections().list, [])
        XCTAssertNil(passwords.read(one.id))
    }

    private final class PasswordCatcher: DatabaseDriver, @unchecked Sendable {
        var given: [String?] = []
        func open(_ connection: Connection, password: String?) async throws { given.append(password) }
        func run(_ sql: String, limit: Int, timeout: Duration) async throws -> QueryResult { QueryResult() }
        func cancel() async {}
        func schema() async throws -> String { "" }
    }

    func testATestUsesTheTypedPassword_elseTheOneHeld() async throws {
        let catcher = PasswordCatcher()
        controller.makeDriver = { _ in catcher }
        var one = draft()
        one.password = "typed"
        XCTAssertNil(controller.save(one))
        _ = await controller.test(one)
        one.password = ""
        _ = await controller.test(one)
        XCTAssertEqual(catcher.given, ["typed", "typed"])
        one.password = "newer"
        _ = await controller.test(one)
        XCTAssertEqual(catcher.given.last, "newer")
        XCTAssertEqual(passwords.read(one.id), "typed", "testing changed nothing held")
    }

    func testEachServerEngineNamesItsDefaultPort() {
        XCTAssertEqual(DatabaseEngine.allCases.map(\.defaultPort), [nil, 5432, 3306])
    }

    func testAMySQLConnectionGetsTheDriverWithTheSystemsChecks() {
        let connection = Connection(id: UUID(), name: "my", engine: .mysql, host: "db", port: nil, database: "app", user: "me", environment: .development)
        let driver = controller.makeDriver(connection) as? MySQLDriver
        XCTAssertNotNil(driver)
        XCTAssertEqual(driver?.transport.trusted, [])
        XCTAssertEqual(driver?.transport.loopbackTLS, false)
    }

    func testAPostgreSQLConnectionGetsTheDriverWithTheSystemsChecks() {
        let connection = Connection(id: UUID(), name: "pg", engine: .postgresql, host: "db", port: nil, database: "app", user: "me", environment: .development)
        let driver = controller.makeDriver(connection) as? PostgresDriver
        XCTAssertNotNil(driver)
        XCTAssertEqual(driver?.transport.trusted, [])
        XCTAssertEqual(driver?.transport.loopbackTLS, false)
    }

    /// M35.5: the SSH host field, which a file on this Mac never keeps.
    func testADraftCarriesItsSSHHostAndAnEmptyFieldIsNone() {
        var one = draft("pg")
        one.engine = .postgresql
        one.host = "db"
        one.user = "me"
        XCTAssertNil(one.connection.ssh)
        one.ssh = "  me@bastion "
        XCTAssertEqual(one.connection.ssh, "me@bastion")
        one.ssh = "   "
        XCTAssertNil(one.connection.ssh)
        let connection = Connection(id: UUID(), name: "pg", engine: .postgresql, host: "db", port: 6543, database: "app", user: "me", environment: .development, ssh: "bastion:2222")
        XCTAssertEqual(ConnectionDraft(connection).ssh, "bastion:2222")
        XCTAssertEqual(ConnectionDraft(connection).connection, connection)
        one.ssh = "bastion"
        one.engine = .sqlite
        XCTAssertNil(one.connection.ssh, "a file on this Mac goes through no host")
    }

    func testAnSSHHostThatSSHCouldMisreadIsRefusedOnSaveAndAGoodOneIsKept() {
        var one = draft("pg")
        one.engine = .postgresql
        one.host = "db"
        one.user = "me"
        for ssh in ["-oProxyCommand=open -a Calculator", "me@bastion extra", "bastion:0"] {
            one.ssh = ssh
            XCTAssertEqual(controller.save(one), "An SSH host is a host or user@host, with :port when the port is not 22.", ssh)
        }
        XCTAssertEqual(controller.connections().list, [])
        one.ssh = "me@bastion:2222"
        XCTAssertNil(controller.save(one))
        XCTAssertEqual(controller.connections().list.map(\.ssh), ["me@bastion:2222"])
    }

    func testTheSummaryNamesTheSSHHost() {
        let connection = Connection(id: UUID(), name: "pg", engine: .postgresql, host: "db", port: nil, database: "app", user: "me", environment: .production, ssh: "me@bastion")
        XCTAssertEqual(connection.summary, "PostgreSQL, Production, read-only, through me@bastion")
    }

    func testADraftCarriesItsPort() {
        var one = draft()
        one.port = " 6543 "
        XCTAssertEqual(one.connection.port, 6543)
        one.port = ""
        XCTAssertNil(one.connection.port)
        let connection = Connection(id: UUID(), name: "pg", engine: .postgresql, host: "db", port: 6543, database: "app", user: "me", environment: .development)
        XCTAssertEqual(ConnectionDraft(connection).port, "6543")
    }

    func testAServerConnectionNeedsAHostAUserAndARealPort() {
        var one = draft("pg")
        one.engine = .postgresql
        one.user = "me"
        XCTAssertEqual(controller.save(one), "A connection needs a host.")
        one.host = "db"
        one.user = ""
        XCTAssertEqual(controller.save(one), "A connection needs a user.")
        one.user = "me"
        for port in ["70000", "0", "abc"] {
            one.port = port
            XCTAssertEqual(controller.save(one), "A port is a number from 1 to 65535.", port)
        }
        one.port = "5433"
        XCTAssertNil(controller.save(one))
        XCTAssertEqual(controller.connections().list.first?.port, 5433)
    }

    func testSettingsShowsConnectionsAndTheirProblem() {
        let window = SettingsModel()
        window.show(connections: [draft("local").connection], problem: "Trouble.")
        XCTAssertEqual(window.connections.map(\.name), ["local"])
        XCTAssertEqual(window.databaseProblem, "Trouble.")
    }

    func testSettingsHandsSavesAndRemovesToTheApp() async {
        let window = SettingsModel()
        var saved: [String] = []
        var removed: [UUID] = []
        window.onSaveConnection = {
            saved.append($0.name)
            return "Refused."
        }
        window.onRemoveConnection = { removed.append($0) }
        XCTAssertEqual(window.saveConnection(draft("local")), "Refused.")
        // Remove asks about a connection the pane lists, by its name.
        let gone = draft("gone").connection
        window.show(connections: [gone], problem: nil)
        await window.removeConnection(gone.id)
        XCTAssertEqual(saved, ["local"])
        XCTAssertEqual(removed, [gone.id])
    }
}
