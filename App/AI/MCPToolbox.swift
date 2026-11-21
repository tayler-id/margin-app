import Foundation

/// An MCP server the user added in Settings, by its name and command line (M41.21).
struct MCPServerConfig: Codable, Equatable, Sendable {
    var name: String
    var command: String
}

/// The tools one chat may call, by the names the model calls them by.
protocol ChatToolbox: Sendable {
    /// Starts the servers the first time, and answers each tool with its row and its definition.
    func tools() async -> [(row: ChatToolRow, tool: AITool)]
    func call(_ name: String, argumentsJSON: String) async -> MCPCallResult
    func stop() async
}

/// The user's MCP servers for one chat, started on its first turn and stopped when it closes. A
/// server that will not start leaves the others working.
actor MCPToolbox: ChatToolbox {
    private let servers: [MCPServerConfig]
    private let environment: [String: String]
    private var clients: [MCPClient] = []
    private var routes: [String: (client: MCPClient, tool: String)] = [:]
    private var listed: [(row: ChatToolRow, tool: AITool)] = []
    private var started = false
    /// Set by `stop` for good, so a server that finishes starting after the chat closed stops too (M41.F8).
    private var stopped = false

    init(servers: [MCPServerConfig], environment: [String: String] = [:]) {
        self.servers = servers
        self.environment = environment
    }

    /// The name the model calls a tool by: the server's and the tool's, in the letters, digits, `_`
    /// and `-` Claude takes, at most 64, and numbered when two servers offer the same.
    static func exposed(_ server: String, _ tool: String, taken: Set<String>) -> String {
        let allowed = Set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")
        let base = String(String("\(server)_\(tool)".map { allowed.contains($0) ? $0 : "_" }).prefix(64))
        var name = base
        var count = 2
        while taken.contains(name) {
            let suffix = "_\(count)"
            name = String(base.prefix(64 - suffix.count)) + suffix
            count += 1
        }
        return name
    }

    func tools() async -> [(row: ChatToolRow, tool: AITool)] {
        guard !started, !stopped else { return listed }
        started = true
        for server in servers {
            let client = MCPClient(name: server.name, commandLine: server.command, environment: environment)
            let started = try? await client.start()
            // The chat may have closed while this server started.
            guard !stopped, let tools = started else {
                await client.stop()
                if stopped { return [] }
                continue
            }
            clients.append(client)
            for tool in tools {
                let name = Self.exposed(server.name, tool.name, taken: Set(routes.keys))
                routes[name] = (client, tool.name)
                listed.append((ChatToolRow(server: server.name, name: tool.name, readOnly: tool.readOnly), AITool(name: name, description: tool.description, schema: tool.schema)))
            }
        }
        return listed
    }

    func call(_ name: String, argumentsJSON: String) async -> MCPCallResult {
        guard let route = routes[name] else { return MCPCallResult(text: "Margin has no tool named \(name).", isError: true) }
        do {
            return try await route.client.call(route.tool, argumentsJSON: argumentsJSON)
        } catch {
            return MCPCallResult(text: error.localizedDescription, isError: true)
        }
    }

    func stop() async {
        stopped = true
        for client in clients { await client.stop() }
        clients = []
        routes = [:]
        listed = []
        started = false
    }

    /// Whether any of its servers still runs.
    func running() async -> Bool {
        for client in clients where await client.isRunning { return true }
        return false
    }
}
