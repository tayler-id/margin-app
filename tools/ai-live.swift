import Foundation

/// One real call to each provider, for make ai-live. It reads a key only from ANTHROPIC_API_KEY,
/// so it never asks the Keychain and never raises a prompt.
@main struct Live {
    static let request = AIRequest(
        instructions: "You edit Markdown notes. Return only the edited text.",
        context: [], task: "Fix the spelling and grammar.", text: "We leaves on friday, wich is ok."
    )

    static func check(_ name: String, _ provider: some AIProvider) async throws -> Bool {
        if let reason = await provider.availability() {
            print("\(name): unavailable, \(reason.sentence)")
            return false
        }
        var reply = ""
        var finished: AIEvent?
        for try await event in provider.stream(request) {
            if case .text(let text) = event { reply += text } else { finished = event }
        }
        guard case .finished(.done, let usage?)? = finished, !reply.isEmpty, usage.input > 0, usage.output > 0 else {
            print("\(name): FAILED, \(String(describing: finished))")
            exit(1)
        }
        print("\(name): ok, \(usage.input) in, \(usage.output) out, \(reply)")
        return true
    }

    static func main() async throws {
        _ = try await check("on this Mac", OnDeviceProvider(backend: .system))
        if let key = ProcessInfo.processInfo.environment["ANTHROPIC_API_KEY"] {
            _ = try await check("Claude", ClaudeProvider(keys: MemoryKeyStore(key)))
        } else {
            print("Claude: skipped, no ANTHROPIC_API_KEY, and this call spends money")
        }
    }
}
