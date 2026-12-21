#if DEBUG
import Darwin
import Foundation

/// One scripted client of a fake server, on a blocking socket.
struct FakeClient {
    struct Hangup: Error {}
    let socket: Int32

    func read(_ count: Int) throws -> Data {
        var data = Data()
        while data.count < count {
            var chunk = [UInt8](repeating: 0, count: count - data.count)
            let got = Darwin.read(socket, &chunk, chunk.count)
            guard got > 0 else { throw Hangup() }
            data.append(contentsOf: chunk[0..<got])
        }
        return data
    }

    func send(_ data: Data) throws {
        let sent = data.withUnsafeBytes { Darwin.write(socket, $0.baseAddress, data.count) }
        guard sent == data.count else { throw Hangup() }
    }
}

/// A server on loopback that plays one script for each client, for what a real server never does.
final class FakeServer: @unchecked Sendable {
    let port: Int
    private let listener: Int32

    convenience init(_ script: @escaping @Sendable (FakeClient) throws -> Void) throws {
        try self.init([script])
    }

    /// Plays each script for the next client to connect, in order.
    init(_ scripts: [@Sendable (FakeClient) throws -> Void]) throws {
        let waiting = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        var size = socklen_t(MemoryLayout<sockaddr_in>.size)
        let bound = withUnsafeMutablePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(waiting, $0, size) == 0 && getsockname(waiting, $0, &size) == 0 }
        }
        guard bound, Darwin.listen(waiting, 4) == 0 else {
            Darwin.close(waiting)
            throw FakeClient.Hangup()
        }
        listener = waiting
        port = Int(UInt16(bigEndian: address.sin_port))
        Thread.detachNewThread {
            for script in scripts {
                let client = Darwin.accept(waiting, nil, nil)
                guard client >= 0 else { return }
                // A driver that hangs up mid-script must fail the write, not kill the test process with SIGPIPE.
                var on: Int32 = 1
                setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
                try? script(FakeClient(socket: client))
                Darwin.close(client)
            }
        }
    }

    func stop() {
        Darwin.shutdown(listener, SHUT_RDWR)
        Darwin.close(listener)
    }
}

#endif
