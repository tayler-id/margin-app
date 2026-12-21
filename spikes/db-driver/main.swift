import CryptoKit
import Foundation
import Network

// Throwaway. A PostgreSQL client on Network.framework and CryptoKit, for M27.1's comparison.

struct Failure: Error, CustomStringConvertible { let description: String }

/// PostgreSQL asks for TLS in plain text on an open socket, and Network.framework cannot start TLS
/// on a connection in progress. This framer sits under TLS, sends SSLRequest, reads the one-byte
/// answer, and only then marks itself ready, so TLS begins on the same socket.
final class SSLRequestFramer: NWProtocolFramerImplementation {
    static let label = "PostgreSQL SSLRequest"
    static let definition = NWProtocolFramer.Definition(implementation: SSLRequestFramer.self)
    init(framer: NWProtocolFramer.Instance) {}

    func start(framer: NWProtocolFramer.Instance) -> NWProtocolFramer.StartResult {
        var request = Data([0, 0, 0, 8])
        request.append(contentsOf: [0x04, 0xD2, 0x16, 0x2F])
        framer.writeOutput(data: request)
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
            framer.markFailed(error: .posix(.EPROTO))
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

final class Wire: @unchecked Sendable {
    private let connection: NWConnection
    private var pending = Data()

    init(host: String, port: UInt16, tls: Bool, acceptAnyCertificate: Bool) {
        let parameters: NWParameters
        if tls {
            let options = NWProtocolTLS.Options()
            if acceptAnyCertificate {
                sec_protocol_options_set_verify_block(options.securityProtocolOptions, { _, _, complete in complete(true) }, .global())
            }
            parameters = NWParameters(tls: options, tcp: .init())
            parameters.defaultProtocolStack.applicationProtocols.append(NWProtocolFramer.Options(definition: SSLRequestFramer.definition))
        } else {
            parameters = .tcp
        }
        connection = NWConnection(host: .init(host), port: .init(rawValue: port) ?? 5432, using: parameters)
    }

    func open() async throws {
        let once = Once()
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready: once.run { done.resume() }
                case .failed(let error), .waiting(let error): once.run { done.resume(throwing: error) }
                default: break
                }
            }
            connection.start(queue: .global())
        }
    }

    func send(_ data: Data) async throws {
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
            connection.send(content: data, completion: .contentProcessed { error in
                if let error { done.resume(throwing: error) } else { done.resume() }
            })
        }
    }

    private func more() async throws {
        let data: Data = try await withCheckedThrowingContinuation { done in
            connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, finished, error in
                if let error { done.resume(throwing: error) }
                else if let data, !data.isEmpty { done.resume(returning: data) }
                else if finished { done.resume(throwing: Failure(description: "the server closed the connection")) }
                else { done.resume(returning: Data()) }
            }
        }
        pending.append(data)
    }

    /// One backend message, as its type byte and body.
    func message() async throws -> (type: UInt8, body: Data) {
        while pending.count < 5 { try await more() }
        let start = pending.startIndex
        let size = pending[(start + 1)..<(start + 5)].reduce(0) { $0 << 8 | Int($1) }
        while pending.count < size + 1 { try await more() }
        let begin = pending.startIndex
        let type = pending[begin]
        let body = Data(pending[(begin + 5)..<(begin + 1 + size)])
        pending = Data(pending[(begin + 1 + size)...])
        return (type, body)
    }

    func close() { connection.cancel() }
}

final class Once: @unchecked Sendable {
    private let lock = NSLock()
    private var done = false
    func run(_ work: () -> Void) {
        let first = lock.withLock { () -> Bool in
            defer { done = true }
            return !done
        }
        if first { work() }
    }
}

func int32(_ value: Int) -> Data { withUnsafeBytes(of: Int32(value).bigEndian) { Data($0) } }
func frame(_ type: UInt8?, _ body: Data) -> Data { (type.map { Data([$0]) } ?? Data()) + int32(body.count + 4) + body }
func cString(_ text: String) -> Data { Data(text.utf8) + [0] }

func hmac(_ key: Data, _ text: Data) -> Data { Data(HMAC<SHA256>.authenticationCode(for: text, using: SymmetricKey(data: key))) }

/// PBKDF2 with HMAC-SHA-256, one block, which is what SCRAM needs.
func salted(password: Data, salt: Data, iterations: Int) -> Data {
    var block = hmac(password, salt + [0, 0, 0, 1])
    var total = block
    for _ in 1..<iterations {
        block = hmac(password, block)
        total = Data(zip(total, block).map { $0 ^ $1 })
    }
    return total
}

func errorText(_ body: Data) -> String {
    body.split(separator: 0).compactMap { field -> String? in
        guard field.first == UInt8(ascii: "M") else { return nil }
        return String(decoding: field.dropFirst(), as: UTF8.self)
    }.first ?? "the server refused"
}

func login(_ wire: Wire, user: String, password: String, database: String) async throws {
    try await wire.send(frame(nil, int32(196608) + cString("user") + cString(user) + cString("database") + cString(database) + [0]))
    let nonce = Data((0..<18).map { _ in UInt8.random(in: 0...255) }).base64EncodedString()
    let bare = "n=,r=\(nonce)"
    var expected = Data()
    while true {
        let (type, body) = try await wire.message()
        if type == UInt8(ascii: "E") { throw Failure(description: errorText(body)) }
        if type == UInt8(ascii: "Z") { return }
        guard type == UInt8(ascii: "R") else { continue }
        let code = body.prefix(4).reduce(0) { $0 << 8 | Int($1) }
        switch code {
        case 0: break
        case 10:
            let first = "n,,\(bare)"
            try await wire.send(frame(UInt8(ascii: "p"), cString("SCRAM-SHA-256") + int32(first.utf8.count) + Data(first.utf8)))
        case 11:
            let server = String(decoding: body.dropFirst(4), as: UTF8.self)
            let fields = Dictionary(server.split(separator: ",").map { (String($0.prefix(1)), String($0.dropFirst(2))) }, uniquingKeysWith: { first, _ in first })
            guard let combined = fields["r"], combined.hasPrefix(nonce), let saltText = fields["s"], let salt = Data(base64Encoded: saltText), let rounds = fields["i"].flatMap(Int.init) else { throw Failure(description: "a bad SCRAM challenge") }
            let key = salted(password: Data(password.utf8), salt: salt, iterations: rounds)
            let clientKey = hmac(key, Data("Client Key".utf8))
            let stored = Data(SHA256.hash(data: clientKey))
            let withoutProof = "c=biws,r=\(combined)"
            let message = Data("\(bare),\(server),\(withoutProof)".utf8)
            let proof = Data(zip(clientKey, hmac(stored, message)).map { $0 ^ $1 })
            expected = hmac(hmac(key, Data("Server Key".utf8)), message)
            try await wire.send(frame(UInt8(ascii: "p"), Data("\(withoutProof),p=\(proof.base64EncodedString())".utf8)))
        case 12:
            let final = String(decoding: body.dropFirst(4), as: UTF8.self)
            guard final == "v=\(expected.base64EncodedString())" else { throw Failure(description: "the server could not prove it knows the password") }
        default: throw Failure(description: "an authentication method Margin does not speak: \(code)")
        }
    }
}

struct Result { var columns: [String] = []; var rows: [[String?]] = [] }

func query(_ wire: Wire, _ sql: String) async throws -> Result {
    try await wire.send(frame(UInt8(ascii: "Q"), cString(sql)))
    var result = Result()
    var failure: String?
    while true {
        let (type, body) = try await wire.message()
        switch type {
        case UInt8(ascii: "T"):
            var at = body.startIndex + 2
            let count = body.prefix(2).reduce(0) { $0 << 8 | Int($1) }
            for _ in 0..<count {
                let end = body[at...].firstIndex(of: 0) ?? body.endIndex
                result.columns.append(String(decoding: body[at..<end], as: UTF8.self))
                at = end + 19
            }
        case UInt8(ascii: "D"):
            var at = body.startIndex + 2
            var row: [String?] = []
            for _ in 0..<result.columns.count {
                let size = Int(body[at..<(at + 4)].reduce(Int32(0)) { $0 << 8 | Int32($1) })
                at += 4
                if size < 0 { row.append(nil) } else {
                    row.append(String(decoding: body[at..<(at + size)], as: UTF8.self))
                    at += size
                }
            }
            result.rows.append(row)
        case UInt8(ascii: "E"): failure = errorText(body)
        case UInt8(ascii: "Z"):
            if let failure { throw Failure(description: failure) }
            return result
        default: break
        }
    }
}

@main struct Main {
    static func main() async {
        let env = ProcessInfo.processInfo.environment
        let tls = env["TLS"] != "0"
        do {
            let wire = Wire(host: "127.0.0.1", port: 54329, tls: tls, acceptAnyCertificate: true)
            let started = ContinuousClock.now
            try await wire.open()
            try await login(wire, user: "spike", password: env["PW"] ?? "", database: "postgres")
            print("logged in, tls \(tls), in", ContinuousClock.now - started)
            let secure = try await query(wire, "SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()")
            print("server says", secure.rows)
            let read = ContinuousClock.now
            let rows = try await query(wire, "SELECT id, title, made FROM notes ORDER BY id")
            print("columns", rows.columns, "rows", rows.rows.count, "first", rows.rows.first ?? [], "in", ContinuousClock.now - read)
            do {
                _ = try await query(wire, "SELECT nothing FROM nowhere")
            } catch {
                print("a bad query says:", error)
            }
            print("after an error it still reads", try await query(wire, "SELECT 1").rows)
            wire.close()
        } catch {
            print("failed:", error)
            exit(1)
        }
    }
}
