import XCTest
@testable import Margin

/// M35.5 (D48): the SSH host a connection names, the `ssh` Margin starts for it, and the tunnel's
/// life. A script stands in for `ssh` here and nothing listens on a port. `make db-test` runs the
/// real `ssh` against an `sshd` on this Mac.
final class SSHTunnelTests: XCTestCase {
    private var folder: URL!

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("SSHTunnelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: folder)
    }

    /// A script in place of `ssh`. It writes its arguments, one a line, beside itself, then a file
    /// that says it is up, then does `body`.
    private func stand(in body: String) throws -> URL {
        let script = folder.appendingPathComponent("ssh-\(UUID().uuidString)")
        try Data("#!/bin/sh\nprintf '%s\\n' \"$@\" > \"$0.args\"\n: > \"$0.up\"\n\(body)\n".utf8).write(to: script)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: script.path)
        return script
    }

    /// Stays up until it is told to end, as `ssh -N` does, and takes its `sleep` with it.
    /// It leaves a file when it is asked to end, which a stand-in that was killed outright never writes.
    private let stays = "trap ': > \"$0.asked\"; kill $child 2>/dev/null; exit 0' TERM\nsleep 60 &\nchild=$!\nwait $child"

    /// Whether the script has written its arguments, which a real `ssh` has long done by the time its port answers.
    private static func up(_ script: URL) -> Bool {
        FileManager.default.fileExists(atPath: script.appendingPathExtension("up").path)
    }

    /// The name the system gives the program a running stand-in is, read with ps.
    private func program(of script: URL) throws -> String {
        func output(_ tool: String, _ arguments: [String]) throws -> String {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: tool)
            process.arguments = arguments
            let pipe = Pipe()
            process.standardOutput = pipe
            try process.run()
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()
            return String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let pid = try XCTUnwrap(try output("/usr/bin/pgrep", ["-f", script.lastPathComponent]).split(separator: "\n").first.map(String.init))
        return try output("/bin/ps", ["-o", "ucomm=", "-p", pid])
    }

    private func connection(ssh: String?, host: String = "db.internal", port: Int? = 5432) -> Connection {
        Connection(id: UUID(), name: "staging", engine: .postgresql, host: host, port: port, database: "app", user: "margin", environment: .development, ssh: ssh)
    }

    /// Whether a process started from the script is alive, found by the script's own name, which no other process has.
    private func running(_ script: URL) throws -> Bool {
        let find = Process()
        find.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
        find.arguments = ["-f", script.lastPathComponent]
        find.standardOutput = FileHandle.nullDevice
        try find.run()
        find.waitUntilExit()
        return find.terminationStatus == 0
    }

    private func options(_ script: URL, port: Int = 50_123, wait: Duration = .seconds(10), accepts: @escaping @Sendable (Int) async -> Bool) -> SSHTunnel.Options {
        SSHTunnel.Options(executable: script, wait: wait, accepts: accepts, freePort: { port })
    }

    func testADestinationIsAHostAUserAtAHostOrEitherWithAPort() {
        XCTAssertEqual(SSHDestination("bastion"), SSHDestination(target: "bastion", port: nil))
        XCTAssertEqual(SSHDestination("  me@bastion.example.com "), SSHDestination(target: "me@bastion.example.com", port: nil))
        XCTAssertEqual(SSHDestination("me@10.0.0.5:2222"), SSHDestination(target: "me@10.0.0.5", port: 2222))
        XCTAssertEqual(SSHDestination("bastion:22"), SSHDestination(target: "bastion", port: 22))
        XCTAssertEqual(SSHDestination("fd00::5"), SSHDestination(target: "fd00::5", port: nil), "an IPv6 address is a host, not a host and a port")
        XCTAssertEqual(SSHDestination("me@[fd00::5]:2222"), SSHDestination(target: "me@fd00::5", port: 2222))
    }

    func testTextSSHCouldReadAsAnOptionOrAsMoreThanOneArgumentIsNoDestination() {
        for text in ["", "   ", "-oProxyCommand=open -a Calculator", "-bastion", "me@-bastion", "-me@bastion", "bastion -L 1:localhost:2", "bas\ttion", "bastion\nrm", "bastion:0", "bastion:70000", "bastion:", "@bastion", "me@", "[fd00::5", "ba\u{7}stion"] {
            XCTAssertNil(SSHDestination(text), text.debugDescription)
        }
    }

    func testTheSSHMarginStartsForwardsOnePortToTheDatabaseAndNeverAsks() throws {
        XCTAssertEqual(SSHTunnel.arguments(to: try XCTUnwrap(SSHDestination("me@bastion:2222")), localPort: 50_123, host: "db.internal", port: 5432), [
            "-N", "-L", "127.0.0.1:50123:db.internal:5432",
            "-o", "ExitOnForwardFailure=yes", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30", "-o", "Tag=margin-tunnel",
            "-p", "2222", "--", "me@bastion",
        ])
        XCTAssertEqual(SSHTunnel.arguments(to: try XCTUnwrap(SSHDestination("bastion")), localPort: 50_124, host: "fd00::5", port: 3306, config: URL(fileURLWithPath: "/tmp/ssh config")), [
            "-N", "-L", "127.0.0.1:50124:[fd00::5]:3306",
            "-o", "ExitOnForwardFailure=yes", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30", "-o", "Tag=margin-tunnel",
            "-F", "/tmp/ssh config", "--", "bastion",
        ])
    }

    func testATunnelIsOpenOnceItsPortAnswersAndClosingItStopsSSH() async throws {
        let script = try stand(in: stays)
        let asked = CallCount()
        let tunnel = try await SSHTunnel.open(connection(ssh: "me@bastion"), options: options(script) { port in
            XCTAssertEqual(port, 50_123)
            return asked.next() >= 3 && Self.up(script)
        })
        XCTAssertEqual(tunnel.localPort, 50_123)
        XCTAssertGreaterThanOrEqual(asked.count, 3, "it asked until the port answered")
        XCTAssertEqual(try String(contentsOf: script.appendingPathExtension("args"), encoding: .utf8).split(separator: "\n").map(String.init), [
            "-N", "-L", "127.0.0.1:50123:db.internal:5432",
            "-o", "ExitOnForwardFailure=yes", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30", "-o", "Tag=margin-tunnel",
            "--", "me@bastion",
        ])
        XCTAssertTrue(tunnel.isOpen)
        XCTAssertTrue(try running(script))
        tunnel.close()
        XCTAssertFalse(tunnel.isOpen)
        XCTAssertFalse(try running(script), "close waits for ssh to end")
        XCTAssertTrue(FileManager.default.fileExists(atPath: script.appendingPathExtension("asked").path), "ssh heard the request to end, and was not left to the kill that follows two seconds later")
    }

    func testAConnectionWithNoPortForwardsToItsEnginesOwn() async throws {
        let script = try stand(in: stays)
        var mysql = connection(ssh: "bastion", host: "localhost", port: nil)
        mysql.engine = .mysql
        let tunnel = try await SSHTunnel.open(mysql, options: options(script) { _ in Self.up(script) })
        defer { tunnel.close() }
        XCTAssertEqual(try String(contentsOf: script.appendingPathExtension("args"), encoding: .utf8).split(separator: "\n").map(String.init)[2], "127.0.0.1:50123:localhost:3306")
    }

    func testAnSSHThatEndsBeforeItsPortAnswersSaysWhatSSHSaid() async throws {
        func failure(_ body: String, ssh: String = "me@bastion") async throws -> DatabaseFailure? {
            let script = try stand(in: body)
            do {
                _ = try await SSHTunnel.open(connection(ssh: ssh), options: options(script) { _ in false })
                return nil
            } catch {
                return error as? DatabaseFailure
            }
        }
        let denied = try await failure("echo 'me@bastion: Permission denied (publickey).' >&2; exit 255")
        XCTAssertEqual(denied, .refused("SSH to me@bastion failed: me@bastion: Permission denied (publickey). Margin uses the keys and the agent your own ssh uses, and cannot ask for a passphrase"))
        let unknown = try await failure("echo 'Warning: something first' >&2; echo 'Host key verification failed.' >&2; exit 255", ssh: "bastion")
        XCTAssertEqual(unknown, .refused("SSH to bastion failed: Host key verification failed. Connect once with ssh bastion in Terminal to accept its key"))
        let refused = try await failure("echo 'ssh: connect to host bastion port 22: Connection refused' >&2; exit 255", ssh: "bastion")
        XCTAssertEqual(refused, .refused("SSH to bastion failed: ssh: connect to host bastion port 22: Connection refused"))
        let silent = try await failure("exit 3", ssh: "bastion")
        XCTAssertEqual(silent, .refused("SSH to bastion ended with status 3 and said nothing"))
    }

    func testAnSSHThatNeverOpensItsPortIsStoppedAndSaysSo() async throws {
        let script = try stand(in: stays)
        do {
            _ = try await SSHTunnel.open(connection(ssh: "bastion"), options: options(script, wait: .milliseconds(400)) { _ in false })
            XCTFail("the tunnel opened")
        } catch {
            XCTAssertEqual(error as? DatabaseFailure, .refused("SSH to bastion did not open a tunnel in time"))
        }
        XCTAssertFalse(try running(script), "ssh is not left running")
    }

    func testAnSSHHostThatIsNoDestinationIsRefusedBeforeAnythingStarts() async throws {
        let script = try stand(in: stays)
        for ssh in [nil, "", "-oProxyCommand=open -a Calculator"] as [String?] {
            do {
                _ = try await SSHTunnel.open(connection(ssh: ssh), options: options(script) { _ in true })
                XCTFail("the tunnel opened for \(ssh ?? "nil")")
            } catch {
                XCTAssertEqual(error as? DatabaseFailure, .refused("This connection's SSH host is not a host ssh can take"))
            }
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: script.appendingPathExtension("args").path), "ssh never started")
    }

    /// Foundation's Process watches a child through the run loop of the thread that launched it,
    /// and with it a close from another thread sometimes never returned in `make db-test`. Each
    /// tunnel here is opened on one thread and closed on another, twenty times.
    func testATunnelOpenedOnOneThreadClosesFromAnother() async throws {
        for round in 1...20 {
            let script = try stand(in: stays)
            let wanted = connection(ssh: "bastion")
            let chosen = options(script) { _ in Self.up(script) }
            let tunnel = try await Task.detached { try await SSHTunnel.open(wanted, options: chosen) }.value
            let closed = expectation(description: "round \(round) closed")
            Thread.detachNewThread {
                tunnel.close()
                closed.fulfill()
            }
            await fulfillment(of: [closed], timeout: 10)
            XCTAssertFalse(tunnel.isOpen, "round \(round)")
            XCTAssertFalse(try running(script), "round \(round)")
        }
    }

    func testEveryTunnelEndsWhenMarginQuits() async throws {
        let scripts = [try stand(in: stays), try stand(in: stays)]
        var tunnels: [SSHTunnel] = []
        for script in scripts { tunnels.append(try await SSHTunnel.open(connection(ssh: "bastion"), options: options(script) { _ in Self.up(script) })) }
        XCTAssertEqual(try scripts.map(running), [true, true])
        SSHTunnel.endAll()
        XCTAssertEqual(try scripts.map(running), [false, false])
        XCTAssertEqual(tunnels.map(\.isOpen), [false, false])
        XCTAssertEqual(scripts.map { FileManager.default.fileExists(atPath: $0.appendingPathExtension("asked").path) }, [true, true], "each ssh was asked to end, and not left to the kill two seconds later")
    }

    /// A Margin that crashed leaves its `ssh` running under launchd. The next start ends only that:
    /// an `ssh` with Margin's mark in its arguments whose parent is launchd.
    func testOnlyALeftoverSSHWithMarginsMarkIsALeftover() {
        let mark = ["ssh", "-N", "-L", "127.0.0.1:50123:db:5432", "-o", "Tag=margin-tunnel", "--", "bastion"]
        XCTAssertTrue(SSHTunnel.isLeftover(command: "ssh", parent: 1, arguments: mark))
        XCTAssertFalse(SSHTunnel.isLeftover(command: "ssh", parent: 4242, arguments: mark), "a running Margin's own tunnel")
        XCTAssertFalse(SSHTunnel.isLeftover(command: "ssh", parent: 1, arguments: ["ssh", "-N", "-L", "127.0.0.1:50123:db:5432", "--", "bastion"]), "the user's own ssh")
        XCTAssertFalse(SSHTunnel.isLeftover(command: "ssh", parent: 1, arguments: ["ssh", "bastion", "echo", "Tag=margin-tunnel"]), "the mark as a word of a command, with no -o before it")
        XCTAssertFalse(SSHTunnel.isLeftover(command: "sleep", parent: 1, arguments: mark), "another program")
    }

    func testALeftoverFromAMarginThatIsGoneIsEndedAtTheNextStart() async throws {
        // A stand-in started by a shell that ends at once, so launchd holds it, as it holds a crashed Margin's ssh.
        let script = try stand(in: stays)
        let starter = Process()
        starter.executableURL = URL(fileURLWithPath: "/bin/sh")
        starter.arguments = ["-c", "\"$0\" -N -o Tag=margin-tunnel -- bastion > /dev/null 2>&1 &", script.path]
        try starter.run()
        starter.waitUntilExit()
        let deadline = Date().addingTimeInterval(10)
        while !Self.up(script), Date() < deadline { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(try running(script))
        // The stand-in is a shell script, so its program is the shell that runs it, bash on this Mac, where the real one's is ssh.
        let shell = try program(of: script)
        // At least this one: a stand-in an earlier test run left under launchd is a leftover too, for the minute it lives.
        XCTAssertGreaterThanOrEqual(SSHTunnel.sweepLeftovers(command: shell), 1)
        let gone = Date().addingTimeInterval(10)
        while try running(script), Date() < gone { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertFalse(try running(script))
        XCTAssertEqual(SSHTunnel.sweepLeftovers(command: shell), 0)
    }

    func testATunnelWhoseSSHDiedIsNoLongerOpen() async throws {
        let script = try stand(in: "sleep 0.6")
        let tunnel = try await SSHTunnel.open(connection(ssh: "bastion"), options: options(script) { _ in Self.up(script) })
        XCTAssertTrue(tunnel.isOpen)
        let deadline = Date().addingTimeInterval(20)
        while tunnel.isOpen, Date() < deadline { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertFalse(tunnel.isOpen)
        tunnel.close()
    }
}

/// Counts calls from any thread.
private final class CallCount: @unchecked Sendable {
    private let lock = NSLock()
    private var value = 0
    var count: Int { lock.withLock { value } }
    func next() -> Int {
        lock.withLock {
            value += 1
            return value
        }
    }
}
