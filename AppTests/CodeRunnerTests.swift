import Darwin
import XCTest
@testable import Margin

/// M35.2: a block runs in the Mac's own interpreter under sandbox-exec, with no network and writes
/// only in a temporary folder of its own.
final class CodeRunnerTests: XCTestCase {
    private var base: URL!

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("CodeRunnerTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func runner(limit: Duration = .seconds(30), cap: Int = CodeRunner.cap) -> CodeRunner {
        CodeRunner(limit: limit, cap: cap, base: base)
    }

    func testABlockRunsInEachLanguage() async throws {
        let runner = runner()
        let python = try await runner.run("print(6 * 7)", in: .python, run: 1)
        XCTAssertEqual([python.stdout, python.stderr], ["42\n", ""])
        XCTAssertEqual(python.status, 0)
        let javascript = try await runner.run("print(6 * 7, typeof fetch)", in: .javascript, run: 2)
        XCTAssertEqual(javascript.stdout, "42 undefined\n", "jsc, which has no fetch")
        let zsh = try await runner.run("echo $((6 * 7)) $ZSH_NAME", in: .zsh, run: 3)
        XCTAssertEqual(zsh.stdout, "42 zsh\n")
        let bash = try await runner.run("echo $((6 * 7)) ${BASH_VERSION%%.*}", in: .bash, run: 4)
        XCTAssertEqual(bash.stdout, "42 3\n", "macOS's own bash")
        let swift = try await runner.run("print(6 * 7)", in: .swift, run: 5)
        XCTAssertEqual([swift.stdout, swift.stderr], ["42\n", ""])
    }

    func testStandardErrorAndTheExitStatusComeBack() async throws {
        let out = try await runner().run("import sys\nsys.stderr.write('bad\\n')\nsys.exit(3)", in: .python, run: 1)
        XCTAssertEqual(out, CodeOutput(stdout: "", stderr: "bad\n", status: 3, stoppedBy: nil, milliseconds: out.milliseconds))
    }

    /// The sandbox denies every network call, a listener on this Mac's own address included.
    func testAConnectToAListenerOnThisMacIsRefused() async throws {
        let listener = socket(AF_INET, SOCK_STREAM, 0)
        defer { close(listener) }
        var address = sockaddr_in(sin_len: UInt8(MemoryLayout<sockaddr_in>.size), sin_family: sa_family_t(AF_INET), sin_port: 0, sin_addr: in_addr(s_addr: inet_addr("127.0.0.1")), sin_zero: (0, 0, 0, 0, 0, 0, 0, 0))
        let bound = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(listener, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
        XCTAssertEqual(bound, 0)
        XCTAssertEqual(Darwin.listen(listener, 1), 0)
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        _ = withUnsafeMutablePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(listener, $0, &length) } }
        let port = Int(UInt16(bigEndian: address.sin_port))
        let code = "import socket\ns = socket.socket()\ntry:\n    s.connect(('127.0.0.1', \(port)))\n    print('connected')\nexcept OSError as e:\n    print('refused', e.errno)"
        let out = try await runner().run(code, in: .python, run: 1)
        XCTAssertEqual(out.stdout, "refused 1\n", "EPERM from the sandbox")
    }

    /// M35.F1: a block cannot hand work to a process outside the sandbox. LaunchServices would open
    /// Terminal on a script, the resolver would send a name out by DNS, and preferences, the
    /// pasteboard and Apple Events write outside the work folder. A refused lookup answers 1100.
    func testTheProgramReachesNoServiceOutsideTheSandbox() async throws {
        let code = """
        import ctypes
        lib = ctypes.CDLL(None)
        port = ctypes.c_uint.in_dll(lib, "bootstrap_port")
        out = ctypes.c_uint(0)
        for name in ["com.apple.coreservices.launchservicesd", "com.apple.dnssd.service", "com.apple.cfprefsd.daemon", "com.apple.cfprefsd.agent", "com.apple.pasteboard.1", "com.apple.coreservices.appleevents", "com.apple.system.opendirectoryd.libinfo"]:
            print(name, lib.bootstrap_look_up(port.value, name.encode(), ctypes.byref(out)))
        """
        let out = try await runner().run(code, in: .python, run: 1)
        XCTAssertEqual(out.stdout, """
        com.apple.coreservices.launchservicesd 1100
        com.apple.dnssd.service 1100
        com.apple.cfprefsd.daemon 1100
        com.apple.cfprefsd.agent 1100
        com.apple.pasteboard.1 1100
        com.apple.coreservices.appleevents 1100
        com.apple.system.opendirectoryd.libinfo 1100

        """)
    }

    /// A child that calls setsid leaves the process group, so a group kill misses it.
    private static let escaper = """
    import os, sys, time
    pid = os.fork()
    if pid == 0:
        os.setsid()
        CLOSE
        while True:
            time.sleep(0.05)
    print(pid, flush=True)
    WAIT
    """

    private static func alive(_ pid: pid_t) -> Bool {
        kill(pid, 0) == 0
    }

    /// M35.F1: the run ends a child that left the group, and comes back though the child held its output.
    func testAChildThatLeavesTheGroupEndsWithTheRun() async throws {
        let started = ContinuousClock.now
        let code = Self.escaper.replacingOccurrences(of: "CLOSE", with: "pass").replacingOccurrences(of: "WAIT", with: "")
        let out = try await runner().run(code, in: .python, run: 1)
        XCTAssertLessThan(started.duration(to: .now), .seconds(5), "the result came back while the child held the output")
        let pid = try XCTUnwrap(pid_t(out.stdout.trimmingCharacters(in: .whitespacesAndNewlines)), out.stdout)
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertFalse(Self.alive(pid), "the child that called setsid is gone")
    }

    func testAChildThatLeavesTheGroupAndClosesItsOutputEndsWithTheRun() async throws {
        let code = Self.escaper.replacingOccurrences(of: "CLOSE", with: "os.close(1); os.close(2)").replacingOccurrences(of: "WAIT", with: "")
        let out = try await runner().run(code, in: .python, run: 1)
        let pid = try XCTUnwrap(pid_t(out.stdout.trimmingCharacters(in: .whitespacesAndNewlines)), out.stdout)
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertFalse(Self.alive(pid), "the child that called setsid is gone")
    }

    /// M35.F1: a child that leaves the group and then drops its environment escapes the sweep, so the
    /// result stops waiting on its output after a second. The sandbox still holds it.
    func testAChildOutsideTheSweepCannotHoldTheResult() async throws {
        let started = ContinuousClock.now
        let code = """
        import os
        pid = os.fork()
        if pid == 0:
            os.setsid()
            os.execve("/bin/sleep", ["sleep", "20"], {})
        print(pid, flush=True)
        """
        let out = try await runner().run(code, in: .python, run: 1)
        let pid = try XCTUnwrap(pid_t(out.stdout.trimmingCharacters(in: .whitespacesAndNewlines)), out.stdout)
        defer { kill(pid, SIGKILL) }
        XCTAssertEqual(out.status, 0)
        XCTAssertLessThan(started.duration(to: .now), .seconds(5), "the result came back though the sleep holds the output")
    }

    func testStopEndsAChildThatLeftTheGroup() async throws {
        let runner = runner()
        let code = Self.escaper.replacingOccurrences(of: "CLOSE", with: "os.close(1); os.close(2)").replacingOccurrences(of: "WAIT", with: "time.sleep(30)")
        let running = Task { try await runner.run(code, in: .python, run: 4) }
        try await Task.sleep(for: .milliseconds(800))
        await runner.stop(4)
        let out = try await running.value
        XCTAssertEqual(out.stoppedBy, .user)
        let pid = try XCTUnwrap(pid_t(out.stdout.trimmingCharacters(in: .whitespacesAndNewlines)), out.stdout)
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertFalse(Self.alive(pid), "Stop ended the child that called setsid")
    }

    func testAWriteOutsideTheWorkFolderFails() async throws {
        let outside = base.appendingPathComponent("outside.txt")
        let out = try await runner().run("echo x > '\(outside.path)'\necho $?", in: .zsh, run: 1)
        XCTAssertEqual(out.stdout, "1\n")
        XCTAssertTrue(out.stderr.contains("operation not permitted"), out.stderr)
        XCTAssertFalse(FileManager.default.fileExists(atPath: outside.path))
    }

    /// The program starts in its own folder, which is its home and its temporary folder, and the
    /// folder goes when the run ends.
    func testTheWorkFolderIsTheProgramsHomeAndGoesAfterTheRun() async throws {
        let out = try await runner().run("touch made.txt && ls && echo $HOME && echo $TMPDIR && echo $PATH && pwd -P", in: .zsh, run: 1)
        let lines = out.stdout.split(separator: "\n").map(String.init)
        XCTAssertEqual(lines.count, 5, out.stdout)
        guard lines.count == 5 else { return }
        XCTAssertEqual(lines[0...0], ["made.txt"] as ArraySlice, "only what the program made")
        XCTAssertEqual(lines[3], "/usr/bin:/bin:/usr/sbin:/sbin")
        // pwd -P names /private/var where HOME says /var, and the folder is gone by now, so neither resolves.
        XCTAssertTrue(lines[4].hasSuffix(lines[1]), "the program starts in its home: \(lines[4]) and \(lines[1])")
        XCTAssertEqual(lines[2], lines[1] + "/")
        XCTAssertTrue(lines[1].hasPrefix(base.path), lines[1])
        XCTAssertFalse(FileManager.default.fileExists(atPath: lines[1]), "the folder went after the run")
    }

    func testALoopStopsAtTheLimit() async throws {
        let out = try await runner(limit: .milliseconds(500)).run("while true; do :; done", in: .zsh, run: 1)
        XCTAssertEqual(out.stoppedBy, .clock)
        XCTAssertNil(out.status)
        XCTAssertLessThan(out.milliseconds, 5_000)
    }

    func testAFloodIsCutAtTheCap() async throws {
        let out = try await runner(cap: 1_000).run("print('x' * 100000)", in: .python, run: 1)
        XCTAssertEqual(out.stdout.count, 1_000)
        XCTAssertEqual([out.stdoutCut, out.stderrCut], [true, false])
        XCTAssertEqual(out.status, 0, "the program ran to its end")
    }

    /// Stop ends the run and the processes it started.
    func testStopEndsTheRunAndItsChildren() async throws {
        let runner = runner()
        // A number made now, so no other process on this Mac names the same sleep.
        let marker = "31.\(Int.random(in: 100_000...999_999))"
        let running = Task { try await runner.run("sleep \(marker) &\nwait", in: .zsh, run: 7) }
        try await Task.sleep(for: .milliseconds(700))
        await runner.stop(7)
        let out = try await running.value
        XCTAssertEqual(out.stoppedBy, .user)
        XCTAssertNil(out.status)
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertEqual(try Self.processes(matching: "sleep \(marker)"), "", "no sleep is left")
    }

    /// A child the program leaves running ends with the run, and does not hold the result open.
    func testAChildLeftBehindEndsWithTheRun() async throws {
        let started = ContinuousClock.now
        let marker = "31.\(Int.random(in: 100_000...999_999))"
        let out = try await runner().run("sleep \(marker) &\necho started", in: .zsh, run: 1)
        XCTAssertEqual([out.stdout, "\(out.status ?? -1)"], ["started\n", "0"])
        XCTAssertLessThan(started.duration(to: .now), .seconds(5), "the result came back when the program ended")
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertEqual(try Self.processes(matching: "sleep \(marker)"), "", "no sleep is left")
    }

    /// Without the Command Line Tools, /usr/bin/python3 and /usr/bin/swift ask macOS to install them,
    /// so Margin says how to get them and never looks at the shims.
    func testAMissingInterpreterSaysHowToGetItAndStartsNoShim() async throws {
        let asked = Asked()
        let tools = CodeTools(developerFolder: { nil }, exists: { path in
            asked.add(path)
            return path.hasPrefix("/System/")
        })
        let runner = CodeRunner(tools: tools, base: base)
        do {
            _ = try await runner.run("print(1)", in: .python, run: 1)
            XCTFail("it ran")
        } catch let missing as CodeRunner.Missing {
            XCTAssertEqual(missing.sentence, "Python needs the Command Line Tools. Run xcode-select --install in Terminal.")
        }
        do {
            _ = try await runner.run("print(1)", in: .swift, run: 2)
            XCTFail("it ran")
        } catch let missing as CodeRunner.Missing {
            XCTAssertEqual(missing.sentence, "Swift needs the Command Line Tools or Xcode. Run xcode-select --install in Terminal.")
        }
        XCTAssertFalse(asked.paths.contains { $0.hasPrefix("/usr/bin/") }, "\(asked.paths)")
        let javascript = try await runner.run("print(1)", in: .javascript, run: 3)
        XCTAssertEqual(javascript.stdout, "1\n", "jsc needs no tools")
    }

    /// M35.4: a test block's program is the code and then its tests, and the exit status is the verdict.
    func testATestProgramPassesOrFailsByItsExitStatus() async throws {
        let runner = runner()
        let square = "def square(n):\n    return n * n\n"
        let passed = try await runner.run(square + "assert square(3) == 9\n", in: .python, run: 1)
        XCTAssertEqual(passed.status, 0)
        let failed = try await runner.run(square + "assert square(3) == 10, 'square(3) is not 10'\n", in: .python, run: 2)
        XCTAssertEqual(failed.status, 1)
        XCTAssertTrue(failed.stderr.contains("AssertionError: square(3) is not 10"), failed.stderr)
        let js = "function square(n) { return n * n; }\n"
        let jsPassed = try await runner.run(js + "if (square(3) !== 9) throw new Error('square(3) is ' + square(3));\n", in: .javascript, run: 3)
        XCTAssertEqual(jsPassed.status, 0)
        let jsFailed = try await runner.run(js + "if (square(3) !== 10) throw new Error('square(3) is ' + square(3));\n", in: .javascript, run: 4)
        XCTAssertEqual(jsFailed.status, 3, "jsc ends an uncaught exception with 3")
        XCTAssertTrue((jsFailed.stdout + jsFailed.stderr).contains("Error: square(3) is 9"), jsFailed.stdout + jsFailed.stderr)
    }

    /// M35.F2: a run gets only the environment Margin gives it, and none of Margin's open files, even
    /// one opened without close-on-exec.
    func testTheProgramGetsOnlyItsOwnEnvironmentAndNoOpenFile() async throws {
        let held = open("/dev/null", O_RDONLY)
        XCTAssertGreaterThan(held, 2)
        defer { close(held) }
        let out = try await runner().run("import os\nprint(sorted(os.environ))\nprint(sorted(int(n) for n in os.listdir('/dev/fd')))", in: .python, run: 1)
        XCTAssertEqual(out.stdout, "['HOME', 'LANG', 'PATH', 'TMPDIR']\n[0, 1, 2, 3]\n", "3 is the listing's own")
    }

    /// M35.F2: a page that reloads numbers its runs from 1 again, so a number in use stops the run that held it.
    func testARunNumberInUseStopsTheRunThatHeldIt() async throws {
        let runner = runner()
        let first = Task { try await runner.run("sleep 20", in: .zsh, run: 5) }
        try await Task.sleep(for: .milliseconds(500))
        let second = try await runner.run("echo again", in: .zsh, run: 5)
        XCTAssertEqual(second.stdout, "again\n")
        let stopped = try await first.value
        XCTAssertEqual(stopped.stoppedBy, .user)
        await runner.stop(5)
    }

    func testAtMostFourRunsGoAtOnce() async throws {
        let runner = runner()
        let four = (1...4).map { number in Task { try await runner.run("sleep 20", in: .zsh, run: number) } }
        try await Task.sleep(for: .milliseconds(500))
        do {
            _ = try await runner.run("echo five", in: .zsh, run: 5)
            XCTFail("a fifth ran")
        } catch let busy as CodeRunner.Busy {
            XCTAssertEqual(busy.sentence, "Margin is running 4 blocks. Stop one with Esc first.")
        }
        for number in 1...4 { await runner.stop(number) }
        for run in four { _ = try await run.value }
        let after = try await runner.run("echo five", in: .zsh, run: 5)
        XCTAssertEqual(after.stdout, "five\n", "a stopped run frees its place")
    }

    /// M35.F2: Margin quitting ends every run and takes its folder away, since no defer runs then.
    func testEndAllEndsEveryRunAndTakesItsFolder() async throws {
        let runner = runner()
        let running = Task { try await runner.run("sleep 20", in: .zsh, run: 1) }
        try await Task.sleep(for: .milliseconds(500))
        CodeRunner.endAll()
        let left = try FileManager.default.contentsOfDirectory(atPath: base.path).filter { $0.hasPrefix("margin-run-") }
        XCTAssertEqual(left, [], "the folder went before the run came back")
        let out = try await running.value
        XCTAssertEqual(out.stoppedBy, .user)
    }

    /// M35.F2: a launch ends what a quit left running, a process launchd now holds, and takes away a
    /// run folder older than a minute, since a run lasts 10 seconds.
    func testALaunchSweepsWhatAQuitLeftBehind() async throws {
        let old = base.appendingPathComponent("margin-run-old")
        let new = base.appendingPathComponent("margin-run-new")
        for folder in [old, new] { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) }
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSinceNow: -120)], ofItemAtPath: old.path)
        let marker = "31.\(Int.random(in: 100_000...999_999))"
        let work = base.appendingPathComponent("leftover-work")
        try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
        let shell = Process()
        shell.executableURL = URL(fileURLWithPath: "/usr/bin/sandbox-exec")
        shell.arguments = ["-p", CodeRunner.profile(work: work, token: UUID().uuidString), "/bin/sh", "-c", "/bin/sleep \(marker) > /dev/null 2>&1 &"]
        try shell.run()
        shell.waitUntilExit()
        try await Task.sleep(for: .milliseconds(300))
        let orphan = try XCTUnwrap(Int32(try Self.processes(matching: "sleep \(marker)").split(separator: "\n").first ?? ""), "the leftover sleep runs")
        defer { kill(orphan, SIGKILL) }
        CodeRunner.sweepLeftovers(in: base)
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertEqual(try Self.processes(matching: "sleep \(marker)"), "", "the leftover is gone")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: base.path).filter { $0.hasPrefix("margin-run-") }, ["margin-run-new"])
    }

    /// M35.F2: macOS hides the environment of its own binaries, so a run finds its processes by their
    /// sandbox, which a child keeps whatever it execs, whatever group it joins and whatever it drops.
    func testAnAppleBinaryThatLeftTheGroupEndsWithTheRun() async throws {
        let marker = "31.\(Int.random(in: 100_000...999_999))"
        let code = """
        import os
        pid = os.fork()
        if pid == 0:
            os.setsid()
            os.close(1); os.close(2)
            os.execv("/bin/sleep", ["sleep", "\(marker)"])
        print(pid, flush=True)
        """
        _ = try await runner().run(code, in: .python, run: 1)
        try await Task.sleep(for: .milliseconds(300))
        let left = try Self.processes(matching: "sleep \(marker)")
        for pid in left.split(separator: "\n").compactMap({ Int32($0) }) { kill(pid, SIGKILL) }
        XCTAssertEqual(left, "", "the sleep that called setsid is gone")
    }

    /// M35.F2: a stream the run lets go stops being read, though another process still holds it open.
    func testAStreamLetGoStopsWaitingOnItsWriter() async throws {
        var ends: [Int32] = [0, 0]
        XCTAssertEqual(pipe(&ends), 0)
        defer { close(ends[1]) }
        let capture = Spawned.Capture(fd: ends[0], cap: 100)
        _ = write(ends[1], "held", 4)
        try await Task.sleep(for: .milliseconds(300))
        let started = ContinuousClock.now
        capture.abandon()
        await capture.finished()
        XCTAssertLessThan(started.duration(to: .now), .seconds(1))
        XCTAssertEqual(capture.take().0, "held")
    }

    func testAFenceNamesItsLanguage() {
        XCTAssertEqual(["python", "py", "JavaScript", "js", "zsh", "shell", "bash", "sh", "swift", "ruby", "sql"].map { CodeLanguage(fence: $0) }, [.python, .python, .javascript, .javascript, .zsh, .zsh, .bash, .bash, .swift, nil, nil])
    }

    private static func processes(matching text: String) throws -> String {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
        process.arguments = ["-f", text]
        let pipe = Pipe()
        process.standardOutput = pipe
        try process.run()
        process.waitUntilExit()
        return String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
    }
}

private final class Asked: @unchecked Sendable {
    private let lock = NSLock()
    private var list: [String] = []

    func add(_ path: String) {
        lock.lock()
        list.append(path)
        lock.unlock()
    }

    var paths: [String] {
        lock.lock()
        defer { lock.unlock() }
        return list
    }
}
