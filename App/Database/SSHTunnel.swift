import Darwin
import Foundation

/// Where a connection's SSH tunnel goes (D48, M35.5): what the user would type after `ssh`. A host,
/// a name from their `~/.ssh/config`, or `user@host`, each with `:port` when the port is not 22.
struct SSHDestination: Equatable, Sendable {
    /// The one argument `ssh` takes as its destination.
    var target: String
    var port: Int?

    init(target: String, port: Int?) {
        self.target = target
        self.port = port
    }

    /// Nil for text that is no destination. Margin hands the target to `ssh` as one argument after
    /// `--`, and still refuses white space, control characters, and a host or user that starts with
    /// `-`, so nothing typed here can read as an option or as a second argument.
    init?(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty, !trimmed.unicodeScalars.contains(where: { $0.properties.isWhitespace || $0.value < 0x20 || $0.value == 0x7F }) else { return nil }
        var user: String?
        var rest = trimmed
        if let at = trimmed.lastIndex(of: "@") {
            let name = String(trimmed[..<at])
            guard !name.isEmpty, !name.hasPrefix("-") else { return nil }
            user = name
            rest = String(trimmed[trimmed.index(after: at)...])
        }
        var host = rest
        var port: Int?
        func number(_ digits: Substring) -> Int? {
            guard !digits.isEmpty, digits.allSatisfy({ $0.isASCII && $0.isNumber }), let value = Int(digits), (1...65_535).contains(value) else { return nil }
            return value
        }
        if rest.hasPrefix("[") {
            // An IPv6 address with a port is written `[fd00::5]:2222`.
            guard let close = rest.firstIndex(of: "]") else { return nil }
            host = String(rest[rest.index(after: rest.startIndex)..<close])
            let after = rest[rest.index(after: close)...]
            if !after.isEmpty {
                guard after.hasPrefix(":"), let value = number(after.dropFirst()) else { return nil }
                port = value
            }
        } else if rest.filter({ $0 == ":" }).count == 1, let colon = rest.firstIndex(of: ":") {
            guard let value = number(rest[rest.index(after: colon)...]) else { return nil }
            host = String(rest[..<colon])
            port = value
        }
        guard !host.isEmpty, !host.hasPrefix("-") else { return nil }
        target = user.map { "\($0)@\(host)" } ?? host
        self.port = port
    }
}

/// A way to a database through another host, open for as long as its driver's session.
protocol DatabaseTunnel: Sendable {
    /// The port on this Mac that reaches the database.
    var localPort: Int { get }
    var isOpen: Bool { get }
    /// The last thing the tunnel's own program said, such as why it could not reach the database.
    var lastWords: String? { get }
    func close()
}

/// `ssh` as a child of Margin, started with posix_spawn and waited on by one thread of its own.
/// Foundation's Process watches a child through the run loop of the thread that launched it, and an
/// async function has no thread of its own. With Process, isRunning stayed true after `ssh` had
/// gone and waitUntilExit never returned, in about one run of `make db-test` in three (M35.5).
private final class SSHChild: @unchecked Sendable {
    let pid: pid_t
    private let state = NSCondition()
    private var status: Int32?

    /// Starts the program with no input, no output and `errors` as its standard error. No other descriptor of Margin's reaches it.
    init(executable: String, arguments: [String], errors: Int32) throws {
        var actions: posix_spawn_file_actions_t?
        posix_spawn_file_actions_init(&actions)
        defer { posix_spawn_file_actions_destroy(&actions) }
        posix_spawn_file_actions_addopen(&actions, 0, "/dev/null", O_RDONLY, 0)
        posix_spawn_file_actions_addopen(&actions, 1, "/dev/null", O_WRONLY, 0)
        posix_spawn_file_actions_adddup2(&actions, errors, 2)
        var attributes: posix_spawnattr_t?
        posix_spawnattr_init(&attributes)
        defer { posix_spawnattr_destroy(&attributes) }
        // A child takes the signals its starting thread has blocked, and a thread of Margin's can have
        // SIGTERM blocked, so `ssh` would not hear the request to end. It starts with none blocked and none ignored.
        var none = sigset_t()
        sigemptyset(&none)
        var every = sigset_t()
        sigfillset(&every)
        posix_spawnattr_setsigmask(&attributes, &none)
        posix_spawnattr_setsigdefault(&attributes, &every)
        posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_CLOEXEC_DEFAULT | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF))
        let argv = ([executable] + arguments).map { strdup($0) } + [nil]
        // Margin's own environment, which holds SSH_AUTH_SOCK, where the user's agent listens.
        let envp = ProcessInfo.processInfo.environment.map { strdup("\($0.key)=\($0.value)") } + [nil]
        defer {
            argv.forEach { free($0) }
            envp.forEach { free($0) }
        }
        var child: pid_t = 0
        let result = posix_spawn(&child, executable, &actions, &attributes, argv, envp)
        guard result == 0 else { throw POSIXError(POSIXErrorCode(rawValue: result) ?? .ENOENT) }
        pid = child
        Thread.detachNewThread { [self] in
            // First without reaping, so the pid stays this child's until the status says it has ended, and a signal never goes to a stranger.
            var info = siginfo_t()
            while waitid(P_PID, id_t(pid), &info, WEXITED | WNOWAIT) == -1, errno == EINTR {}
            state.lock()
            var raw: Int32 = 0
            while waitpid(pid, &raw, 0) == -1, errno == EINTR {}
            status = raw & 0x7f == 0 ? (raw >> 8) & 0xff : 128 + (raw & 0x7f)
            state.broadcast()
            state.unlock()
        }
    }

    /// The exit status, or 128 and the signal that ended it, once it has ended.
    var exitStatus: Int32? {
        state.lock()
        defer { state.unlock() }
        return status
    }

    var isRunning: Bool { exitStatus == nil }

    func signal(_ signal: Int32) {
        state.lock()
        defer { state.unlock() }
        if status == nil { kill(pid, signal) }
    }

    /// Whether it ended within the seconds.
    func ended(within seconds: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(seconds)
        state.lock()
        defer { state.unlock() }
        while status == nil {
            if !state.wait(until: deadline) { break }
        }
        return status != nil
    }

    /// Asks it to end, and kills it if it has not two seconds later.
    func end() {
        signal(SIGTERM)
        if !ended(within: 2) {
            signal(SIGKILL)
            _ = ended(within: 2)
        }
    }
}

/// The system `ssh -N -L` for one connection (D48). It runs with the user's own `~/.ssh/config`,
/// keys and agent, and with BatchMode, so it never asks for a passphrase or a host key and ends
/// with the reason when it would have. Margin holds no SSH key and no SSH password.
final class SSHTunnel: DatabaseTunnel, @unchecked Sendable {
    struct Options: Sendable {
        var executable = URL(fileURLWithPath: "/usr/bin/ssh")
        /// A config file in place of the user's own, for `make db-test`.
        var config: URL? = nil
        /// How long `ssh` has to open its port.
        var wait: Duration = .seconds(20)
        /// Whether something on this Mac takes a connection at the port.
        var accepts: @Sendable (Int) async -> Bool = SSHTunnel.accepts
        var freePort: @Sendable () throws -> Int = SSHTunnel.freePort
    }

    /// What `ssh` wrote to its standard error, collected off the thread that waits on it.
    private final class Said: @unchecked Sendable {
        private let lock = NSLock()
        private var data = Data()
        private let ended = DispatchSemaphore(value: 0)

        func add(_ more: Data) { lock.withLock { data.append(more) } }
        func end() { ended.signal() }
        /// Waits a moment for the reader to reach the end, which comes when `ssh` has exited.
        func settle() { _ = ended.wait(timeout: .now() + 1) }
        var lines: [String] {
            let text = lock.withLock { String(decoding: data, as: UTF8.self) }
            return text.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        }
    }

    /// In every `ssh` Margin starts, as OpenSSH's Tag option, which names the run for a config's Match
    /// and does nothing else. It tells Margin's tunnels from the user's own `ssh` at the next start.
    static let mark = "Tag=margin-tunnel"

    /// The tunnels open now, so a quit can end them. A tunnel is closed by its driver before then in every other case.
    private static let lock = NSLock()
    nonisolated(unsafe) private static var live: [pid_t: SSHChild] = [:]

    let localPort: Int
    private let child: SSHChild
    private let said: Said

    private init(localPort: Int, child: SSHChild, said: Said) {
        self.localPort = localPort
        self.child = child
        self.said = said
    }

    deinit {
        close()
    }

    var isOpen: Bool { child.isRunning }
    var lastWords: String? { said.lines.last }

    /// `-N` runs no command and `-L` forwards the one port, bound to this Mac alone. A forward that
    /// fails ends `ssh`, where it would otherwise stay up with no tunnel.
    static func arguments(to destination: SSHDestination, localPort: Int, host: String, port: Int, config: URL? = nil) -> [String] {
        let far = host.contains(":") && !host.hasPrefix("[") ? "[\(host)]" : host
        var arguments = ["-N", "-L", "127.0.0.1:\(localPort):\(far):\(port)", "-o", "ExitOnForwardFailure=yes", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30", "-o", mark]
        if let config { arguments += ["-F", config.path] }
        if let port = destination.port { arguments += ["-p", "\(port)"] }
        return arguments + ["--", destination.target]
    }

    /// Starts `ssh` for the connection and returns once its port on this Mac takes a connection.
    static func open(_ connection: Connection, options: Options = Options()) async throws -> SSHTunnel {
        guard let destination = connection.ssh.flatMap({ SSHDestination($0) }) else { throw DatabaseFailure.refused("This connection's SSH host is not a host ssh can take") }
        let host = connection.host.trimmingCharacters(in: .whitespaces)
        guard !host.isEmpty, !host.unicodeScalars.contains(where: { $0.properties.isWhitespace || $0.value < 0x20 || $0.value == 0x7F }) else {
            throw DatabaseFailure.refused("A connection through an SSH host needs the database's host, as the SSH host reaches it")
        }
        guard let port = connection.port ?? connection.engine.defaultPort, (1...65_535).contains(port) else { throw DatabaseFailure.refused("A connection through an SSH host needs the database's port") }
        let localPort = try options.freePort()
        var errors: [Int32] = [0, 0]
        guard pipe(&errors) == 0 else { throw DatabaseFailure.refused("Margin could not start ssh") }
        let child: SSHChild
        do {
            child = try SSHChild(executable: options.executable.path, arguments: arguments(to: destination, localPort: localPort, host: host, port: port, config: options.config), errors: errors[1])
        } catch {
            Darwin.close(errors[0])
            Darwin.close(errors[1])
            throw DatabaseFailure.refused("Margin could not start ssh")
        }
        Darwin.close(errors[1])
        lock.withLock { live[child.pid] = child }
        let said = Said()
        let reading = errors[0]
        Thread.detachNewThread {
            var buffer = [UInt8](repeating: 0, count: 4096)
            while true {
                let count = read(reading, &buffer, buffer.count)
                if count < 0, errno == EINTR { continue }
                if count <= 0 { break }
                said.add(Data(buffer[0..<count]))
            }
            Darwin.close(reading)
            said.end()
        }
        let tunnel = SSHTunnel(localPort: localPort, child: child, said: said)
        let deadline = ContinuousClock.now + options.wait
        while ContinuousClock.now < deadline {
            guard child.isRunning else { throw DatabaseFailure.refused(tunnel.farewell(to: destination.target)) }
            if await options.accepts(localPort) { return tunnel }
            try? await Task.sleep(for: .milliseconds(50))
        }
        tunnel.close()
        throw DatabaseFailure.refused("SSH to \(destination.target) did not open a tunnel in time")
    }

    /// Why `ssh` ended, from the last line it wrote, with what to do for the two failures BatchMode turns a question into.
    private func farewell(to target: String) -> String {
        _ = child.ended(within: 1)
        said.settle()
        Self.lock.withLock { Self.live[child.pid] = nil }
        guard let last = said.lines.last else { return "SSH to \(target) ended with status \(child.exitStatus ?? -1) and said nothing" }
        if last.contains("Host key verification failed") { return "SSH to \(target) failed: Host key verification failed. Connect once with ssh \(target) in Terminal to accept its key" }
        if last.contains("Permission denied") { return "SSH to \(target) failed: \(last) Margin uses the keys and the agent your own ssh uses, and cannot ask for a passphrase" }
        return "SSH to \(target) failed: \(last.hasSuffix(".") ? String(last.dropLast()) : last)"
    }

    /// Ends `ssh` and waits for it, so no tunnel outlives its session.
    func close() {
        child.end()
        Self.lock.withLock { Self.live[child.pid] = nil }
    }

    /// Ends every tunnel, as Margin quits. A driver is not let go on a quit, so nothing else would end them.
    static func endAll() {
        let all = lock.withLock { () -> [SSHChild] in
            defer { live = [:] }
            return Array(live.values)
        }
        for child in all { child.signal(SIGTERM) }
        for child in all where !child.ended(within: 2) { child.signal(SIGKILL) }
    }

    /// Whether a process is an `ssh` a Margin that is gone left running: the program `command`, held
    /// by launchd, with Margin's mark as an option of its own.
    static func isLeftover(command: String, parent: Int, arguments: [String], expecting program: String = "ssh") -> Bool {
        guard command == program, parent == 1 else { return false }
        return zip(arguments, arguments.dropFirst()).contains { $0 == "-o" && $1 == mark }
    }

    /// Ends each leftover, at Margin's start, and says how many it found. A Margin that crashed
    /// cannot end its tunnels, and launchd keeps them up with their ports open on this Mac.
    @discardableResult
    static func sweepLeftovers(command: String = "ssh") -> Int {
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_UID, Int32(bitPattern: getuid())]
        var size = 0
        guard sysctl(&mib, 4, nil, &size, nil, 0) == 0 else { return 0 }
        size += size / 4
        var found = [kinfo_proc](repeating: kinfo_proc(), count: size / MemoryLayout<kinfo_proc>.stride)
        guard sysctl(&mib, 4, &found, &size, nil, 0) == 0 else { return 0 }
        var ended = 0
        for process in found.prefix(size / MemoryLayout<kinfo_proc>.stride) {
            let pid = process.kp_proc.p_pid
            let name = withUnsafeBytes(of: process.kp_proc.p_comm) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
            guard pid > 1, pid != getpid(), isLeftover(command: name, parent: Int(process.kp_eproc.e_ppid), arguments: arguments(of: pid), expecting: command) else { continue }
            kill(pid, SIGTERM)
            ended += 1
        }
        return ended
    }

    /// A process's arguments, which the system gives for this user's own processes.
    private static func arguments(of pid: pid_t) -> [String] {
        var mib: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid]
        var size = 0
        guard sysctl(&mib, 3, nil, &size, nil, 0) == 0, size > MemoryLayout<Int32>.size else { return [] }
        var bytes = [UInt8](repeating: 0, count: size)
        guard sysctl(&mib, 3, &bytes, &size, nil, 0) == 0 else { return [] }
        // The count of arguments, the program's path, padding, then each argument, each ended by a zero byte.
        let count = bytes.withUnsafeBytes { Int($0.load(as: Int32.self)) }
        var at = MemoryLayout<Int32>.size
        while at < size, bytes[at] != 0 { at += 1 }
        while at < size, bytes[at] == 0 { at += 1 }
        var arguments: [String] = []
        while arguments.count < count, at < size {
            var end = at
            while end < size, bytes[end] != 0 { end += 1 }
            arguments.append(String(decoding: bytes[at..<end], as: UTF8.self))
            at = end + 1
        }
        return arguments
    }

    private static func loopback(_ port: Int) -> sockaddr_in {
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = in_port_t(clamping: port).bigEndian
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        return address
    }

    /// A TCP connection to the port on this Mac, opened and closed. Through a tunnel the database
    /// sees one connection that says nothing, once a tunnel.
    static let accepts: @Sendable (Int) async -> Bool = { port in
        let descriptor = socket(AF_INET, SOCK_STREAM, 0)
        guard descriptor >= 0 else { return false }
        defer { Darwin.close(descriptor) }
        var address = loopback(port)
        return withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(descriptor, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) == 0 } }
    }

    /// A port on this Mac nothing listens on, which the system picks.
    static let freePort: @Sendable () throws -> Int = {
        let descriptor = socket(AF_INET, SOCK_STREAM, 0)
        guard descriptor >= 0 else { throw DatabaseFailure.refused("Margin could not find a free port on this Mac") }
        defer { Darwin.close(descriptor) }
        var address = loopback(0)
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let bound = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(descriptor, $0, length) == 0 } }
        let named = withUnsafeMutablePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(descriptor, $0, &length) == 0 } }
        guard bound, named, address.sin_port != 0 else { throw DatabaseFailure.refused("Margin could not find a free port on this Mac") }
        return Int(in_port_t(bigEndian: address.sin_port))
    }
}
