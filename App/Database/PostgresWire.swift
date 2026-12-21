import Foundation
import Network

/// PostgreSQL asks for TLS in plain text on an open socket, and Network.framework cannot start TLS on
/// a connection in progress. This framer sits under TLS, sends SSLRequest, reads the one-byte answer,
/// and marks itself ready only on S, so TLS begins on the same socket.
final class SSLRequestFramer: NWProtocolFramerImplementation {
    static let label = "PostgreSQL SSLRequest"
    static let definition = NWProtocolFramer.Definition(implementation: SSLRequestFramer.self)

    init(framer: NWProtocolFramer.Instance) {}

    func start(framer: NWProtocolFramer.Instance) -> NWProtocolFramer.StartResult {
        framer.writeOutput(data: PostgresFrontend.sslRequest)
        return .willMarkReady
    }

    func handleInput(framer: NWProtocolFramer.Instance) -> Int {
        var answer: UInt8?
        _ = framer.parseInput(minimumIncompleteLength: 1, maximumLength: 1) { buffer, _ in
            guard let buffer, buffer.count >= 1 else { return 0 }
            answer = buffer[0]
            return 1
        }
        guard let answer else { return 1 }
        if answer == UInt8(ascii: "S") {
            framer.passThroughInput()
            framer.passThroughOutput()
            framer.markReady()
        } else {
            framer.markFailed(error: DatabaseSocket.noTLS)
        }
        return 0
    }

    func handleOutput(framer: NWProtocolFramer.Instance, message: NWProtocolFramer.Message, messageLength: Int, isComplete: Bool) {
        try? framer.writeOutputNoCopy(length: messageLength)
    }

    func wakeup(framer: NWProtocolFramer.Instance) {}
    func stop(framer: NWProtocolFramer.Instance) -> Bool { true }
    func cleanup(framer: NWProtocolFramer.Instance) {}
}

/// One PostgreSQL session's socket, which reads the server's messages by their type byte and length.
final class PostgresWire: @unchecked Sendable {
    /// What the framer fails with when a server answers SSLRequest with N.
    static let noTLS = DatabaseSocket.noTLS

    let socket: DatabaseSocket
    /// The transaction status from the last ReadyForQuery: I idle, T in a transaction, E in a failed one.
    var status = UInt8(ascii: "I")

    init(host: String, port: Int, tls: Bool, anchors: [Data], through: Int? = nil) {
        socket = DatabaseSocket(
            host: host, port: port, security: tls ? .checked(anchors: anchors) : .none,
            framer: SSLRequestFramer.definition, farewell: PostgresFrontend.terminate, label: "com.tayler.margin.postgres.wire", through: through
        )
    }

    var host: String { socket.host }
    var port: Int { socket.port }
    var tls: Bool { socket.tls }
    var isOpen: Bool { socket.isOpen }

    func open(within seconds: Double) throws { try socket.open(within: seconds) }
    func send(_ data: Data) throws { try socket.send(data) }
    func drain(within seconds: Double) { socket.drain(within: seconds) }
    func close() { socket.close() }

    /// The next message from the server, as its type byte and body.
    func message() throws -> (type: UInt8, body: Data) {
        try socket.next { buffer in
            try PostgresBackend.next(buffer).map { (message: (type: $0.type, body: $0.body), used: $0.used) }
        }
    }
}
