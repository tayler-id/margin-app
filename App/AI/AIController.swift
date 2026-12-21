import Foundation

/// Which provider runs, built only when one is needed, so with Off no AI code runs (SPEC "AI").
@MainActor final class AIController {
    private let settings: AppSettings
    private let keys: any KeyStore
    private let makeOnDevice: () -> any AIProvider
    private let makeClaude: (any KeyStore, ClaudeModel) -> any AIProvider
    private let hostedKeys: (HostedService) -> any KeyStore
    private let transport: any ChatCompletionsTransport

    init(
        settings: AppSettings,
        keys: any KeyStore,
        makeOnDevice: (() -> any AIProvider)? = nil,
        makeClaude: @escaping (any KeyStore, ClaudeModel) -> any AIProvider = { ClaudeProvider(keys: $0, model: $1) },
        hostedKeys: @escaping (HostedService) -> any KeyStore = { KeychainStore(service: $0.keychainService) },
        transport: any ChatCompletionsTransport = URLSessionTransport()
    ) {
        self.settings = settings
        self.keys = keys
        self.makeOnDevice = makeOnDevice ?? { [keys] in OnDeviceProvider(backend: .system, hasClaudeKey: { keys.read() != nil }) }
        self.makeClaude = makeClaude
        self.hostedKeys = hostedKeys
        self.transport = transport
    }

    /// The hosted provider chosen, if one is (M41.15).
    private var service: HostedService? {
        settings.aiChoice.hosted
    }

    /// Where the chosen provider's key lives: Claude's item, or the hosted provider's own.
    private var chosenKeys: any KeyStore {
        service.map(hostedKeys) ?? keys
    }

    /// The model server on this Mac, which takes no key (M41.18).
    private func local() -> (any AIProvider)? {
        guard let host = settings.localServer.host(port: settings.localPort) else { return nil }
        return ChatCompletionsProvider(host: host, model: settings.localModel, keys: MemoryKeyStore(), transport: transport)
    }

    private func hosted(_ service: HostedService) -> (any AIProvider)? {
        guard let host = service.host else { return nil }
        return ChatCompletionsProvider(host: host, model: service.priced(settings.model(for: service)).model, keys: hostedKeys(service), transport: transport)
    }

    func provider() -> (any AIProvider)? {
        switch settings.aiChoice {
        case .off: nil
        case .onDevice: makeOnDevice()
        case .claude: makeClaude(keys, settings.claudeModel)
        case .openAI, .gemini, .openRouter: service.flatMap(hosted)
        case .local: local()
        }
    }

    /// What Settings says under the choice: what the provider needs, or that nothing leaves the Mac.
    func availabilitySentence() async -> String? {
        if settings.aiChoice == .local { return settings.localModel.isEmpty ? "Start \(settings.localServer.name), then choose a model." : "Stays on this Mac." }
        guard let provider = provider() else { return nil }
        if let reason = await provider.availability() {
            if reason == .noKey, let service { return "Add your \(service.name) API key to use \(service.name)." }
            return reason.sentence
        }
        return settings.aiChoice == .onDevice ? "Stays on this Mac." : nil
    }

    var hasKey: Bool { chosenKeys.read() != nil }

    /// The hosted provider's models for Settings: those `/models` lists that the dated table prices,
    /// or the table's own when there is no key or the route fails.
    func models() async -> [String] {
        if settings.aiChoice == .local { return await localModels() }
        guard let service else { return [] }
        let table = service.prices.map(\.model)
        guard let key = hostedKeys(service).read(), let request = service.modelsRequest(key: key),
              let response = try? await transport.send(request), response.status == 200 else { return table }
        var body = Data()
        do {
            for try await byte in response.body { body.append(byte) }
        } catch {
            return table
        }
        let listed = HostedService.models(in: body, priced: table)
        return listed.isEmpty ? table : listed
    }

    /// Every model the server on this Mac lists, since none costs anything, or none when it does not answer.
    private func localModels() async -> [String] {
        guard let host = settings.localServer.host(port: settings.localPort) else { return [] }
        var request = URLRequest(url: host.base.appendingPathComponent("models"))
        request.httpMethod = "GET"
        guard let response = try? await transport.send(request), response.status == 200 else { return [] }
        var body = Data()
        do {
            for try await byte in response.body { body.append(byte) }
        } catch {
            return []
        }
        return HostedService.ids(in: body)
    }

    func saveKey(_ key: String) throws {
        // A wrapped line or a web page can add a break or an invisible character, and one of those fails the whole key.
        let cleaned = String(String.UnicodeScalarView(key.unicodeScalars.filter { (33...126).contains($0.value) }))
        if !cleaned.isEmpty { try chosenKeys.write(cleaned) }
    }

    func removeKey() throws {
        try chosenKeys.delete()
    }
}
