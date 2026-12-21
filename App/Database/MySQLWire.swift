import Foundation
import Network

/// Where the framer leaves the server's greeting, which arrives in plain text before TLS starts,
/// and what Margin asked for in its SSLRequest, which the handshake that follows must repeat.
final class MySQLGreetingBox: @unchecked Sendable {
    private let lock = NSLock()
    private var payload: Data?
    private var asked: UInt32 = 0
    private var refused: String?
    private var reached = false
    let database: Bool

    init(database: Bool) {
        self.database = database
    }

    func keep(_ greeting: Data, asked capabilities: UInt32) {
        lock.withLock {
            payload = greeting
            asked = capabilities
        }
    }

    var greeting: (payload: Data, capabilities: UInt32)? {
        lock.withLock { payload.map { ($0, asked) } }
    }

    /// What a server that refuses before its greeting said, such as a host it blocks.
    func refuse(_ message: String) {
        lock.withLock { refused = message }
    }

    var refusal: String? { lock.withLock { refused } }

    /// The framer starts once TCP connects, so a sign-in that times out after this reached a server.
    func markReached() {
        lock.withLock { reached = true }
    }

    var wasReached: Bool { lock.withLock { reached } }
}

/// MySQL's server speaks first, in plain text, and the client asks for TLS after its greeting. This
/// framer sits under TLS, reads the greeting into the box its options carry, sends SSLRequest, and
/// marks itself ready, so TLS starts on the same socket. A greeting without TLS fails the start.
final class MySQLGreetingFramer: NWProtocolFramerImplementation {
    static let label = "MySQL greeting"
    static let definition = NWProtocolFramer.Definition(implementation: MySQLGreetingFramer.self)
    static let boxKey = "greeting"

    init(framer: NWProtocolFramer.Instance) {}

    func start(framer: NWProtocolFramer.Instance) -> NWProtocolFramer.StartResult {
        (framer.options[Self.boxKey] as? MySQLGreetingBox)?.markReached()
        return .willMarkReady
    }

    func handleInput(framer: NWProtocolFramer.Instance) -> Int {
        var found: Data?
        var wanted = 4
        _ = framer.parseInput(minimumIncompleteLength: 4, maximumLength: 1 << 16) { buffer, _ in
            guard let buffer, buffer.count >= 4 else { return 0 }
            let length = Int(buffer[0]) | Int(buffer[1]) << 8 | Int(buffer[2]) << 16
            wanted = 4 + length
            guard buffer.count >= wanted else { return 0 }
            found = Data(buffer[4..<wanted])
            return wanted
        }
        guard let found else { return wanted }
        let box = framer.options[Self.boxKey] as? MySQLGreetingBox
        let greeting: MySQLGreeting
        do {
            greeting = try MySQLGreeting.read(found)
        } catch {
            if case .refused(let message) = error as? DatabaseFailure { box?.refuse(message) }
            framer.markFailed(error: .posix(.EBADMSG))
            return 0
        }
        guard let box else {
            framer.markFailed(error: .posix(.EBADMSG))
            return 0
        }
        guard greeting.capabilities & MySQLCapability.ssl != 0 else {
            framer.markFailed(error: DatabaseSocket.noTLS)
            return 0
        }
        let asked = MySQLCapability.client(server: greeting.capabilities, database: box.database, tls: true)
        box.keep(found, asked: asked)
        framer.writeOutput(data: MySQLFrontend.packet(MySQLFrontend.sslRequest(capabilities: asked), sequence: 1))
        framer.passThroughInput()
        framer.passThroughOutput()
        framer.markReady()
        return 0
    }

    func handleOutput(framer: NWProtocolFramer.Instance, message: NWProtocolFramer.Message, messageLength: Int, isComplete: Bool) {
        try? framer.writeOutputNoCopy(length: messageLength)
    }

    func wakeup(framer: NWProtocolFramer.Instance) {}
    func stop(framer: NWProtocolFramer.Instance) -> Bool { true }
    func cleanup(framer: NWProtocolFramer.Instance) {}
}

/// One MySQL session's socket, which reads the server's numbered packets.
final class MySQLWire: @unchecked Sendable {
    let socket: DatabaseSocket
    let box: MySQLGreetingBox

    init(host: String, port: Int, security: DatabaseSocket.Security, database: Bool, through: Int? = nil) {
        box = MySQLGreetingBox(database: database)
        socket = DatabaseSocket(
            host: host, port: port, security: security, framer: MySQLGreetingFramer.definition,
            framerValues: [MySQLGreetingFramer.boxKey: box], farewell: MySQLFrontend.quit, label: "com.tayler.margin.mysql.wire", through: through
        )
    }

    var host: String { socket.host }
    var port: Int { socket.port }
    var isOpen: Bool { socket.isOpen }

    func send(_ payload: Data, sequence: UInt8) throws { try socket.send(MySQLFrontend.packet(payload, sequence: sequence)) }
    func send(packets: Data) throws { try socket.send(packets) }
    func close() { socket.close() }

    func packet() throws -> (sequence: UInt8, payload: Data) {
        try socket.next { buffer in
            try MySQLBackend.next(buffer).map { (message: (sequence: $0.sequence, payload: $0.payload), used: $0.used) }
        }
    }
}
