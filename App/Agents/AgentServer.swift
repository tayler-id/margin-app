import Foundation

/// Listens on a Unix socket, which never leaves this Mac, one message a line (SPEC "Agents").
final class AgentServer: @unchecked Sendable {
    enum Failure: Error, Equatable {
        case pathTooLong
        case couldNotListen
    }

    /// A line past this ends its connection, so one agent cannot fill Margin's memory.
    private static let lineLimit = 8 * 1_048_576

    private let path: String
    private let answer: @Sendable (Data, AgentSession) async -> Data?
    private let lock = NSLock()
    private var listener: Int32 = -1
    private var clients: Set<Int32> = []

    init(path: String, answer: @escaping @Sendable (Data, AgentSession) async -> Data?) {
        self.path = path
        self.answer = answer
    }

    func start() throws {
        var place = sockaddr_un()
        place.sun_family = sa_family_t(AF_UNIX)
        let capacity = MemoryLayout.size(ofValue: place.sun_path)
        guard path.utf8.count < capacity else { throw Failure.pathTooLong }
        withUnsafeMutableBytes(of: &place.sun_path) { buffer in
            buffer.copyBytes(from: Array(path.utf8))
        }
        // A write to an agent that has left raises SIGPIPE, which would end Margin with no crash
        // report. SO_NOSIGPIPE on the socket did not stop it here, so the signal is ignored outright.
        signal(SIGPIPE, SIG_IGN)
        unlink(path)
        let socketFD = socket(AF_UNIX, SOCK_STREAM, 0)
        guard socketFD >= 0 else { throw Failure.couldNotListen }
        let bound = withUnsafePointer(to: &place) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(socketFD, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
        }
        guard bound == 0, chmod(path, 0o600) == 0, listen(socketFD, SOMAXCONN) == 0 else {
            close(socketFD)
            unlink(path)
            throw Failure.couldNotListen
        }
        lock.withLock { listener = socketFD }
        Thread.detachNewThread { [self] in acceptClients(on: socketFD) }
    }

    /// Removes the socket first, so no agent can join a server on its way out.
    func stop() {
        let (socketFD, connected): (Int32, Set<Int32>) = lock.withLock {
            defer {
                listener = -1
                clients = []
            }
            return (listener, clients)
        }
        guard socketFD >= 0 else { return }
        unlink(path)
        shutdown(socketFD, SHUT_RDWR)
        close(socketFD)
        for client in connected { shutdown(client, SHUT_RDWR) }
    }

    private func acceptClients(on socketFD: Int32) {
        while true {
            let client = accept(socketFD, nil, nil)
            guard client >= 0 else { return }
            let running = lock.withLock {
                guard listener == socketFD else { return false }
                clients.insert(client)
                return true
            }
            guard running else {
                close(client)
                return
            }
            Thread.detachNewThread { [self] in serve(client) }
        }
    }

    private func serve(_ client: Int32) {
        let session = AgentSession()
        var pending = Data()
        var buffer = [UInt8](repeating: 0, count: 65536)
        reading: while true {
            let count = read(client, &buffer, buffer.count)
            guard count > 0 else { break }
            pending.append(contentsOf: buffer[0..<count])
            // Scanning all of `pending` for each chunk would take quadratic time on a long line.
            while buffer[0..<count].contains(10), let end = pending.firstIndex(of: 10) {
                let line = Data(pending[pending.startIndex..<end])
                pending = Data(pending[(end + 1)...])
                guard let reply = wait(for: line, session), send(reply, to: client) else { continue }
            }
            if pending.count > Self.lineLimit { break reading }
        }
        lock.withLock { _ = clients.remove(client) }
        close(client)
    }

    /// Each connection has a thread of its own, so waiting here holds up only that agent.
    private func wait(for line: Data, _ session: AgentSession) -> Data? {
        final class Box: @unchecked Sendable { var reply: Data? }
        let box = Box()
        let done = DispatchSemaphore(value: 0)
        let answer = answer
        Task {
            box.reply = await answer(line, session)
            done.signal()
        }
        done.wait()
        return box.reply
    }

    private func send(_ reply: Data, to client: Int32) -> Bool {
        var bytes = reply
        bytes.append(10)
        var sent = 0
        while sent < bytes.count {
            let count = bytes.withUnsafeBytes { write(client, $0.baseAddress?.advanced(by: sent), bytes.count - sent) }
            guard count > 0 else { return false }
            sent += count
        }
        return true
    }
}
