import Foundation
import Network
import Security

/// Holds the first value put in it, for a caller blocked on a callback.
final class Mailbox<Value>: @unchecked Sendable {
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

/// Raised once, from any thread, such as by a sign-in's alarm.
final class Flag: @unchecked Sendable {
    private let lock = NSLock()
    private var up = false

    var raised: Bool { lock.withLock { up } }

    func raise() {
        lock.withLock { up = true }
    }
}

/// How a driver reaches its server. Only Debug builds can change it, for `make db-test`.
struct DatabaseTransport: Sendable {
    #if DEBUG
    /// Authorities trusted in place of the system's, for the one `make db-test` makes.
    var anchors: [Data] = []
    /// Checked TLS on this Mac too, so `make db-test` reaches the TLS path on loopback.
    var tlsOnLoopback = false
    /// Seconds a cancel waits before it leaves, so `make db-test` can land one after its run ended.
    var cancelPause: TimeInterval = 0
    #endif
    /// The port on this Mac an SSH tunnel listens on (D48). The driver dials it in place of the
    /// connection's host and port, and the connection's host stays the server's name.
    var through: Int? = nil
    static let standard = DatabaseTransport()

    func pauseBeforeCancel() {
        #if DEBUG
        if cancelPause > 0 { Thread.sleep(forTimeInterval: cancelPause) }
        #endif
    }

    var trusted: [Data] {
        #if DEBUG
        anchors
        #else
        []
        #endif
    }

    var loopbackTLS: Bool {
        #if DEBUG
        tlsOnLoopback
        #else
        false
        #endif
    }
}

/// One TCP connection to a database server, with calls that block until the server answers. A
/// framer under TLS speaks the server's plain-text start, since Network.framework cannot begin TLS
/// on a connection in progress. Only the driver's queue reads and writes, and `close` from any
/// thread stops a read in progress.
final class DatabaseSocket: @unchecked Sendable {
    enum Security: Equatable {
        case none
        /// The system's checks, or the transport's own authorities, and the host's name.
        case checked(anchors: [Data])
        /// Encrypted with any certificate, for a server on this Mac alone.
        case unchecked
    }

    /// What a framer fails with when the server offers no TLS.
    static let noTLS = NWError.posix(.EPROTONOSUPPORT)

    let host: String
    let port: Int
    let security: Security
    private let connection: NWConnection
    private let farewell: Data
    private let callbacks: DispatchQueue
    private var buffer = Data()
    private var start = 0
    private let lock = NSLock()
    private var closed = false

    /// `framer` sits under TLS, and `framerValues` reach it through its options. `farewell` is what
    /// the server hears before the socket closes.
    /// Where the socket connects: the server itself, or through an SSH tunnel the tunnel's port on this Mac (D48).
    let dial: (host: String, port: Int)
    /// Whether Margin's own check holds the certificate to `host`. Through a tunnel it must, since
    /// the system would hold it to 127.0.0.1, the address dialed.
    let checksName: Bool

    static func dialed(host: String, port: Int, through: Int?) -> (host: String, port: Int) {
        through.map { ("127.0.0.1", $0) } ?? (address(host), port)
    }

    init(host: String, port: Int, security: Security, framer: NWProtocolFramer.Definition?, framerValues: [String: Any] = [:], farewell: Data, label: String, through: Int? = nil) {
        self.host = host
        self.port = port
        dial = Self.dialed(host: host, port: port, through: through)
        var named = false
        self.security = security
        self.farewell = farewell
        callbacks = DispatchQueue(label: label)
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        tcp.enableKeepalive = true
        let parameters: NWParameters
        switch security {
        case .none:
            parameters = NWParameters(tls: nil, tcp: tcp)
        case .checked(let anchors):
            let options = NWProtocolTLS.Options()
            sec_protocol_options_set_min_tls_protocol_version(options.securityProtocolOptions, .TLSv12)
            if !anchors.isEmpty || through != nil {
                Self.trust(anchors, for: Self.address(host), in: options)
                named = true
            }
            // The name a server picks its certificate by, which the endpoint gives only when it is the host dialed.
            if through != nil, IPv4Address(Self.address(host)) == nil, IPv6Address(Self.address(host)) == nil {
                sec_protocol_options_set_tls_server_name(options.securityProtocolOptions, host)
            }
            parameters = NWParameters(tls: options, tcp: tcp)
        case .unchecked:
            let options = NWProtocolTLS.Options()
            sec_protocol_options_set_min_tls_protocol_version(options.securityProtocolOptions, .TLSv12)
            sec_protocol_options_set_verify_block(options.securityProtocolOptions, { _, _, complete in complete(true) }, DispatchQueue.global())
            parameters = NWParameters(tls: options, tcp: tcp)
        }
        if case .none = security {} else if let framer {
            let options = NWProtocolFramer.Options(definition: framer)
            for (key, value) in framerValues { options[key] = value }
            parameters.defaultProtocolStack.applicationProtocols.append(options)
        }
        checksName = named
        connection = NWConnection(host: NWEndpoint.Host(dial.host), port: NWEndpoint.Port(rawValue: UInt16(clamping: dial.port)) ?? 1, using: parameters)
    }

    var tls: Bool {
        if case .none = security { return false }
        return true
    }

    /// An IPv6 address as a URL writes it, `[::1]`, which NWEndpoint takes only without its brackets.
    static func address(_ host: String) -> String {
        host.hasPrefix("[") && host.hasSuffix("]") ? String(host.dropFirst().dropLast()) : host
    }

    /// Checks the certificate's chain and its name for `host`. With authorities given it trusts those
    /// alone, which only `make db-test` does, as its server's authority is made on the spot. With none
    /// it trusts the system's, for a connection through a tunnel, where the address dialed is not the
    /// server's name. The system's own check covers every other run.
    private static func trust(_ anchors: [Data], for host: String, in options: NWProtocolTLS.Options) {
        sec_protocol_options_set_verify_block(options.securityProtocolOptions, { _, offered, complete in
            let trust = sec_trust_copy_ref(offered).takeRetainedValue()
            let certificates = anchors.compactMap { SecCertificateCreateWithData(nil, $0 as CFData) }
            SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, host as CFString))
            if !certificates.isEmpty {
                SecTrustSetAnchorCertificates(trust, certificates as CFArray)
                SecTrustSetAnchorCertificatesOnly(trust, true)
            }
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

    /// The network's own error, or nil once connected, so a caller can tell a server without TLS from the rest.
    func connect(within seconds: Double) -> NWError? {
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
            return .posix(.ETIMEDOUT)
        }
        if let error = found { close() }
        return found
    }

    func open(within seconds: Double) throws {
        if let error = connect(within: seconds) { throw DatabaseFailure.refused(sentence(error)) }
    }

    func refusal(for error: NWError) -> DatabaseFailure {
        .refused(sentence(error))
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

    /// The next whole message `frame` finds in what has arrived, reading more until it finds one.
    /// One it cannot frame ends the session, since the bytes after it can no longer be told apart.
    func next<Message>(_ frame: (Data) throws -> (message: Message, used: Int)?) throws -> Message {
        while true {
            let found: (message: Message, used: Int)?
            do {
                found = try frame(buffer[(buffer.startIndex + start)...])
            } catch {
                close()
                throw error
            }
            if let found {
                start += found.used
                if start > 1 << 16, start * 2 > buffer.count {
                    buffer = Data(buffer[(buffer.startIndex + start)...])
                    start = 0
                }
                return found.message
            }
            try more()
        }
    }

    /// Waits for the server to hang up, as PostgreSQL does once it has read a cancel request.
    func drain(within seconds: Double) {
        let outcome = Mailbox<Bool>()
        connection.receive(minimumIncompleteLength: 1, maximumLength: 64) { _, _, _, _ in outcome.put(true) }
        _ = outcome.take(by: .now() + seconds)
    }

    /// Ends the session politely when the server is listening, and stops any read in progress.
    func close() {
        markClosed()
        let connection = connection
        connection.send(content: farewell, completion: .contentProcessed { _ in connection.cancel() })
        callbacks.asyncAfter(deadline: .now() + 1) { connection.cancel() }
    }
}
