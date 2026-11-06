import Foundation

/// The six tools, over what the app already knows (SPEC "Agents").
struct AppAgentTools: AgentToolbox {
    let model: AppModel

    func call(_ tool: String, _ arguments: [String: String], client: String) async -> AgentResult {
        .failure("Margin does not know that tool.")
    }
}
