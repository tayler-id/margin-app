import Foundation

/// What a tool hands back. A failure is an answer the agent reads, not a protocol error.
enum AgentResult: Equatable, Sendable {
    case text(String)
    case failure(String)
    /// The note is not what the agent thought, so it should read it again.
    case stale(String)
}

/// Runs a named tool. Every argument an agent passes is a string, so anything else is refused first.
protocol AgentToolbox: Sendable {
    func call(_ tool: String, _ arguments: [String: String], client: String) async -> AgentResult
}

/// One connection's state, which is the name its agent gave.
final class AgentSession: @unchecked Sendable {
    private let lock = NSLock()
    private var name = "unknown"
    var client: String {
        get { lock.withLock { name } }
        set { lock.withLock { name = newValue } }
    }
}

/// JSON-RPC for MCP, one message a line (SPEC "Agents").
enum AgentRPC {
    private static func text(_ description: String) -> [String: Any] {
        ["type": "string", "description": description]
    }

    private static func tool(_ name: String, _ title: String, _ description: String, readOnly: Bool, _ properties: [String: [String: Any]], required: [String]) -> [String: Any] {
        [
            "name": name, "title": title, "description": description,
            "annotations": ["title": title, "readOnlyHint": readOnly],
            "inputSchema": ["type": "object", "properties": properties, "required": required, "additionalProperties": false],
        ]
    }

    /// The first four carry `readOnlyHint`, which lets an agent run them with no approval of its own.
    private static var tools: [[String: Any]] {
        [
            tool("search_notes", "Search notes", "Search the user's Margin notes by their words. Returns each note's path, title and a matching line.", readOnly: true, ["query": text("The words to find")], required: ["query"]),
            tool("list_notes", "List notes", "List the user's notes, all of them or one folder's.", readOnly: true, ["folder": text("A folder in the notes folder. Leave out for all notes.")], required: []),
            tool("read_note", "Read a note", "Read one note's text by its path.", readOnly: true, ["path": text("The note's path in the notes folder")], required: ["path"]),
            tool("outline", "Outline a note", "List one note's headings by its path.", readOnly: true, ["path": text("The note's path in the notes folder")], required: ["path"]),
            tool("propose_edit", "Propose an edit", "Propose replacing text in a note. The user accepts or rejects it, and nothing changes until they accept. `find` must match exactly once, or the answer is stale and you should read the note again.", readOnly: false, ["path": text("The note's path"), "find": text("The exact text to replace"), "replace": text("What to put there"), "why": text("One sentence for the user")], required: ["path", "find", "replace", "why"]),
            tool("propose_note", "Propose a note", "Propose a new note. The user accepts or rejects it.", readOnly: false, ["title": text("The note's title"), "text": text("The note's Markdown"), "why": text("One sentence for the user"), "folder": text("A folder for it, if it wants one")], required: ["title", "text", "why"]),
        ]
    }

    private static func encoded(_ reply: [String: Any]) -> Data? {
        try? JSONSerialization.data(withJSONObject: reply)
    }

    private static func failure(_ id: Any, _ code: Int, _ message: String) -> Data? {
        encoded(["jsonrpc": "2.0", "id": id, "error": ["code": code, "message": message]])
    }

    private static func success(_ id: Any, _ result: [String: Any]) -> Data? {
        encoded(["jsonrpc": "2.0", "id": id, "result": result])
    }

    /// The answer to one line. Nil for a notification, which gets none.
    static func answer(_ line: Data, session: AgentSession, tools toolbox: any AgentToolbox) async -> Data? {
        guard let message = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any] else {
            return failure(NSNull(), -32700, "That was not a JSON-RPC message.")
        }
        guard let id = message["id"], let method = message["method"] as? String else { return nil }
        let params = message["params"] as? [String: Any] ?? [:]
        switch method {
        case "initialize":
            if let name = (params["clientInfo"] as? [String: Any])?["name"] as? String { session.client = name }
            return success(id, ["protocolVersion": params["protocolVersion"] ?? "2025-06-18", "capabilities": ["tools": [:]], "serverInfo": ["name": "margin", "version": "1"]])
        case "ping":
            return success(id, [:])
        case "tools/list":
            return success(id, ["tools": Self.tools])
        case "tools/call":
            guard let tool = params["name"] as? String else { return failure(id, -32602, "A call needs a tool's name.") }
            guard let arguments = (params["arguments"] ?? [String: String]()) as? [String: String] else { return failure(id, -32602, "Every argument is a string.") }
            switch await toolbox.call(tool, arguments, client: session.client) {
            case .text(let text): return success(id, ["content": [["type": "text", "text": text]]])
            case .failure(let reason), .stale(let reason): return success(id, ["content": [["type": "text", "text": reason]], "isError": true])
            }
        default:
            return failure(id, -32601, "Margin does not know that method.")
        }
    }
}
