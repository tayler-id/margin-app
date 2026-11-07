import Foundation
import Network
import Security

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
            framer.markFailed(error: PostgresWire.noTLS)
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

/// Holds the first value put in it, for a caller blocked on a callback.
private final class Mailbox<Value>: @unchecked Sendable {
    private let lock = NSLock()
    private let signal = DispatchSemaphore(value: 0)
    private var value: Value?

    func put(_ value: Value) {
        let first = lock.withLock { () -> Bool in
            guard self.value == nil else { return false }
            self.value = value
            return true
        }
        if first { signal.signal() }
    }

    func take(by deadline: DispatchTime = .distantFuture) -> Value? {
        guard signal.wait(timeout: deadline) == .success else { return nil }
        return lock.withLock { value }
    }
}

/// One connection to a server, with calls that block until the server answers. Only the driver's
/// queue reads and writes, and `close` from any thread stops a read in progress.
final class PostgresWire: @unchecked Sendable {
    /// What the framer fails with when a server answers SSLRequest with N.
    static let noTLS = NWError.posix(.EPROTONOSUPPORT)

    let host: String
    let port: Int
    let tls: Bool
    /// The transaction status from the last ReadyForQuery: I idle, T in a transaction, E in a failed one.
    var status = UInt8(ascii: "I")
    private let connection: NWConnection
    private let callbacks = DispatchQueue(label: "com.tayler.margin.postgres.wire")
    private var buffer = Data()
    private var start = 0
    private let lock = NSLock()
    private var closed = false

    init(host: String, port: Int, tls: Bool, anchors: [Data]) {
        self.host = host
        self.port = port
        self.tls = tls
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        tcp.enableKeepalive = true
        let parameters: NWParameters
        if tls {
            let options = NWProtocolTLS.Options()
            sec_protocol_options_set_min_tls_protocol_version(options.securityProtocolOptions, .TLSv12)
            if !anchors.isEmpty { Self.trust(anchors, for: host, in: options) }
            parameters = NWParameters(tls: options, tcp: tcp)
            parameters.defaultProtocolStack.applicationProtocols.append(NWProtocolFramer.Options(definition: SSLRequestFramer.definition))
        } else {
            parameters = NWParameters(tls: nil, tcp: tcp)
        }
        connection = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: UInt16(clamping: port)) ?? 5432, using: parameters)
    }

    /// Trusts these authorities alone, still checking the name. Only `make db-test` passes any, as its
    /// server's authority is made on the spot, and the system's own check covers every other run.
    private static func trust(_ anchors: [Data], for host: String, in options: NWProtocolTLS.Options) {
        sec_protocol_options_set_verify_block(options.securityProtocolOptions, { _, offered, complete in
            let trust = sec_trust_copy_ref(offered).takeRetainedValue()
            let certificates = anchors.compactMap { SecCertificateCreateWithData(nil, $0 as CFData) }
            SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, host as CFString))
            SecTrustSetAnchorCertificates(trust, certificates as CFArray)
            SecTrustSetAnchorCertificatesOnly(trust, true)
            complete(SecTrustEvaluateWithError(trust, nil))
        }, DispatchQueue.global())
    }

    private func sentence(_ error: NWError) -> String {
        switch error {
        case Self.noTLS: return "\(host) does not offer TLS, and Margin needs it for a server off this Mac"
        case .posix(.ECONNREFUSED): return "Nothing is listening at \(host):\(port)"
        case .posix(.ETIMEDOUT): return "Nothing answered at \(host):\(port) within 10 seconds"
        case .dns: return "Margin could not find \(host)"
        case .tls(let status) where Self.untrusted.contains(status): return "Margin does not trust the certificate \(host) sent"
        case .tls(let status): return "TLS with \(host) failed, with error \(status)"
        default: return "Margin could not reach \(host):\(port)"
        }
    }

    private static let untrusted: Set<OSStatus> = [errSSLBadCert, errSSLXCertChainInvalid, errSSLUnknownRootCert, errSSLNoRootCert, errSSLCertExpired, errSSLCertNotYetValid, errSSLHostNameMismatch, errSSLPeerCertUnknown]

    var isOpen: Bool { lock.withLock { !closed } }

    func open(within seconds: Double) throws {
        let outcome = Mailbox<NWError?>()
        connection.stateUpdateHandler = { [weak self] state in
            switch state {
            case .ready: outcome.put(nil)
            case .waiting(let error), .failed(let error):
                outcome.put(error)
                self?.markClosed()
            case .cancelled:
                outcome.put(.posix(.ECANCELED))
                self?.markClosed()
            default: break
            }
        }
        connection.start(queue: callbacks)
        guard let found = outcome.take(by: .now() + seconds) else {
            close()
            throw DatabaseFailure.refused(sentence(.posix(.ETIMEDOUT)))
        }
        if let error = found {
            close()
            throw DatabaseFailure.refused(sentence(error))
        }
    }

    private func markClosed() {
        lock.withLock { closed = true }
    }

    private static let lost = DatabaseFailure.refused("The connection to the server closed")

    func send(_ data: Data) throws {
        let outcome = Mailbox<NWError?>()
        connection.send(content: data, completion: .contentProcessed { outcome.put($0) })
        if case .some(.some) = outcome.take() {
            markClosed()
            throw Self.lost
        }
    }

    private func more() throws {
        let outcome = Mailbox<Data?>()
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { data, _, finished, error in
            if let data, !data.isEmpty {
                outcome.put(data)
            } else if error != nil || finished {
                outcome.put(nil)
            } else {
                outcome.put(Data())
            }
        }
        guard case .some(.some(let data)) = outcome.take() else {
            markClosed()
            throw Self.lost
        }
        buffer.append(data)
    }

    /// The next message from the server, as its type byte and body. One Margin cannot frame ends the
    /// session, since the bytes after it can no longer be told apart.
    func message() throws -> (type: UInt8, body: Data) {
        while true {
            let next: (type: UInt8, body: Data, used: Int)?
            do {
                next = try PostgresBackend.next(buffer[(buffer.startIndex + start)...])
            } catch {
                close()
                throw error
            }
            if let found = next {
                start += found.used
                if start > 1 << 16, start * 2 > buffer.count {
                    buffer = Data(buffer[(buffer.startIndex + start)...])
                    start = 0
                }
                return (found.type, found.body)
            }
            try more()
        }
    }

    /// Waits for the server to hang up, which it does once it has read a cancel request.
    func drain(within seconds: Double) {
        let outcome = Mailbox<Bool>()
        connection.receive(minimumIncompleteLength: 1, maximumLength: 64) { _, _, _, _ in outcome.put(true) }
        _ = outcome.take(by: .now() + seconds)
    }

    /// Ends the session politely when the server is listening, and stops any read in progress.
    func close() {
        markClosed()
        let connection = connection
        connection.send(content: PostgresFrontend.terminate, completion: .contentProcessed { _ in connection.cancel() })
        callbacks.asyncAfter(deadline: .now() + 1) { connection.cancel() }
    }
}
