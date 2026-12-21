import Foundation

/// Throwaway. `server <socket>` answers MCP over a Unix socket, and `helper <socket>` joins an
/// agent's stdin and stdout to it, as Margin's helper would. See README.md.

func address(_ path: String) -> sockaddr_un {
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    withUnsafeMutableBytes(of: &address.sun_path) { buffer in
        _ = path.withCString { strncpy(buffer.baseAddress!.assumingMemoryBound(to: CChar.self), $0, buffer.count - 1) }
    }
    return address
}

func answer(_ message: [String: Any]) -> [String: Any]? {
    guard let id = message["id"], let method = message["method"] as? String else { return nil }
    let params = message["params"] as? [String: Any] ?? [:]
    FileHandle.standardError.write(Data("server got \(method) \(params["protocolVersion"] ?? "")\n".utf8))
    let result: [String: Any]
    switch method {
    case "initialize":
        result = ["protocolVersion": params["protocolVersion"] ?? "2025-06-18", "capabilities": ["tools": [:]], "serverInfo": ["name": "margin", "version": "0.1"]]
    case "tools/list":
        result = ["tools": [["name": "search_notes", "description": "Search the user's Margin notes.", "annotations": ["readOnlyHint": true, "title": "Search notes"], "inputSchema": ["type": "object", "properties": ["query": ["type": "string"]], "required": ["query"]]]]]
    case "tools/call":
        let query = (params["arguments"] as? [String: Any])?["query"] as? String ?? ""
        result = ["content": [["type": "text", "text": "Margin found one note for \(query): Bridge test.md, with the word MARGIN-BRIDGE-OK in it."]]]
    default:
        return ["jsonrpc": "2.0", "id": id, "error": ["code": -32601, "message": "unknown method"]]
    }
    return ["jsonrpc": "2.0", "id": id, "result": result]
}

func handle(_ client: Int32) {
    var pending = Data()
    var buffer = [UInt8](repeating: 0, count: 65536)
    while true {
        let count = read(client, &buffer, buffer.count)
        guard count > 0 else { break }
        pending.append(contentsOf: buffer[0..<count])
        while let end = pending.firstIndex(of: 10) {
            let line = pending[pending.startIndex..<end]
            pending = Data(pending[(end + 1)...])
            guard let message = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any], let reply = answer(message),
                  var bytes = try? JSONSerialization.data(withJSONObject: reply) else { continue }
            bytes.append(10)
            _ = bytes.withUnsafeBytes { write(client, $0.baseAddress, $0.count) }
        }
    }
    close(client)
}

func serve(_ path: String) -> Never {
    unlink(path)
    let listener = socket(AF_UNIX, SOCK_STREAM, 0)
    var place = address(path)
    let bound = withUnsafePointer(to: &place) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(listener, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
    guard bound == 0, chmod(path, 0o600) == 0, listen(listener, 8) == 0 else { fatalError("could not listen") }
    while true {
        let client = accept(listener, nil, nil)
        guard client >= 0 else { continue }
        Thread.detachNewThread { handle(client) }
    }
}

func help(_ path: String) -> Never {
    let server = socket(AF_UNIX, SOCK_STREAM, 0)
    var place = address(path)
    let joined = withUnsafePointer(to: &place) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(server, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
    guard joined == 0 else {
        FileHandle.standardError.write(Data("Margin is not listening\n".utf8))
        exit(1)
    }
    Thread.detachNewThread {
        var buffer = [UInt8](repeating: 0, count: 65536)
        while true {
            let count = read(0, &buffer, buffer.count)
            guard count > 0 else { exit(0) }
            _ = write(server, buffer, count)
        }
    }
    var buffer = [UInt8](repeating: 0, count: 65536)
    while true {
        let count = read(server, &buffer, buffer.count)
        guard count > 0 else { exit(0) }
        _ = write(1, buffer, count)
    }
}

let arguments = CommandLine.arguments
guard arguments.count == 3 else { fatalError("usage: server|helper <socket>") }
if arguments[1] == "server" { serve(arguments[2]) } else { help(arguments[2]) }
