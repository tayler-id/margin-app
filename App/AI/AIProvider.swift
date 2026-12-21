import Foundation

/// The one choice in Settings. Off runs no AI code and shows no AI command (SPEC "AI").
enum AIChoice: String, Codable, Sendable { case off, onDevice, claude, openAI, gemini, openRouter, local }

/// Why a provider cannot run now.
enum AIUnavailable: Sendable, Equatable {
    case deviceNotEligible, appleIntelligenceOff, modelNotReady, noKey, offline, noModel

    /// What the user reads, which says what to do about it.
    var sentence: String {
        switch self {
        case .deviceNotEligible: "This Mac cannot run Apple's on-device model. Choose Claude to use AI."
        case .appleIntelligenceOff: "Turn on Apple Intelligence in System Settings to use this."
        case .modelNotReady: "The on-device model is still downloading. Try again soon."
        case .noKey: "Add your Anthropic API key to use Claude."
        case .offline: "Claude needs an internet connection."
        case .noModel: "Choose a model in Settings, AI."
        }
    }
}

struct AIUsage: Sendable, Equatable {
    let input: Int
    let output: Int
    let cacheRead: Int
    var cacheWrite = 0
    /// Web searches the turn ran, which Claude bills apart from tokens (M41.20).
    var webSearches = 0
}

enum AIFinish: Sendable, Equatable {
    case done, cancelled, length
    case refused(String)
    case failed(String)
}

enum AIEvent: Sendable, Equatable {
    case text(String)
    /// A web search Claude ran, with the pages it read or why it could not (M41.20).
    case searched(AISearch)
    /// A page the answer cites.
    case cited(AIPage)
    /// A tool the model asked to call, with its input as JSON (M41.21).
    case toolUse(AIToolUse)
    case finished(AIFinish, AIUsage?)
}

/// A tool a request offers the model: its name, what it does, and its input schema as JSON (M41.21).
struct AITool: Sendable, Equatable {
    var name: String
    var description: String
    var schema: String
}

/// A call the model asked for: its id, the tool's name, and its input as JSON.
struct AIToolUse: Sendable, Equatable {
    var id: String
    var name: String
    var input: String
}

/// What a call gave back, by the id of the call it answers.
struct AIToolResult: Sendable, Equatable {
    var id: String
    var text: String
    var isError: Bool
}

/// One round of a turn that called tools: what the model wrote, the calls it asked for, and their results.
struct AIToolExchange: Sendable, Equatable {
    var text: String
    var uses: [AIToolUse]
    var results: [AIToolResult]
}

/// A page on the web, by its title and address (M41.20).
struct AIPage: Codable, Sendable, Equatable {
    var title: String
    var url: String
}

/// One web search: what Claude asked, and the pages that came back, or why none did.
struct AISearch: Sendable, Equatable {
    var query: String
    var pages: [AIPage]
    var problem: String?
}

/// Text that goes with a run, such as the folder's `.margin/ai.md`.
struct AIContextNote: Sendable, Equatable {
    let title: String
    let text: String
    /// The note this is, when it is one, which a chat answer's quotes are checked against (M41.5).
    var note: NoteID? = nil
}

/// The JSON a reply must be, for a command that lists rather than writes.
enum AIFormat: Sendable, Equatable {
    case findings, checks, imageText

    private static func strict(_ properties: [String: Any], required: [String]) -> [String: Any] {
        ["type": "object", "properties": properties, "required": required, "additionalProperties": false]
    }

    var schema: [String: Any] {
        let text: [String: Any] = ["type": "string"]
        if self == .imageText { return Self.strict(["alt": text, "caption": text], required: ["alt", "caption"]) }
        if self == .checks {
            let item = Self.strict(
                ["item": text, "status": ["type": "string", "enum": ["pass", "fail", "cannotTell"]], "quote": text, "explanation": text],
                required: ["item", "status", "quote", "explanation"]
            )
            return Self.strict(["checks": ["type": "array", "items": item]], required: ["checks"])
        }
        let item = Self.strict(
            [
                "kind": ["type": "string", "enum": ["assumption", "undefinedTerm", "contradiction", "duplicate", "counterargument", "noAcceptance", "needsEvidence"]],
                "title": text, "quote": text, "explanation": text,
                "sure": ["type": "string", "enum": ["high", "medium", "low"]],
            ],
            required: ["kind", "title", "quote", "explanation", "sure"]
        )
        return Self.strict(["findings": ["type": "array", "items": item]], required: ["findings"])
    }
}

/// An image that goes with a run, as Claude reads one (M41.7).
struct AIImage: Sendable, Equatable {
    let mediaType: String
    let data: Data
}

struct AIRequest: Sendable, Equatable {
    let instructions: String
    var context: [AIContextNote]
    let task: String
    let text: String
    var format: AIFormat?
    /// A chat's earlier turns, oldest first, which go before this one (M41.3).
    var history: [ChatTurn] = []
    /// The model the command names, which the provider runs instead of its own (M41.19).
    var model: String?
    /// Claude may search the web, at most five times a turn (M41.20).
    var webSearch = false
    /// The MCP tools the model may call, and the rounds of calls so far this turn (M41.21).
    var tools: [AITool] = []
    var exchanges: [AIToolExchange] = []
    var images: [AIImage] = []
}

protocol AIProvider: Sendable {
    /// Nil when it can run.
    func availability() async -> AIUnavailable?
    /// Text as it arrives, then one `finished`.
    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error>
}
