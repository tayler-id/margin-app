import Foundation

// M41.21's value types and the chat's tool protocol, which the phone compiles too (D55), apart from
// the client and toolbox that start MCP servers as processes on the Mac.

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
