import Foundation

/// The one choice in Settings. Off runs no AI code and shows no AI command (SPEC "AI").
enum AIChoice: String, Codable, Sendable { case off, onDevice, claude }

/// Why a provider cannot run now.
enum AIUnavailable: Sendable, Equatable {
    case deviceNotEligible, appleIntelligenceOff, modelNotReady, noKey, offline

    /// What the user reads, which says what to do about it.
    var sentence: String {
        switch self {
        case .deviceNotEligible: "This Mac cannot run Apple's on-device model. Choose Claude to use AI."
        case .appleIntelligenceOff: "Turn on Apple Intelligence in System Settings to use this."
        case .modelNotReady: "The on-device model is still downloading. Try again soon."
        case .noKey: "Add your Anthropic API key to use Claude."
        case .offline: "Claude needs an internet connection."
        }
    }
}

struct AIUsage: Sendable, Equatable {
    let input: Int
    let output: Int
    let cacheRead: Int
    var cacheWrite = 0
}

enum AIFinish: Sendable, Equatable {
    case done, cancelled, length
    case refused(String)
    case failed(String)
}

enum AIEvent: Sendable, Equatable {
    case text(String)
    case finished(AIFinish, AIUsage?)
}

/// Text that goes with a run, such as the folder's `.margin/ai.md`.
struct AIContextNote: Sendable, Equatable {
    let title: String
    let text: String
}

struct AIRequest: Sendable, Equatable {
    let instructions: String
    var context: [AIContextNote]
    let task: String
    let text: String
}

protocol AIProvider: Sendable {
    /// Nil when it can run.
    func availability() async -> AIUnavailable?
    /// Text as it arrives, then one `finished`.
    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error>
}
