import XCTest
@testable import Margin

@MainActor
final class ConnectionStoreTests: XCTestCase {
    private var folder: URL!
    private var file: URL { folder.appendingPathComponent("connections.json") }
    private let passwords = MemoryPasswords()
    private var store: ConnectionStore!

    private func connection(_ name: String = "staging", engine: DatabaseEngine = .postgresql) -> Connection {
        Connection(id: UUID(), name: name, engine: engine, host: "db.example.com", port: 5432, database: "app", user: "reader", environment: .test)
    }

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("ConnectionStoreTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        store = ConnectionStore(file: file, passwords: passwords)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    func testNoFileMeansNoConnections() throws {
        XCTAssertEqual(try store.load(), [])
    }

    func testAConnectionRoundTripsThroughTheFile() throws {
        let saved = connection()
        try store.add(saved, password: nil)
        XCTAssertEqual(try ConnectionStore(file: file, passwords: passwords).load(), [saved])
    }

    /// M35.5: the SSH host a connection goes through is kept, and a file from before SSH hosts reads with none.
    func testAConnectionKeepsItsSSHHostAndAnOlderFileReadsWithNone() throws {
        var saved = connection()
        saved.ssh = "me@bastion:2222"
        try store.add(saved, password: nil)
        XCTAssertEqual(try ConnectionStore(file: file, passwords: passwords).load(), [saved])
        XCTAssertTrue(try String(contentsOf: file, encoding: .utf8).contains("\"ssh\" : \"me@bastion:2222\""))
        let older = "{\"version\":1,\"connections\":[{\"id\":\"\(saved.id.uuidString)\",\"name\":\"staging\",\"engine\":\"postgresql\",\"host\":\"db.example.com\",\"port\":5432,\"database\":\"app\",\"user\":\"reader\",\"environment\":\"test\",\"allowWrites\":false}]}"
        try Data(older.utf8).write(to: file)
        var plain = saved
        plain.ssh = nil
        XCTAssertEqual(try store.load(), [plain])
    }

    func testWritesStartOff() {
        XCTAssertFalse(connection().allowWrites)
    }

    func testThePasswordGoesToItsStoreAndNowhereElse() throws {
        let planted = "planted-secret-4471"
        let saved = connection()
        try store.add(saved, password: planted)
        XCTAssertEqual(passwords.read(saved.id), planted)
        let everything = try FileManager.default.subpathsOfDirectory(atPath: folder.path)
        XCTAssertFalse(everything.isEmpty)
        for name in everything {
            let bytes = try Data(contentsOf: folder.appendingPathComponent(name))
            XCTAssertNil(bytes.range(of: Data(planted.utf8)), name)
        }
        XCTAssertFalse(String(describing: try store.load()).contains(planted))
    }

    func testTheFileHoldsNoPasswordField() throws {
        try store.add(connection(), password: "secret")
        let text = try String(contentsOf: file, encoding: .utf8)
        XCTAssertFalse(text.lowercased().contains("password"), text)
    }

    func testOnlyThisUserCanReadTheFile() throws {
        try store.add(connection(), password: nil)
        let mode = try XCTUnwrap(FileManager.default.attributesOfItem(atPath: file.path)[.posixPermissions] as? NSNumber)
        XCTAssertEqual(mode.intValue, 0o600)
    }

    func testAnEditKeepsThePasswordUnlessItGivesANewOne() throws {
        var saved = connection()
        try store.add(saved, password: "first")
        saved.database = "other"
        try store.update(saved, password: nil)
        XCTAssertEqual(passwords.read(saved.id), "first")
        XCTAssertEqual(try store.load().first?.database, "other")
        try store.update(saved, password: "second")
        XCTAssertEqual(passwords.read(saved.id), "second")
    }

    func testRemovingAConnectionRemovesItsPassword() throws {
        let saved = connection()
        try store.add(saved, password: "secret")
        try store.remove(saved.id)
        XCTAssertEqual(try store.load(), [])
        XCTAssertNil(passwords.read(saved.id))
    }

    func testANameIsTakenOnce_whateverItsCase() throws {
        try store.add(connection("staging"), password: nil)
        XCTAssertThrowsError(try store.add(connection("Staging"), password: nil)) { XCTAssertEqual($0 as? ConnectionStore.Failure, .nameTaken("Staging")) }
        XCTAssertEqual(try store.load().count, 1)
    }

    func testRenamingOntoAnotherNameIsRefused_andKeepingItsOwnIsFine() throws {
        var first = connection("one")
        try store.add(first, password: nil)
        try store.add(connection("two"), password: nil)
        first.name = "two"
        XCTAssertThrowsError(try store.update(first, password: nil)) { XCTAssertEqual($0 as? ConnectionStore.Failure, .nameTaken("two")) }
        first.name = "one"
        XCTAssertNoThrow(try store.update(first, password: nil))
    }

    func testANoteFindsItsConnectionByName_whateverItsCase() throws {
        let saved = connection("staging")
        try store.add(saved, password: nil)
        XCTAssertEqual(try store.named("STAGING"), saved)
        XCTAssertNil(try store.named("production"))
    }

    func testADamagedFileIsKept_notOverwritten() throws {
        try Data("not json".utf8).write(to: file)
        XCTAssertThrowsError(try store.load()) { XCTAssertEqual($0 as? ConnectionStore.Failure, .damaged) }
        XCTAssertThrowsError(try store.add(connection(), password: "secret")) { XCTAssertEqual($0 as? ConnectionStore.Failure, .damaged) }
        XCTAssertEqual(try String(contentsOf: file, encoding: .utf8), "not json")
        XCTAssertEqual(passwords.read(UUID()), nil)
    }

    func testAPasswordIsNotKeptWhenTheConnectionCannotBe() throws {
        try Data("not json".utf8).write(to: file)
        let refused = connection()
        _ = try? store.add(refused, password: "secret")
        XCTAssertNil(passwords.read(refused.id))
    }

    func testAnIsolatedRunKeepsConnectionsInMemory() throws {
        let isolated = ConnectionStore(file: nil, passwords: passwords)
        let saved = connection()
        try isolated.add(saved, password: nil)
        XCTAssertEqual(try isolated.load(), [saved])
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), [])
    }

    func testTheFileHasAVersion() throws {
        try store.add(connection(), password: nil)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        XCTAssertEqual(json["version"] as? Int, 1)
    }

    func testKeychainItemsAreOnePerConnection() {
        let id = UUID(uuidString: "00000000-0000-0000-0000-0000000000AB")
        let query = KeychainPasswords.query(for: id ?? UUID())
        XCTAssertEqual(query[kSecAttrService as String] as? String, "com.tayler.margin.database")
        XCTAssertEqual(query[kSecAttrAccount as String] as? String, "00000000-0000-0000-0000-0000000000AB")
    }
}
