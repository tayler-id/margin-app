import Foundation

/// Which provider runs, built only when one is needed, so with Off no AI code runs (SPEC "AI").
@MainActor final class AIController {
    private let settings: AppSettings
    private let keys: any KeyStore
    private let makeOnDevice: () -> any AIProvider
    private let makeClaude: (any KeyStore, ClaudeModel) -> any AIProvider

    init(
        settings: AppSettings,
        keys: any KeyStore,
        makeOnDevice: (() -> any AIProvider)? = nil,
        makeClaude: @escaping (any KeyStore, ClaudeModel) -> any AIProvider = { ClaudeProvider(keys: $0, model: $1) }
    ) {
        self.settings = settings
        self.keys = keys
        self.makeOnDevice = makeOnDevice ?? { [keys] in OnDeviceProvider(backend: .system, hasClaudeKey: { keys.read() != nil }) }
        self.makeClaude = makeClaude
    }

    func provider() -> (any AIProvider)? {
        switch settings.aiChoice {
        case .off: nil
        case .onDevice: makeOnDevice()
        case .claude: makeClaude(keys, settings.claudeModel)
        }
    }

    /// What Settings says under the choice: what the provider needs, or that nothing leaves the Mac.
    func availabilitySentence() async -> String? {
        guard let provider = provider() else { return nil }
        if let reason = await provider.availability() { return reason.sentence }
        return settings.aiChoice == .onDevice ? "Stays on this Mac." : nil
    }

    var hasKey: Bool { keys.read() != nil }

    func saveKey(_ key: String) throws {
        // A wrapped line or a web page can add a break or an invisible character, and one of those fails the whole key.
        let cleaned = String(String.UnicodeScalarView(key.unicodeScalars.filter { (33...126).contains($0.value) }))
        if !cleaned.isEmpty { try keys.write(cleaned) }
    }

    func removeKey() throws {
        try keys.delete()
    }
}
