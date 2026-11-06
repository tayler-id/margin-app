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

/// Copies one way until that side closes, which ends the helper.
func pipe(from source: Int32, to target: Int32) -> Never {
    var buffer = [UInt8](repeating: 0, count: 65536)
    while true {
        let count = read(source, &buffer, buffer.count)
        guard count > 0 else { exit(0) }
        var sent = 0
        while sent < count {
            let written = buffer.withUnsafeBytes { write(target, $0.baseAddress?.advanced(by: sent), count - sent) }
            guard written > 0 else { exit(0) }
            sent += written
        }
    }
}

signal(SIGPIPE, SIG_IGN)
guard CommandLine.arguments.count == 2, CommandLine.arguments[1] == "mcp" else { fail("usage: margin mcp") }
let server = joinOrStartMargin()
Thread.detachNewThread { pipe(from: 0, to: server) }
pipe(from: server, to: 1)
