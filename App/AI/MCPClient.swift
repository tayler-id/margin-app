import Foundation

/// A tool an MCP server offers (M41.21): its name, what it says it does, its input schema as JSON,
/// and whether its annotations say it only reads.
struct MCPTool: Equatable, Sendable {
    var name: String
    var description: String
    var schema: String
    var readOnly: Bool
}

/// What a call gave back: its text, and whether the server called it an error.
struct MCPCallResult: Equatable, Sendable {
    var text: String
    var isError: Bool
}

struct MCPError: LocalizedError, Equatable {
    let reason: String
    var errorDescription: String? { reason }
}

/// Splits a child's stdout into lines as bytes arrive, on whatever queue the pipe calls back on.
private final class LineReader: @unchecked Sendable {
    private let lock = NSLock()
    private var buffer = Data()
    private let line: @Sendable (Data) -> Void

    init(line: @escaping @Sendable (Data) -> Void) {
        self.line = line
    }

    func feed(_ data: Data) {
        let lines: [Data] = lock.withLock {
            buffer.append(data)
            var found: [Data] = []
            while let end = buffer.firstIndex(of: UInt8(ascii: "\n")) {
                found.append(buffer[buffer.startIndex..<end])
                buffer.removeSubrange(buffer.startIndex...end)
            }
            return found
        }
        for each in lines where !each.isEmpty { line(Data(each)) }
    }
}

/// One MCP server the user added (M41.21), run as a child process and spoken to over its stdin and
/// stdout, one JSON-RPC message a line, as MCP's stdio transport says. It runs only while a chat
/// uses it, and `stop` ends it.
actor MCPClient {
    let name: String
    private let arguments: [String]
    private let environment: [String: String]
    private var process: Process?
    private var input: FileHandle?
    private var nextID = 1
    private var waiting: [Int: CheckedContinuation<Data, Error>] = [:]
    private var ended = false

    /// How long a request waits for its answer before it fails.
    static let timeout: Duration = .seconds(30)

    init(name: String, commandLine: String, environment: [String: String] = [:]) {
        self.name = name
        arguments = Self.split(commandLine)
        self.environment = environment
    }

    /// A command line as a shell splits it: spaces between words, quotes around a word that holds
    /// spaces, and a backslash before a character that stands for itself.
    static func split(_ line: String) -> [String] {
        var words: [String] = []
        var word = ""
        var started = false
        var quote: Character?
        var escaped = false
        for character in line {
            if escaped {
                word.append(character)
                escaped = false
            } else if character == "\\", quote != "'" {
                escaped = true
                started = true
            } else if let open = quote {
                if character == open { quote = nil } else { word.append(character) }
            } else if character == "\"" || character == "'" {
                quote = character
                started = true
            } else if character == " " || character == "\t" {
                if started { words.append(word) }
                word = ""
                started = false
            } else {
                word.append(character)
                started = true
            }
        }
        if started { words.append(word) }
        return words
    }

    /// The AI keys a terminal may have set for Margin, which a server never needs (M41.F11).
    static let keyVariables: Set<String> = ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY"]

    /// What a server's process gets of Margin's environment: all of it but the AI keys, and what the caller adds.
    static func childEnvironment(_ base: [String: String], adding extra: [String: String]) -> [String: String] {
        base.filter { !keyVariables.contains($0.key) }.merging(extra) { _, given in given }
    }

    /// A Mac app starts with a short PATH, so the places Homebrew and npm install commands go are added.
    static func searchPath(_ path: String?) -> String {
        let extra = ["/opt/homebrew/bin", "/usr/local/bin"]
        let parts = (path ?? "/usr/bin:/bin:/usr/sbin:/sbin").split(separator: ":").map(String.init)
        return (parts + extra.filter { !parts.contains($0) }).joined(separator: ":")
    }

    /// Starts the server, introduces Margin, and answers the tools it offers.
    func start() async throws -> [MCPTool] {
        guard !arguments.isEmpty else { throw MCPError(reason: "\(name) has no command. Add one in Settings, AI.") }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        process.arguments = arguments
        var environment = Self.childEnvironment(ProcessInfo.processInfo.environment, adding: self.environment)
        environment["PATH"] = Self.searchPath(environment["PATH"])
        process.environment = environment
        let stdin = Pipe()
        let stdout = Pipe()
        process.standardInput = stdin
        process.standardOutput = stdout
        process.standardError = FileHandle.nullDevice
        let reader = LineReader { [weak self] line in Task { await self?.received(line) } }
        stdout.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil } else { reader.feed(data) }
        }
        process.terminationHandler = { [weak self] _ in Task { await self?.finished() } }
        do {
            try process.run()
        } catch {
            throw MCPError(reason: "\(name) could not start. Check its command in Settings, AI.")
        }
        self.process = process
        input = stdin.fileHandleForWriting
        _ = try await request("initialize", ["protocolVersion": "2025-06-18", "capabilities": [String: Any](), "clientInfo": ["name": "Margin", "version": "1"]])
        try write(["jsonrpc": "2.0", "method": "notifications/initialized"])
        let listed = try await request("tools/list", [:])
        let tools = ((try? JSONSerialization.jsonObject(with: listed)) as? [String: Any])?["tools"] as? [[String: Any]] ?? []
        return tools.compactMap { tool in
            guard let name = tool["name"] as? String else { return nil }
            let schema = (tool["inputSchema"] as? [String: Any]).flatMap { try? JSONSerialization.data(withJSONObject: $0, options: [.sortedKeys]) }.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"type":"object"}"#
            let readOnly = (tool["annotations"] as? [String: Any])?["readOnlyHint"] as? Bool ?? false
            return MCPTool(name: name, description: tool["description"] as? String ?? "", schema: schema, readOnly: readOnly)
        }
    }

    /// Calls one tool with its arguments as Claude wrote them, and answers its text.
    func call(_ tool: String, argumentsJSON: String) async throws -> MCPCallResult {
        let arguments = (try? JSONSerialization.jsonObject(with: Data(argumentsJSON.utf8))) as? [String: Any] ?? [:]
        let answer = try await request("tools/call", ["name": tool, "arguments": arguments])
        let result = (try? JSONSerialization.jsonObject(with: answer)) as? [String: Any] ?? [:]
        let text = (result["content"] as? [[String: Any]] ?? []).compactMap { $0["type"] as? String == "text" ? $0["text"] as? String : nil }.joined(separator: "\n")
        return MCPCallResult(text: text, isError: result["isError"] as? Bool ?? false)
    }

    func stop() {
        process?.terminate()
        process = nil
        try? input?.close()
        input = nil
        fail(MCPError(reason: "\(name) stopped."))
    }

    var isRunning: Bool { process?.isRunning ?? false }

    private func request(_ method: String, _ params: [String: Any]) async throws -> Data {
        let id = nextID
        nextID += 1
        try write(["jsonrpc": "2.0", "id": id, "method": method, "params": params])
        let name = name
        return try await withCheckedThrowingContinuation { continuation in
            waiting[id] = continuation
            Task { [weak self] in
                try? await Task.sleep(for: Self.timeout)
                await self?.expire(id, MCPError(reason: "\(name) did not answer in 30 seconds."))
            }
        }
    }

    private func write(_ message: [String: Any]) throws {
        guard !ended, let input else { throw MCPError(reason: "\(name) stopped before it answered. Check its command in Settings, AI.") }
        var data = try JSONSerialization.data(withJSONObject: message)
        data.append(UInt8(ascii: "\n"))
        do {
            try input.write(contentsOf: data)
        } catch {
            throw MCPError(reason: "\(name) stopped before it answered. Check its command in Settings, AI.")
        }
    }

    private func received(_ line: Data) {
        guard let message = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any] else { return }
        // A message with a method is the server's own request, which never answers one of Margin's (M41.F11).
        if let method = message["method"] as? String {
            if method == "ping", let id = message["id"] { try? write(["jsonrpc": "2.0", "id": id, "result": [String: Any]()]) }
            return
        }
        guard let id = message["id"] as? Int, let continuation = waiting.removeValue(forKey: id) else { return }
        if let error = message["error"] as? [String: Any] {
            continuation.resume(throwing: MCPError(reason: "\(name) refused: \(error["message"] as? String ?? "an error with no message")"))
        } else {
            let result = (message["result"] as? [String: Any]).flatMap { try? JSONSerialization.data(withJSONObject: $0) } ?? Data("{}".utf8)
            continuation.resume(returning: result)
        }
    }

    private func expire(_ id: Int, _ error: MCPError) {
        waiting.removeValue(forKey: id)?.resume(throwing: error)
    }

    /// The child ended, so anything still waiting has no answer coming.
    private func finished() {
        ended = true
        fail(MCPError(reason: "\(name) stopped before it answered. Check its command in Settings, AI."))
    }

    private func fail(_ error: MCPError) {
        let pending = waiting
        waiting.removeAll()
        for continuation in pending.values { continuation.resume(throwing: error) }
    }
}
