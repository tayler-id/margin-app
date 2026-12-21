import XCTest
@testable import Margin

/// M35.5 (D48): a connection that names an SSH host gets a driver that opens the tunnel first,
/// dials the tunnel's port while it keeps the database's own host as the server's name, and closes
/// the tunnel with its session.
final class TunneledDriverTests: XCTestCase {
    private final class FakeTunnel: DatabaseTunnel, @unchecked Sendable {
        private let lock = NSLock()
        let localPort: Int
        private var open = true
        private var closes = 0
        private var words: String?

        init(port: Int, lastWords: String? = nil) {
            localPort = port
            words = lastWords
        }

        func say(_ line: String) { lock.withLock { words = line } }

        var isOpen: Bool { lock.withLock { open } }
        var lastWords: String? { lock.withLock { words } }
        var closed: Int { lock.withLock { closes } }
        func die() { lock.withLock { open = false } }
        func close() {
            lock.withLock {
                open = false
                closes += 1
            }
        }
    }

    private final class RecordingDriver: DatabaseDriver, @unchecked Sendable {
        private let lock = NSLock()
        private var log: [String] = []
        let failure: DatabaseFailure?

        init(failure: DatabaseFailure? = nil) {
            self.failure = failure
        }

        var calls: [String] { lock.withLock { log } }
        private func note(_ call: String) { lock.withLock { log.append(call) } }

        func open(_ connection: Connection, password: String?) async throws {
            note("open \(connection.host):\(connection.port ?? 0) ssh \(connection.ssh ?? "none") password \(password ?? "none")")
            if let failure { throw failure }
        }

        func run(_ sql: String, limit: Int, timeout: Duration) async throws -> QueryResult {
            note("run \(sql)")
            return QueryResult(columns: ["n"], rows: [["1"]])
        }

        func cancel() async { note("cancel") }
        func schema() async throws -> String {
            note("schema")
            return "CREATE TABLE t (a int);"
        }
    }

    /// What the wrapper was asked for, in order, from any thread.
    private final class Made: @unchecked Sendable {
        private let lock = NSLock()
        private var tunnelsAsked: [String] = []
        private var ports: [Int] = []
        var tunnels: [String] { lock.withLock { tunnelsAsked } }
        var drivers: [Int] { lock.withLock { ports } }
        func tunnel(_ connection: Connection) { lock.withLock { tunnelsAsked.append("\(connection.ssh ?? "none") to \(connection.host):\(connection.port ?? 0)") } }
        func driver(_ port: Int) { lock.withLock { ports.append(port) } }
    }

    private let connection = Connection(id: UUID(), name: "staging", engine: .postgresql, host: "db.internal", port: 5432, database: "app", user: "margin", environment: .development, ssh: "me@bastion")

    func testOpeningStartsTheTunnelThenOpensTheDriverThroughItsPortWithTheDatabasesOwnHost() async throws {
        let tunnel = FakeTunnel(port: 50_123)
        let inner = RecordingDriver()
        let made = Made()
        let driver = TunneledDriver(openTunnel: { made.tunnel($0); return tunnel }, makeDriver: { made.driver($0); return inner })
        try await driver.open(connection, password: "secret")
        XCTAssertEqual(made.tunnels, ["me@bastion to db.internal:5432"])
        XCTAssertEqual(made.drivers, [50_123], "the driver is made to dial the tunnel's port")
        XCTAssertEqual(inner.calls, ["open db.internal:5432 ssh me@bastion password secret"], "the driver keeps the database's host, which is the name its certificate is checked against")
        let result = try await driver.run("SELECT 1", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(result, QueryResult(columns: ["n"], rows: [["1"]]))
        let schema = try await driver.schema()
        XCTAssertEqual(schema, "CREATE TABLE t (a int);")
        await driver.cancel()
        XCTAssertEqual(inner.calls.dropFirst(), ["run SELECT 1", "schema", "cancel"])
        XCTAssertEqual(tunnel.closed, 0)
    }

    func testARunAfterTheTunnelDiedOpensANewTunnelAndANewSession() async throws {
        let tunnels = [FakeTunnel(port: 50_123), FakeTunnel(port: 50_124)]
        let inners = [RecordingDriver(), RecordingDriver()]
        let made = Made()
        let driver = TunneledDriver(openTunnel: { made.tunnel($0); return tunnels[made.tunnels.count - 1] }, makeDriver: { made.driver($0); return inners[made.drivers.count - 1] })
        try await driver.open(connection, password: "secret")
        tunnels[0].die()
        _ = try await driver.run("SELECT 2", limit: 10, timeout: .seconds(5))
        XCTAssertEqual(made.drivers, [50_123, 50_124])
        XCTAssertEqual(tunnels[0].closed, 1, "the dead tunnel is let go")
        XCTAssertEqual(inners[0].calls, ["open db.internal:5432 ssh me@bastion password secret"])
        XCTAssertEqual(inners[1].calls, ["open db.internal:5432 ssh me@bastion password secret", "run SELECT 2"])
    }

    func testADriverThatCannotOpenClosesTheTunnelAndSaysWhatSSHSaidOfTheDatabase() async {
        let tunnel = FakeTunnel(port: 50_123, lastWords: "channel 2: open failed: connect failed: Connection refused")
        let driver = TunneledDriver(openTunnel: { _ in tunnel }, makeDriver: { _ in RecordingDriver(failure: .refused("Margin could not reach db.internal:5432")) })
        do {
            try await driver.open(connection, password: nil)
            XCTFail("it opened")
        } catch {
            XCTAssertEqual(error as? DatabaseFailure, .refused("me@bastion could not reach db.internal:5432: connect failed: Connection refused"))
        }
        XCTAssertEqual(tunnel.closed, 1)

        let quiet = FakeTunnel(port: 50_123, lastWords: "Warning: Permanently added 'bastion' to the list of known hosts.")
        let other = TunneledDriver(openTunnel: { _ in quiet }, makeDriver: { _ in RecordingDriver(failure: .refused("password authentication failed for user margin")) })
        do {
            try await other.open(connection, password: nil)
            XCTFail("it opened")
        } catch {
            XCTAssertEqual(error as? DatabaseFailure, .refused("password authentication failed for user margin"), "what the database said stands when ssh did not say why")
        }
        XCTAssertEqual(quiet.closed, 1)
    }

    /// `ssh` writes its reason a moment after it closes the driver's connection, so the driver's failure can come first.
    func testWhatSSHSaysAMomentAfterTheDriverFailedIsStillWhatTheFailureSays() async {
        let tunnel = FakeTunnel(port: 50_123)
        let driver = TunneledDriver(openTunnel: { _ in tunnel }, makeDriver: { _ in RecordingDriver(failure: .refused("Margin could not reach db.internal:5432")) })
        Task.detached {
            try? await Task.sleep(for: .milliseconds(120))
            tunnel.say("channel 3: open failed: connect failed: No route to host")
        }
        do {
            try await driver.open(connection, password: nil)
            XCTFail("it opened")
        } catch {
            XCTAssertEqual(error as? DatabaseFailure, .refused("me@bastion could not reach db.internal:5432: connect failed: No route to host"))
        }
    }

    func testATunnelThatCannotOpenSaysSoAndNoDriverIsMade() async {
        let made = Made()
        let driver = TunneledDriver(openTunnel: { _ in throw DatabaseFailure.refused("SSH to me@bastion failed: Connection refused") }, makeDriver: { made.driver($0); return RecordingDriver() })
        do {
            try await driver.open(connection, password: nil)
            XCTFail("it opened")
        } catch {
            XCTAssertEqual(error as? DatabaseFailure, .refused("SSH to me@bastion failed: Connection refused"))
        }
        XCTAssertEqual(made.drivers, [])
        do {
            _ = try await driver.run("SELECT 1", limit: 1, timeout: .seconds(1))
            XCTFail("it ran")
        } catch {
            XCTAssertEqual(error as? DatabaseFailure, .notOpen)
        }
    }

    func testLettingGoOfTheDriverClosesItsTunnel() async throws {
        let tunnel = FakeTunnel(port: 50_123)
        var driver: TunneledDriver? = TunneledDriver(openTunnel: { _ in tunnel }, makeDriver: { _ in RecordingDriver() })
        try await driver?.open(connection, password: nil)
        XCTAssertEqual(tunnel.closed, 0)
        driver = nil
        XCTAssertEqual(tunnel.closed, 1)
    }

    func testAConnectionWithAnSSHHostGetsTheTunnelledDriverAndOneWithoutGetsItsEnginesOwn() {
        XCTAssertTrue(DatabaseDrivers.make(connection) is TunneledDriver)
        var mysql = connection
        mysql.engine = .mysql
        XCTAssertTrue(DatabaseDrivers.make(mysql) is TunneledDriver)
        var direct = connection
        direct.ssh = nil
        XCTAssertTrue(DatabaseDrivers.make(direct) is PostgresDriver)
        direct.ssh = "  "
        XCTAssertTrue(DatabaseDrivers.make(direct) is PostgresDriver)
        var file = connection
        file.engine = .sqlite
        XCTAssertTrue(DatabaseDrivers.make(file) is SQLiteDriver, "a file on this Mac goes through no host")
        // The driver inside the tunnelled one dials the tunnel's port, with the system's checks.
        let postgres = DatabaseDrivers.through(.postgresql, port: 50_123) as? PostgresDriver
        XCTAssertEqual(postgres?.transport.through, 50_123)
        XCTAssertEqual(postgres?.transport.trusted, [])
        XCTAssertEqual((DatabaseDrivers.through(.mysql, port: 50_124) as? MySQLDriver)?.transport.through, 50_124)
        XCTAssertNil((DatabaseDrivers.make(direct) as? PostgresDriver)?.transport.through)
    }

    func testThroughATunnelTheSocketDialsThisMacAndStillNamesTheDatabasesHost() {
        XCTAssertEqual(DatabaseSocket.dialed(host: "db.internal", port: 5432, through: nil).host, "db.internal")
        XCTAssertEqual(DatabaseSocket.dialed(host: "db.internal", port: 5432, through: nil).port, 5432)
        XCTAssertEqual(DatabaseSocket.dialed(host: "[fd00::5]", port: 5432, through: nil).host, "fd00::5")
        XCTAssertEqual(DatabaseSocket.dialed(host: "db.internal", port: 5432, through: 50_123).host, "127.0.0.1")
        XCTAssertEqual(DatabaseSocket.dialed(host: "db.internal", port: 5432, through: 50_123).port, 50_123)
        let socket = DatabaseSocket(host: "db.internal", port: 5432, security: .checked(anchors: []), framer: nil, farewell: Data(), label: "test", through: 50_123)
        XCTAssertEqual(socket.host, "db.internal", "errors and the certificate's name are the database's")
        XCTAssertEqual(socket.port, 5432)
        XCTAssertEqual(socket.dial.port, 50_123)
        XCTAssertTrue(socket.checksName, "through a tunnel the name is checked by Margin, since the system would check 127.0.0.1")
        XCTAssertFalse(DatabaseSocket(host: "db.internal", port: 5432, security: .checked(anchors: []), framer: nil, farewell: Data(), label: "test").checksName, "a direct connection leaves the name to the system")
        // The same rule decides TLS through a tunnel as without one: by the database's host, as the SSH host sees it.
        var transport = DatabaseTransport.standard
        transport.through = 50_123
        XCTAssertTrue(PostgresDriver.usesTLS(host: "db.internal", transport: transport))
        XCTAssertFalse(PostgresDriver.usesTLS(host: "localhost", transport: transport), "a database on the SSH host itself is reached over SSH alone")
        XCTAssertEqual(MySQLDriver.security(host: "db.internal", transport: transport), .checked(anchors: []))
        XCTAssertEqual(MySQLDriver.security(host: "127.0.0.1", transport: transport), .unchecked)
    }
}
