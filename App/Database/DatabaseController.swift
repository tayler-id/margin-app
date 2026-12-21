import Foundation

extension DatabaseEngine {
    var title: String {
        switch self {
        case .sqlite: "SQLite"
        case .postgresql: "PostgreSQL"
        case .mysql: "MySQL"
        }
    }

    /// The port a server listens on when the connection names none. SQLite opens a file.
    var defaultPort: Int? {
        switch self {
        case .sqlite: nil
        case .postgresql: 5432
        case .mysql: 3306
        }
    }
}

extension DatabaseEnvironment {
    var title: String { rawValue.capitalized }
}

extension Connection {
    /// One line for the Databases pane.
    var summary: String {
        let through = ssh.flatMap { SSHDestination($0) }.map { host in ", through \(host.port.map { "\(host.target):\($0)" } ?? host.target)" } ?? ""
        return "\(engine.title), \(environment.title), \(allowWrites ? "writes on" : "read-only")\(through)"
    }
}

/// What the Databases pane edits, before it is a connection.
struct ConnectionDraft: Equatable, Identifiable, Sendable {
    let id: UUID
    var name = ""
    var engine = DatabaseEngine.sqlite
    var host = ""
    var port = ""
    var database = ""
    var user = ""
    var password = ""
    /// The SSH host the connection goes through, empty for none (D48).
    var ssh = ""
    var environment = DatabaseEnvironment.development
    var allowWrites = false

    init(id: UUID = UUID()) {
        self.id = id
    }

    init(_ connection: Connection) {
        id = connection.id
        name = connection.name
        engine = connection.engine
        host = connection.host
        port = connection.port.map(String.init) ?? ""
        database = connection.database
        user = connection.user ?? ""
        environment = connection.environment
        allowWrites = connection.allowWrites
        ssh = connection.ssh ?? ""
    }

    var connection: Connection {
        Connection(id: id, name: name.trimmingCharacters(in: .whitespaces), engine: engine, host: host.trimmingCharacters(in: .whitespaces), port: Int(port.trimmingCharacters(in: .whitespaces)), database: database, user: user.isEmpty ? nil : user, environment: environment, allowWrites: allowWrites, ssh: sshHost)
    }

    /// The SSH host as a connection keeps it: none for a blank field, and none for a file on this Mac.
    var sshHost: String? {
        let text = ssh.trimmingCharacters(in: .whitespaces)
        return text.isEmpty || engine == .sqlite ? nil : text
    }

    /// Why the SSH host cannot be used, or nil. Checked before saving, since the text goes to `ssh` as an argument.
    var sshProblem: String? {
        guard let sshHost else { return nil }
        return SSHDestination(sshHost) == nil ? "An SSH host is a host or user@host, with :port when the port is not 22." : nil
    }

    /// Nil for a blank field, which means the engine's own port.
    var portProblem: String? {
        let text = port.trimmingCharacters(in: .whitespaces)
        guard !text.isEmpty else { return nil }
        guard let number = Int(text), (1...65_535).contains(number) else { return "A port is a number from 1 to 65535." }
        return nil
    }

    /// An empty field leaves the password held.
    var newPassword: String? { password.isEmpty ? nil : password }

    /// Said beside the writes switch, since this is the one setting that can cost data.
    var writesWarning: String? {
        guard allowWrites else { return nil }
        return environment == .production ? "Each write here asks you to type this connection's name." : "Each write here asks you first."
    }
}

/// Connections for Settings, in sentences the pane can show.
@MainActor final class DatabaseController {
    let store: ConnectionStore
    /// Nil for an engine Margin cannot reach yet.
    var makeDriver: (Connection) -> any DatabaseDriver = DatabaseDrivers.make

    init(store: ConnectionStore) {
        self.store = store
    }

    func connections() -> (list: [Connection], problem: String?) {
        do {
            return (try store.load(), nil)
        } catch {
            return ([], Self.sentence(error))
        }
    }

    private static func sentence(_ error: any Error) -> String {
        switch error as? ConnectionStore.Failure {
        case .damaged: return "Margin cannot read connections.json, so it left the file alone."
        case .nameTaken(let name): return "A connection is already named \(name)."
        case .passwordLeft: return "Margin removed the connection, and could not delete its password from the Keychain."
        case nil: return "Margin could not save this connection."
        }
    }

    /// Why it could not save, or nil.
    func save(_ draft: ConnectionDraft) -> String? {
        let connection = draft.connection
        if connection.name.isEmpty { return "A connection needs a name." }
        if connection.database.isEmpty { return "A connection needs a database." }
        if connection.engine != .sqlite {
            if connection.host.isEmpty { return "A connection needs a host." }
            if connection.user == nil { return "A connection needs a user." }
            if let problem = draft.portProblem { return problem }
            if let problem = draft.sshProblem { return problem }
        }
        do {
            if try store.load().contains(where: { $0.id == connection.id }) {
                try store.update(connection, password: draft.newPassword)
            } else {
                try store.add(connection, password: draft.newPassword)
            }
            return nil
        } catch {
            return Self.sentence(error)
        }
    }

    func remove(_ id: UUID) -> String? {
        do {
            try store.remove(id)
            return nil
        } catch {
            return Self.sentence(error)
        }
    }

    /// Opens the connection and runs one query, and says how that went. It saves nothing.
    func test(_ draft: ConnectionDraft) async -> String {
        let connection = draft.connection
        let driver = makeDriver(connection)
        do {
            try await driver.open(connection, password: draft.newPassword ?? store.passwords.read(connection.id))
            _ = try await driver.run("SELECT 1", limit: 1, timeout: .seconds(10))
            return "Connected."
        } catch DatabaseFailure.refused(let reason) {
            return reason.prefix(1).uppercased() + reason.dropFirst() + "."
        } catch DatabaseFailure.timedOut {
            return "The connection timed out."
        } catch {
            return "Margin could not connect."
        }
    }
}
