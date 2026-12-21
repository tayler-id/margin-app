import Foundation

/// The driver for a connection that names an SSH host (D48, M35.5). It opens the tunnel, then the
/// engine's own driver through the tunnel's port, and closes the tunnel when it is let go, so the
/// tunnel lives as long as the session. A tunnel whose `ssh` has died is opened again on the next run.
final class TunneledDriver: DatabaseDriver, @unchecked Sendable {
    private let openTunnel: @Sendable (Connection) async throws -> any DatabaseTunnel
    /// The engine's driver, made to dial this port on this Mac.
    private let makeDriver: @Sendable (Int) -> any DatabaseDriver
    private let lock = NSLock()
    private var held: (tunnel: any DatabaseTunnel, driver: any DatabaseDriver)?
    private var target: (connection: Connection, password: String?)?

    init(openTunnel: @escaping @Sendable (Connection) async throws -> any DatabaseTunnel, makeDriver: @escaping @Sendable (Int) -> any DatabaseDriver) {
        self.openTunnel = openTunnel
        self.makeDriver = makeDriver
    }

    deinit {
        held?.tunnel.close()
    }

    func open(_ connection: Connection, password: String?) async throws {
        _ = try await connect(connection, password: password)
        lock.withLock { target = (connection, password) }
    }

    /// A new tunnel and a new session through it, in place of any held.
    private func connect(_ connection: Connection, password: String?) async throws -> any DatabaseDriver {
        let old = lock.withLock { () -> (any DatabaseTunnel)? in
            defer { held = nil }
            return held?.tunnel
        }
        old?.close()
        let tunnel = try await openTunnel(connection)
        let driver = makeDriver(tunnel.localPort)
        do {
            try await driver.open(connection, password: password)
        } catch {
            // The driver sees only a connection that closed. `ssh` says why it could not reach the
            // database, a moment after it closes that connection, so its words get 300 ms to arrive.
            var words = tunnel.lastWords
            for _ in 0..<6 where words?.contains("open failed: ") != true {
                try? await Task.sleep(for: .milliseconds(50))
                words = tunnel.lastWords
            }
            tunnel.close()
            if let said = words, let cut = said.range(of: "open failed: ") {
                let ssh = connection.ssh.flatMap { SSHDestination($0) }?.target ?? "The SSH host"
                let port = connection.port ?? connection.engine.defaultPort ?? 0
                throw DatabaseFailure.refused("\(ssh) could not reach \(connection.host.trimmingCharacters(in: .whitespaces)):\(port): \(said[cut.upperBound...])")
            }
            throw error
        }
        lock.withLock { held = (tunnel, driver) }
        return driver
    }

    private func session() async throws -> any DatabaseDriver {
        let (now, target) = lock.withLock { (held, self.target) }
        guard let target else { throw DatabaseFailure.notOpen }
        if let now, now.tunnel.isOpen { return now.driver }
        return try await connect(target.connection, password: target.password)
    }

    func run(_ sql: String, limit: Int, timeout: Duration) async throws -> QueryResult {
        try await session().run(sql, limit: limit, timeout: timeout)
    }

    func cancel() async {
        if let driver = lock.withLock({ held?.driver }) { await driver.cancel() }
    }

    func schema() async throws -> String {
        try await session().schema()
    }
}
