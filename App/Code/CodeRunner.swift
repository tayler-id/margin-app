import Darwin
import Foundation

/// A language a fenced block may run in (M35, D46), by the fence's first word.
enum CodeLanguage: String, Codable, Sendable, CaseIterable {
    case python, javascript, zsh, bash, swift

    init?(fence: String) {
        switch fence.lowercased() {
        case "python", "py": self = .python
        case "javascript", "js": self = .javascript
        case "zsh", "shell": self = .zsh
        case "bash", "sh": self = .bash
        case "swift": self = .swift
        default: return nil
        }
    }

    var title: String {
        switch self {
        case .python: "Python"
        case .javascript: "JavaScript"
        case .zsh, .bash: "Shell"
        case .swift: "Swift"
        }
    }

    var fileName: String {
        switch self {
        case .python: "main.py"
        case .javascript: "main.js"
        case .zsh, .bash: "main.sh"
        case .swift: "main.swift"
        }
    }
}

/// What a run gave back.
struct CodeOutput: Equatable, Sendable {
    var stdout: String
    var stderr: String
    /// The exit status, nil when the run was stopped or timed out.
    var status: Int32?
    var stoppedBy: Stop?
    var stdoutCut = false
    var stderrCut = false
    var milliseconds = 0

    enum Stop: String, Codable, Equatable, Sendable { case user, clock }
}

/// Where each interpreter lives on this Mac. Python and Swift come with the Command Line Tools or
/// Xcode, and `/usr/bin/python3` and `/usr/bin/swift` without them ask macOS to install the tools,
/// so they are found through the developer folder and never through the shims.
struct CodeTools: Sendable {
    var developerFolder: @Sendable () -> String?
    var exists: @Sendable (String) -> Bool

    static let system = CodeTools(
        developerFolder: {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: "/usr/bin/xcode-select")
            process.arguments = ["-p"]
            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = FileHandle.nullDevice
            guard (try? process.run()) != nil else { return nil }
            process.waitUntilExit()
            guard process.terminationStatus == 0 else { return nil }
            let path = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            return path.isEmpty ? nil : path
        },
        exists: { FileManager.default.isExecutableFile(atPath: $0) }
    )

    static let jsc = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"

    /// The interpreter and its arguments before the program's file, or why there is none.
    func interpreter(for language: CodeLanguage) -> Result<[String], CodeRunner.Missing> {
        switch language {
        case .javascript: return exists(Self.jsc) ? .success([Self.jsc]) : .failure(.javascript)
        case .zsh: return .success(["/bin/zsh"])
        case .bash: return .success(["/bin/bash"])
        case .python, .swift:
            let name = language == .python ? "python3" : "swift"
            let candidates = (developerFolder().map { folder in
                [folder + "/usr/bin/" + name, folder + "/Toolchains/XcodeDefault.xctoolchain/usr/bin/" + name]
            } ?? [])
            guard let found = candidates.first(where: exists) else { return .failure(language == .python ? .python : .swift) }
            return .success(language == .python ? [found, "-I"] : [found])
        }
    }
}

/// Runs a block's text in the Mac's own interpreter under `sandbox-exec`, with no network and writes
/// only in a new temporary folder (M35, D46).
actor CodeRunner {
    enum Missing: Error, Equatable {
        case python, swift, javascript

        var sentence: String {
            switch self {
            case .python: "Python needs the Command Line Tools. Run xcode-select --install in Terminal."
            case .swift: "Swift needs the Command Line Tools or Xcode. Run xcode-select --install in Terminal."
            case .javascript: "This Mac has no JavaScriptCore shell."
            }
        }
    }

    static let limit = Duration.seconds(10)
    static let cap = 256 * 1024

    private let tools: CodeTools
    private let limit: Duration
    private let cap: Int
    private let base: URL
    private var running: [Int: Spawned] = [:]

    init(tools: CodeTools = .system, limit: Duration = CodeRunner.limit, cap: Int = CodeRunner.cap, base: URL = FileManager.default.temporaryDirectory) {
        self.tools = tools
        self.limit = limit
        self.cap = cap
        self.base = base
    }

    /// The profile: everything a program does on this Mac, apart from the network, writes outside its
    /// folder, and any Mach service, since a service such as LaunchServices, the resolver or the
    /// pasteboard does the work outside the sandbox (M35.F1).
    static func profile(work: URL) -> String {
        // Foundation's resolvingSymlinksInPath turns /private/var back into /var, which the kernel
        // never sees, so the profile takes realpath's answer.
        let real = work.path.withCString { realpath($0, nil) }.map { pointer in
            defer { free(pointer) }
            return String(cString: pointer)
        } ?? work.path
        let folder = real.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
        return """
        (version 1)
        (allow default)
        (deny network*)
        (deny mach-lookup)
        (deny file-write*)
        (allow file-write* (subpath "\(folder)") (literal "/dev/null") (literal "/dev/dtracehelper"))
        """
    }

    /// Runs `text` as run `run`, which `stop(_:)` names. The text goes to a file the interpreter
    /// reads, and the program reads nothing on its standard input.
    func run(_ text: String, in language: CodeLanguage, run: Int) async throws -> CodeOutput {
        let interpreter = try tools.interpreter(for: language).get()
        // The program's file sits beside its work folder, so the program finds only what it makes.
        let folder = base.appendingPathComponent("margin-run-\(UUID().uuidString)", isDirectory: true)
        let work = folder.appendingPathComponent("work", isDirectory: true)
        try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = folder.appendingPathComponent(language.fileName)
        try Data(text.utf8).write(to: file)
        var arguments = ["/usr/bin/sandbox-exec", "-p", Self.profile(work: work)] + interpreter
        if language == .swift { arguments += ["-module-cache-path", work.appendingPathComponent(".cache").path] }
        arguments.append(file.path)
        // Every process the run starts carries the token, so the run can end one that left its process group.
        let token = UUID().uuidString
        let environment = ["HOME=\(work.path)", "TMPDIR=\(work.path)/", "PATH=/usr/bin:/bin:/usr/sbin:/sbin", "LANG=en_US.UTF-8", "MARGIN_RUN=\(token)"]
        let started = ContinuousClock.now
        let child = try Spawned(arguments: arguments, environment: environment, folder: work, cap: cap, token: token)
        running[run] = child
        let clock = Task { [limit] in
            try await Task.sleep(for: limit)
            child.kill()
        }
        let status = await child.wait()
        clock.cancel()
        running[run] = nil
        let (out, outCut) = child.stdout.take()
        let (err, errCut) = child.stderr.take()
        let stopped: CodeOutput.Stop? = child.killedByUser ? .user : (child.killed ? .clock : nil)
        let elapsed = started.duration(to: .now)
        return CodeOutput(
            stdout: out, stderr: err, status: stopped == nil ? status : nil, stoppedBy: stopped, stdoutCut: outCut, stderrCut: errCut,
            milliseconds: Int(elapsed.components.seconds * 1000 + elapsed.components.attoseconds / 1_000_000_000_000_000)
        )
    }

    /// Ends run `run` and every process it started.
    func stop(_ run: Int) {
        running[run]?.stopByUser()
    }
}
