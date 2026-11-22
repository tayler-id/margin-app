import Darwin
import Foundation

/// A process started with `posix_spawn` in a process group of its own, so a stop ends it and every
/// process it started. Its output streams are read to the end on threads of their own, keeping the
/// first `cap` bytes, so a program that writes a flood never blocks on a full pipe (M35.2). A child
/// that calls setsid leaves the group, so each end of the run also kills every process whose sandbox
/// allows the lookup of the run's own Mach name `name`, which every child keeps (M35.F1, M35.F2).
final class Spawned: @unchecked Sendable {
    let pid: pid_t
    private let name: String
    let stdout: Capture
    let stderr: Capture
    private let lock = NSLock()
    private var killedFlag = false
    private var byUser = false

    init(arguments: [String], environment: [String], folder: URL, cap: Int, name: String) throws {
        self.name = name
        var out: [Int32] = [0, 0]
        var err: [Int32] = [0, 0]
        guard pipe(&out) == 0, pipe(&err) == 0 else { throw POSIXError(.EMFILE) }
        var actions: posix_spawn_file_actions_t?
        posix_spawn_file_actions_init(&actions)
        defer { posix_spawn_file_actions_destroy(&actions) }
        posix_spawn_file_actions_addopen(&actions, 0, "/dev/null", O_RDONLY, 0)
        posix_spawn_file_actions_adddup2(&actions, out[1], 1)
        posix_spawn_file_actions_adddup2(&actions, err[1], 2)
        posix_spawn_file_actions_addclose(&actions, out[0])
        posix_spawn_file_actions_addclose(&actions, err[0])
        posix_spawn_file_actions_addchdir(&actions, folder.path)
        var attributes: posix_spawnattr_t?
        posix_spawnattr_init(&attributes)
        defer { posix_spawnattr_destroy(&attributes) }
        posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_SETPGROUP | POSIX_SPAWN_CLOEXEC_DEFAULT))
        posix_spawnattr_setpgroup(&attributes, 0)
        let argv = arguments.map { strdup($0) } + [nil]
        let envp = environment.map { strdup($0) } + [nil]
        defer {
            argv.forEach { free($0) }
            envp.forEach { free($0) }
        }
        var child: pid_t = 0
        let spawned = posix_spawn(&child, arguments[0], &actions, &attributes, argv, envp)
        close(out[1])
        close(err[1])
        guard spawned == 0 else {
            close(out[0])
            close(err[0])
            throw POSIXError(POSIXErrorCode(rawValue: spawned) ?? .ENOENT)
        }
        pid = child
        stdout = Capture(fd: out[0], cap: cap)
        stderr = Capture(fd: err[0], cap: cap)
    }

    /// Waits for the process to end and for both streams to close, and answers its exit status.
    func wait() async -> Int32 {
        let pid = self.pid
        let status = await withCheckedContinuation { (done: CheckedContinuation<Int32, Never>) in
            Thread.detachNewThread {
                var raw: Int32 = 0
                while waitpid(pid, &raw, 0) == -1, errno == EINTR {}
                let exited = raw & 0x7f == 0
                done.resume(returning: exited ? (raw >> 8) & 0xff : 128 + (raw & 0x7f))
            }
        }
        // A child the program left behind may hold the pipes open, so it ends with the program.
        end()
        // One that escaped even the sweep, by an exec with no environment, still cannot hold the result.
        _ = await withTaskGroup(of: Bool.self) { group in
            group.addTask { [stdout, stderr] in
                await stdout.finished()
                await stderr.finished()
                return true
            }
            group.addTask {
                try? await Task.sleep(for: .seconds(1))
                return false
            }
            let first = await group.next() ?? false
            // The group waits for every child before it returns, so the readers are let go first.
            if !first {
                stdout.abandon()
                stderr.abandon()
            }
            group.cancelAll()
            return first
        }
        return status
    }

    /// Kills the process group and then every process of this user that runs in the run's sandbox,
    /// until none is left or three sweeps have passed.
    private func end() {
        Darwin.kill(-pid, SIGKILL)
        for _ in 0..<3 {
            let left = Self.processes(allowing: name)
            if left.isEmpty { return }
            for one in left { Darwin.kill(one, SIGKILL) }
        }
    }

    /// The user's sandboxed processes whose sandbox allows the lookup of `name`. macOS hides the
    /// starting environment of its own binaries, so the sandbox, which no child can shed, marks them.
    static func processes(allowing name: String) -> [pid_t] {
        let me = getpid()
        return userProcesses().map(\.kp_proc.p_pid).filter { $0 > 1 && $0 != me && runs(in: name, $0) }
    }

    /// Those that launchd holds, whose parent is gone, so no Margin running now is waiting on them.
    static func orphans(allowing name: String) -> [pid_t] {
        userProcesses().filter { $0.kp_eproc.e_ppid == 1 }.map(\.kp_proc.p_pid).filter { $0 > 1 && runs(in: name, $0) }
    }

    private static func runs(in name: String, _ pid: pid_t) -> Bool {
        margin_sandboxed(pid) == 1 && margin_sandbox_allows_lookup(pid, name) == 0
    }

    private static func userProcesses() -> [kinfo_proc] {
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_UID, Int32(bitPattern: getuid())]
        var size = 0
        guard sysctl(&mib, 4, nil, &size, nil, 0) == 0 else { return [] }
        size += size / 4
        var found = [kinfo_proc](repeating: kinfo_proc(), count: size / MemoryLayout<kinfo_proc>.stride)
        guard sysctl(&mib, 4, &found, &size, nil, 0) == 0 else { return [] }
        return Array(found.prefix(size / MemoryLayout<kinfo_proc>.stride))
    }

    var killed: Bool { lock.withLock { killedFlag } }
    var killedByUser: Bool { lock.withLock { byUser } }

    /// Ends the run, as the clock does.
    func kill() {
        lock.withLock { killedFlag = true }
        end()
    }

    /// Ends the run for the user's Stop.
    func stopByUser() {
        lock.withLock {
            killedFlag = true
            byUser = true
        }
        end()
    }

    /// One output stream, read to its end, keeping the first `cap` bytes.
    final class Capture: @unchecked Sendable {
        private let lock = NSLock()
        private var data = Data()
        private var cut = false
        private var done = false
        private var abandoned = false
        private var waiters: [CheckedContinuation<Void, Never>] = []

        init(fd: Int32, cap: Int) {
            Thread.detachNewThread { [self] in
                var buffer = [UInt8](repeating: 0, count: 65536)
                var ready = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
                // A poll with a timeout, so a stream the run gave up on stops being read.
                while !lock.withLock({ abandoned }) {
                    let answered = poll(&ready, 1, 100)
                    if answered < 0, errno == EINTR { continue }
                    if answered < 0 { break }
                    if answered == 0 { continue }
                    let count = read(fd, &buffer, buffer.count)
                    if count < 0, errno == EINTR { continue }
                    if count <= 0 { break }
                    lock.withLock {
                        let room = cap - data.count
                        if room > 0 { data.append(contentsOf: buffer[0..<min(room, count)]) }
                        if count > room { cut = true }
                    }
                }
                close(fd)
                let waiting = lock.withLock {
                    done = true
                    defer { waiters = [] }
                    return waiters
                }
                waiting.forEach { $0.resume() }
            }
        }

        /// Stops reading a stream that a process outside the run still holds open.
        func abandon() {
            lock.withLock { abandoned = true }
        }

        func finished() async {
            await withCheckedContinuation { (waiting: CheckedContinuation<Void, Never>) in
                let now = lock.withLock {
                    if done { return true }
                    waiters.append(waiting)
                    return false
                }
                if now { waiting.resume() }
            }
        }

        /// The text kept, read as UTF-8, where a character the cap split shows as U+FFFD, and whether the cap cut it.
        func take() -> (String, Bool) {
            lock.withLock { (String(decoding: data, as: UTF8.self), cut) }
        }
    }
}
