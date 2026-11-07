import Foundation

/// The `margin` helper an agent starts (SPEC "Agents"). It joins the agent to the running app over
/// a Unix socket that only this user can open, and holds no notes itself.

func fail(_ reason: String) -> Never {
    FileHandle.standardError.write(Data("margin: \(reason)\n".utf8))
    exit(1)
}

let environment = ProcessInfo.processInfo.environment
let socketPath = environment["MARGIN_AGENT_SOCKET"] ?? "\(NSHomeDirectory())/Library/Application Support/Margin/agent.sock"

func join() -> Int32? {
    var place = sockaddr_un()
    place.sun_family = sa_family_t(AF_UNIX)
    guard socketPath.utf8.count < MemoryLayout.size(ofValue: place.sun_path) else { fail("the socket path is too long") }
    withUnsafeMutableBytes(of: &place.sun_path) { $0.copyBytes(from: Array(socketPath.utf8)) }
    let server = socket(AF_UNIX, SOCK_STREAM, 0)
    let joined = withUnsafePointer(to: &place) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(server, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
    if joined == 0 { return server }
    close(server)
    return nil
}

func run(_ tool: String, _ arguments: [String]) -> Int32 {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: tool)
    process.arguments = arguments
    process.standardOutput = FileHandle.nullDevice
    process.standardError = FileHandle.nullDevice
    guard (try? process.run()) != nil else { return -1 }
    process.waitUntilExit()
    return process.terminationStatus
}

/// Starts Margin in the background when it is not running, and gives it five seconds to listen.
func joinOrStartMargin() -> Int32 {
    if let server = join() { return server }
    let offline = "Margin is not listening. Turn on Agents in Margin's Settings."
    guard environment["MARGIN_AGENT_NO_LAUNCH"] == nil, run("/usr/bin/pgrep", ["-x", "Margin"]) != 0 else { fail(offline) }
    guard run("/usr/bin/open", ["-g", "-b", "com.tayler.margin"]) == 0 else { fail("Margin could not start.") }
    for _ in 0..<50 {
        if let server = join() { return server }
        usleep(100_000)
    }
    fail(offline)
}

func send(_ bytes: UnsafeRawBufferPointer, to target: Int32) -> Bool {
    var sent = 0
    while sent < bytes.count {
        let written = write(target, bytes.baseAddress?.advanced(by: sent), bytes.count - sent)
        guard written > 0 else { return false }
        sent += written
    }
    return true
}

/// Copies one way until that side closes, which ends the helper.
func pipe(from source: Int32, to target: Int32) -> Never {
    var buffer = [UInt8](repeating: 0, count: 65536)
    while true {
        let count = read(source, &buffer, buffer.count)
        guard count > 0, buffer.withUnsafeBytes({ send(UnsafeRawBufferPointer(rebasing: $0[..<count]), to: target) }) else { exit(0) }
    }
}

let usage = """
    usage: margin mcp
           margin search <words>
           margin list [folder]
           margin read <path>
           margin outline <path>
           margin propose <path> --find <text> --replace <text> --why <text>
           margin propose --new --title <text> --why <text> [--folder <folder>] < text
    """

/// One tool call, and how its answer prints. Search, list and outline answer in JSON already.
struct Command {
    let tool: String
    let arguments: [String: String]
    var wrap: (String) -> [String: String]? = { _ in nil }
}

func options(_ words: ArraySlice<String>) -> [String: String]? {
    var found: [String: String] = [:]
    var rest = words
    while let flag = rest.popFirst() {
        guard flag.hasPrefix("--"), let value = rest.popFirst() else { return nil }
        found[String(flag.dropFirst(2))] = value
    }
    return found
}

func command(_ words: ArraySlice<String>) -> Command? {
    let rest = words.dropFirst()
    switch (words.first, rest.first) {
    case ("search", .some):
        return Command(tool: "search_notes", arguments: ["query": rest.joined(separator: " ")])
    case ("list", _) where rest.count <= 1:
        return Command(tool: "list_notes", arguments: rest.first.map { ["folder": $0] } ?? [:])
    case ("outline", .some(let path)) where rest.count == 1:
        return Command(tool: "outline", arguments: ["path": path])
    case ("read", .some(let path)) where rest.count == 1:
        return Command(tool: "read_note", arguments: ["path": path]) { ["path": path, "text": $0] }
    case ("propose", "--new"):
        guard var given = options(rest.dropFirst()), given["title"] != nil, given["why"] != nil, Set(given.keys).isSubset(of: ["title", "why", "folder"]) else { return nil }
        given["text"] = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
        return Command(tool: "propose_note", arguments: given) { ["result": $0] }
    case ("propose", .some(let path)):
        guard var given = options(rest.dropFirst()), Set(given.keys) == ["find", "replace", "why"] else { return nil }
        given["path"] = path
        return Command(tool: "propose_edit", arguments: given) { ["result": $0] }
    default:
        return nil
    }
}

func readLine(from source: Int32) -> Data? {
    var line = Data()
    var buffer = [UInt8](repeating: 0, count: 65536)
    while true {
        let count = read(source, &buffer, buffer.count)
        guard count > 0 else { return nil }
        if let end = buffer[..<count].firstIndex(of: 10) { return line + buffer[..<end] }
        line.append(contentsOf: buffer[..<count])
    }
}

func ask(_ server: Int32, _ message: [String: Any]) -> [String: Any] {
    let gone = "Margin closed the connection before it answered. A message can hold 8 MB."
    guard var line = try? JSONSerialization.data(withJSONObject: message) else { fail("That text cannot be sent as JSON.") }
    line.append(10)
    guard line.withUnsafeBytes({ send($0, to: server) }), let reply = readLine(from: server) else { fail(gone) }
    guard let answer = (try? JSONSerialization.jsonObject(with: reply)) as? [String: Any] else { fail("Margin sent an answer that is not JSON.") }
    if let problem = answer["error"] as? [String: Any] { fail(problem["message"] as? String ?? "Margin refused that.") }
    guard let result = answer["result"] as? [String: Any] else { fail("Margin sent an answer with no result.") }
    return result
}

func runCommand(_ command: Command) -> Never {
    let server = joinOrStartMargin()
    _ = ask(server, ["jsonrpc": "2.0", "id": 1, "method": "initialize", "params": ["protocolVersion": "2025-06-18", "clientInfo": ["name": "margin-cli"]]])
    let result = ask(server, ["jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": ["name": command.tool, "arguments": command.arguments]])
    guard let text = (result["content"] as? [[String: Any]])?.first?["text"] as? String else { fail("Margin sent an answer with no text.") }
    if result["isError"] as? Bool == true { fail(text) }
    var output = text
    if let wrapped = command.wrap(text) {
        guard let data = try? JSONSerialization.data(withJSONObject: wrapped, options: [.sortedKeys, .withoutEscapingSlashes]) else { fail("That answer cannot be printed as JSON.") }
        output = String(decoding: data, as: UTF8.self)
    }
    FileHandle.standardOutput.write(Data((output + "\n").utf8))
    exit(0)
}

signal(SIGPIPE, SIG_IGN)
let words = CommandLine.arguments.dropFirst()
guard words != ["mcp"] else {
    let server = joinOrStartMargin()
    Thread.detachNewThread { pipe(from: 0, to: server) }
    pipe(from: server, to: 1)
}
guard let asked = command(words) else { fail(usage) }
runCommand(asked)
