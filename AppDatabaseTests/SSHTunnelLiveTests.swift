// The trust hook these tests need exists only in Debug builds, as in PostgresDriverTests.
#if DEBUG
import XCTest
@testable import Margin

/// M35.5 (D48) with the real `ssh`: `make db-test` starts an `sshd` on this Mac that takes one key
/// and forwards only to its PostgreSQL, its MySQL and port 1, and these tests reach both databases
/// through it. They run only there, since `make check` opens no port.
final class SSHTunnelLiveTests: XCTestCase {
    private struct Servers {
        let config: URL
        /// The program `ssh` would run to ask for a passphrase. It leaves `<itself>.asked` when run.
        let askpass: String
        let postgresPort: Int
        let postgresPassword: String
        let mysqlPort: Int
        let mysqlPassword: String
        let anchor: Data
    }

    private var servers: Servers!

    override func setUpWithError() throws {
        let env = ProcessInfo.processInfo.environment
        guard let config = env["MARGIN_SSH_CONFIG"], let askpass = env["MARGIN_SSH_ASKPASS"], let pgPort = env["MARGIN_PG_PORT"].flatMap({ Int($0) }), let pgPassword = env["MARGIN_PG_PASSWORD"], let ca = env["MARGIN_PG_CA"],
              let myPort = env["MARGIN_MY_PORT"].flatMap({ Int($0) }), let myPassword = env["MARGIN_MY_PASSWORD"] else { throw PostgresDriverTests.NoServer() }
        servers = Servers(config: URL(fileURLWithPath: config), askpass: askpass, postgresPort: pgPort, postgresPassword: pgPassword, mysqlPort: myPort, mysqlPassword: myPassword, anchor: try Data(contentsOf: URL(fileURLWithPath: ca)))
    }

    /// A connection to `make db-test`'s PostgreSQL, whose host is its address as the SSH host reaches it.
    private func postgres(ssh: String = "margin-db-test", host: String = "127.0.0.1", port: Int? = nil) -> Connection {
        Connection(id: UUID(), name: "pg", engine: .postgresql, host: host, port: port ?? servers.postgresPort, database: "postgres", user: "margin", environment: .development, ssh: ssh)
    }

    /// The driver Margin makes for a connection with an SSH host, with `make db-test`'s ssh config
    /// and its authority in place of the user's and the system's. `localPort` fixes the tunnel's port, so a test can find its `ssh`.
    private func driver(_ engine: DatabaseEngine = .postgresql, localPort: Int? = nil) -> TunneledDriver {
        var options = SSHTunnel.Options(config: servers.config)
        if let localPort { options.freePort = { localPort } }
        let anchor = servers.anchor
        return TunneledDriver(openTunnel: { [options] in try await SSHTunnel.open($0, options: options) }, makeDriver: { port in
            var transport = DatabaseTransport(anchors: [anchor], tlsOnLoopback: true)
            transport.through = port
            return DatabaseDrivers.direct(engine, transport: transport)
        })
    }

    private func failure(_ work: () async throws -> Void) async -> DatabaseFailure? {
        do {
            try await work()
            return nil
        } catch {
            return error as? DatabaseFailure
        }
    }

    /// The programs with a TCP connection on this port of this Mac, as lsof names them. The servers
    /// and the sshd all run as this user, so lsof sees each. A database tells a test its client's
    /// port, and the program that holds that port is the one that dialed the database.
    private func holders(ofPort port: Int) throws -> [String] {
        let list = Process()
        list.executableURL = URL(fileURLWithPath: "/usr/sbin/lsof")
        list.arguments = ["-nP", "-iTCP:\(port)", "-sTCP:ESTABLISHED", "-Fc"]
        let output = Pipe()
        list.standardOutput = output
        list.standardError = FileHandle.nullDevice
        try list.run()
        let data = output.fileHandleForReading.readDataToEndOfFile()
        list.waitUntilExit()
        return String(decoding: data, as: UTF8.self).split(separator: "\n").filter { $0.hasPrefix("c") }.map { String($0.dropFirst()) }.sorted()
    }

    /// How many `ssh` processes forward from this port on this Mac.
    private func tunnels(from port: Int) throws -> Int {
        let find = Process()
        find.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
        find.arguments = ["-f", "ssh .*-L 127.0.0.1:\(port):"]
        let output = Pipe()
        find.standardOutput = output
        try find.run()
        let data = output.fileHandleForReading.readDataToEndOfFile()
        find.waitUntilExit()
        return String(decoding: data, as: UTF8.self).split(separator: "\n").count
    }

    func testAPostgreSQLQueryRunsThroughTheSSHHostOverTLSCheckedAgainstTheDatabasesName() async throws {
        let port = try SSHTunnel.freePort()
        XCTAssertNotEqual(port, servers.postgresPort)
        let driver = driver(localPort: port)
        try await driver.open(postgres(), password: servers.postgresPassword)
        XCTAssertEqual(try tunnels(from: port), 1, "one ssh forwards from the port the driver dials")
        let result = try await driver.run("SELECT 7 AS n, ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result, QueryResult(columns: ["n", "ssl"], rows: [["7", "t"]]), "the session inside the tunnel is TLS, checked for 127.0.0.1, the connection's host")
        // The database is reachable from this Mac both ways, so only the far end of its connection shows which way the driver went.
        let client = try await driver.run("SELECT inet_client_port()", limit: 1, timeout: .seconds(10))
        let far = try XCTUnwrap(client.rows.first?.first.flatMap { $0 }.flatMap { Int($0) })
        let dialed = try holders(ofPort: far)
        XCTAssertTrue(dialed.contains { $0.hasPrefix("sshd") }, "sshd dialed the database: \(dialed)")
        XCTAssertFalse(dialed.contains("Margin"), "Margin did not dial the database itself: \(dialed)")
        let again = try await driver.run("SELECT 8 AS n", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(again.rows, [["8"]])
        XCTAssertEqual(try tunnels(from: port), 1, "the second run used the same tunnel")
    }

    func testLettingGoOfTheDriverEndsItsSSH() async throws {
        let port = try SSHTunnel.freePort()
        var driver: TunneledDriver? = driver(localPort: port)
        try await driver?.open(postgres(), password: servers.postgresPassword)
        XCTAssertEqual(try tunnels(from: port), 1)
        driver = nil
        XCTAssertEqual(try tunnels(from: port), 0)
        let listening = await SSHTunnel.accepts(port)
        XCTAssertFalse(listening, "nothing listens on the port once the tunnel is closed")
    }

    func testThroughTheTunnelACertificateForAnotherNameIsRefused() async {
        let driver = driver()
        let connection = postgres(host: "localhost")
        let password = servers.postgresPassword
        let found = await failure { try await driver.open(connection, password: password) }
        XCTAssertEqual(found, .refused("Margin does not trust the certificate localhost sent"), "the certificate names 127.0.0.1, and the name checked is the connection's host, not the address dialed")
    }

    func testADatabaseTheSSHHostCannotReachSaysWhatSSHSaid() async {
        let driver = driver()
        let connection = postgres(port: 1)
        let password = servers.postgresPassword
        let found = await failure { try await driver.open(connection, password: password) }
        XCTAssertEqual(found, .refused("margin-db-test could not reach 127.0.0.1:1: connect failed: Connection refused"))
        // The same for MySQL, whose driver would say "Nothing is listening" had it dialed the database itself.
        let mysql = self.driver(.mysql)
        let other = Connection(id: UUID(), name: "my", engine: .mysql, host: "127.0.0.1", port: 1, database: "", user: "margin", environment: .development, ssh: "margin-db-test")
        let mysqlPassword = servers.mysqlPassword
        let foundToo = await failure { try await mysql.open(other, password: mysqlPassword) }
        XCTAssertEqual(foundToo, .refused("margin-db-test could not reach 127.0.0.1:1: connect failed: Connection refused"))
    }

    func testAnSSHHostWhoseKeyIsNotKnownIsRefusedWithWhatToDo() async {
        let driver = driver()
        let connection = postgres(ssh: "margin-unknown")
        let password = servers.postgresPassword
        let found = await failure { try await driver.open(connection, password: password) }
        XCTAssertEqual(found, .refused("SSH to margin-unknown failed: Host key verification failed. Connect once with ssh margin-unknown in Terminal to accept its key"))
    }

    func testAnSSHHostThatDoesNotTakeTheKeyIsRefusedAndNothingAsksForAPassphrase() async {
        let driver = driver()
        let connection = postgres(ssh: "margin-denied")
        let password = servers.postgresPassword
        let found = await failure { try await driver.open(connection, password: password) }
        guard case .refused(let reason) = found else { return XCTFail("it opened, or failed another way: \(String(describing: found))") }
        XCTAssertTrue(reason.hasPrefix("SSH to margin-denied failed: "), reason)
        XCTAssertTrue(reason.contains("Permission denied (publickey)"), reason)
        XCTAssertTrue(reason.hasSuffix("Margin uses the keys and the agent your own ssh uses, and cannot ask for a passphrase"), reason)
    }

    /// The sshd takes this key, and the key has a passphrase. With SSH_ASKPASS_REQUIRE=force an
    /// `ssh` that may ask runs the program in SSH_ASKPASS, which here answers with the passphrase.
    /// Margin's `ssh` must not run it, so the key stays locked and the host refuses.
    func testAKeyWithAPassphraseIsRefusedAndNothingIsAskedForIt() async throws {
        let asked = servers.askpass + ".asked"
        try? FileManager.default.removeItem(atPath: asked)
        setenv("SSH_ASKPASS", servers.askpass, 1)
        setenv("SSH_ASKPASS_REQUIRE", "force", 1)
        defer {
            unsetenv("SSH_ASKPASS")
            unsetenv("SSH_ASKPASS_REQUIRE")
        }
        let driver = driver()
        let connection = postgres(ssh: "margin-locked")
        let password = servers.postgresPassword
        let found = await failure { try await driver.open(connection, password: password) }
        guard case .refused(let reason) = found else { return XCTFail("it opened, or failed another way: \(String(describing: found))") }
        XCTAssertTrue(reason.contains("Permission denied (publickey)"), reason)
        XCTAssertFalse(FileManager.default.fileExists(atPath: asked), "ssh ran the program that asks for a passphrase")
    }

    func testAMySQLQueryRunsThroughTheSSHHostOverTLS() async throws {
        let driver = driver(.mysql)
        let connection = Connection(id: UUID(), name: "my", engine: .mysql, host: "127.0.0.1", port: servers.mysqlPort, database: "", user: "margin", environment: .development, ssh: "margin-db-test")
        try await driver.open(connection, password: servers.mysqlPassword)
        let result = try await driver.run("SELECT 7 AS n", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(result.rows, [["7"]])
        let cipher = try await driver.run("SHOW SESSION STATUS LIKE 'Ssl_cipher'", limit: 10, timeout: .seconds(10))
        XCTAssertEqual(cipher.rows.count, 1)
        XCTAssertFalse(cipher.rows.first?.last??.isEmpty ?? true, "the session inside the tunnel is TLS")
        let client = try await driver.run("SELECT host FROM information_schema.processlist WHERE id = CONNECTION_ID()", limit: 1, timeout: .seconds(10))
        let far = try XCTUnwrap(client.rows.first?.first.flatMap { $0 }.flatMap { $0.split(separator: ":").last }.flatMap { Int($0) })
        let dialed = try holders(ofPort: far)
        XCTAssertTrue(dialed.contains { $0.hasPrefix("sshd") }, "sshd dialed the database: \(dialed)")
        XCTAssertFalse(dialed.contains("Margin"), "Margin did not dial the database itself: \(dialed)")
    }

    @MainActor
    func testTheRunnerKeepsOneTunnelForAConnectionAndEndsItWhenTheConnectionGoes() async throws {
        let port = try SSHTunnel.freePort()
        let store = ConnectionStore(file: nil, passwords: MemoryPasswords())
        let connection = postgres()
        try store.add(connection, password: servers.postgresPassword)
        let runner = DatabaseRunner(store: store)
        var asked = 0
        runner.makeDriver = { [self] _ in
            asked += 1
            return driver(localPort: port)
        }
        let first = await runner.run(RunQuery(connection: "pg", sql: "SELECT 9 AS n", confirmed: false))
        XCTAssertEqual(first, QueryReply(columns: ["n"], rows: [["9"]]))
        let second = await runner.run(RunQuery(connection: "pg", sql: "SELECT 10 AS n", confirmed: false))
        XCTAssertEqual(second.rows, [["10"]])
        XCTAssertEqual(asked, 1, "the runner made one driver for both runs")
        XCTAssertEqual(try tunnels(from: port), 1)
        try store.remove(connection.id)
        runner.prune()
        XCTAssertEqual(try tunnels(from: port), 0, "the tunnel ends when the runner lets the connection's session go")
    }
}
#endif
