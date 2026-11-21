import XCTest
@testable import Margin

/// M41.15: OpenAI through the Chat Completions client, its key in a Keychain item of its own, its
/// models from `/models`, and its dated prices on the page and in the log.
@MainActor
final class HostedProvidersTests: XCTestCase {
    private let storage = MemorySettings()
    private let table = ["gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna"]

    /// Keeps each request and answers each with one recorded body.
    private final class Recorder: ChatCompletionsTransport, @unchecked Sendable {
        let status: Int
        let body: [UInt8]
        private(set) var seen: [URLRequest] = []

        init(status: Int = 200, body: String) {
            self.status = status
            self.body = Array(body.utf8)
        }

        func send(_ request: URLRequest) async throws -> ChatCompletionsResponse {
            seen.append(request)
            let bytes = body
            return ChatCompletionsResponse(status: status, retryAfter: nil, body: AsyncThrowingStream { continuation in
                for byte in bytes { continuation.yield(byte) }
                continuation.finish()
            })
        }
    }

    private func openAISettings(model: String? = nil) -> AppSettings {
        let settings = AppSettings(defaults: storage)
        settings.aiChoice = .openAI
        if let model { settings.setModel(model, for: .openAI) }
        return settings
    }

    func testTheChoiceIsKeptAndRunsOpenAIWithItsOwnKey() async throws {
        let settings = openAISettings()
        XCTAssertEqual(AppSettings(defaults: storage).aiChoice, .openAI)
        XCTAssertEqual(settings.model(for: .openAI), "gpt-6.2-astra")
        let claudeKeys = MemoryKeyStore("sk-ant-claude")
        let openAIKeys = MemoryKeyStore()
        let transport = Recorder(body: "data: {\"choices\":[{\"delta\":{\"content\":\"Fixed.\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
        let ai = AIController(settings: settings, keys: claudeKeys, hostedKeys: { _ in openAIKeys }, transport: transport)
        XCTAssertFalse(ai.hasKey)
        let unkeyed = await ai.availabilitySentence()
        XCTAssertEqual(unkeyed, "Add your OpenAI API key to use OpenAI.")
        try ai.saveKey(" sk-openai-key\n")
        XCTAssertEqual(openAIKeys.read(), "sk-openai-key")
        XCTAssertEqual(claudeKeys.read(), "sk-ant-claude")
        XCTAssertTrue(ai.hasKey)
        let provider = try XCTUnwrap(ai.provider())
        var text = ""
        for try await event in provider.stream(AIRequest(instructions: "i", context: [], task: "t", text: "x")) {
            if case .text(let piece) = event { text += piece }
        }
        XCTAssertEqual(text, "Fixed.")
        let request = try XCTUnwrap(transport.seen.first)
        XCTAssertEqual(request.url?.absoluteString, "https://api.openai.com/v1/chat/completions")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer sk-openai-key")
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: request.httpBody ?? Data()) as? [String: Any])
        XCTAssertEqual(body["model"] as? String, "gpt-6.2-astra")
        try ai.removeKey()
        XCTAssertNil(openAIKeys.read())
        XCTAssertEqual(claudeKeys.read(), "sk-ant-claude")
    }

    /// A saved model the dated table no longer holds runs as the default, so its estimate is never a guess.
    func testAModelOutsideTheTableRunsAsTheDefault() async throws {
        let transport = Recorder(body: "data: [DONE]\n\n")
        let ai = AIController(settings: openAISettings(model: "gpt-4o"), keys: MemoryKeyStore(), hostedKeys: { _ in MemoryKeyStore("k") }, transport: transport)
        let provider = try XCTUnwrap(ai.provider())
        for try await _ in provider.stream(AIRequest(instructions: "i", context: [], task: "t", text: "x")) {}
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: transport.seen.first?.httpBody ?? Data()) as? [String: Any])
        XCTAssertEqual(body["model"] as? String, "gpt-6.2-astra")
    }

    func testTheKeyHasAKeychainItemOfItsOwn() {
        let query = KeychainStore.query(service: HostedService.openAI.keychainService)
        XCTAssertEqual(query[kSecClass as String] as? String, kSecClassGenericPassword as String)
        XCTAssertEqual(query[kSecAttrService as String] as? String, "com.tayler.margin.openai")
        XCTAssertEqual(query[kSecAttrAccount as String] as? String, "api-key")
        XCTAssertEqual(KeychainStore.query()[kSecAttrService as String] as? String, "com.tayler.margin.anthropic")
        XCTAssertEqual(KeychainStore(service: "com.tayler.margin.openai").service, "com.tayler.margin.openai")
    }

    /// Settings lists the models `/models` names that the dated price table holds, so each has a price.
    func testTheModelsComeFromTheModelsRoute() async throws {
        let listed = #"{"object":"list","data":[{"id":"gpt-6-luna","object":"model","created":1,"owned_by":"openai"},{"id":"text-embedding-3-large","object":"model","created":1,"owned_by":"openai"},{"id":"gpt-6.2-astra","object":"model","created":1,"owned_by":"openai"},{"id":"gpt-6.2-sol","object":"model","created":1,"owned_by":"openai"}]}"#
        let transport = Recorder(body: listed)
        let ai = AIController(settings: openAISettings(), keys: MemoryKeyStore(), hostedKeys: { _ in MemoryKeyStore("sk-openai-key") }, transport: transport)
        let models = await ai.models()
        XCTAssertEqual(models, ["gpt-6.2-astra", "gpt-6.2-sol", "gpt-6-luna"])
        let request = try XCTUnwrap(transport.seen.first)
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertEqual(request.url?.absoluteString, "https://api.openai.com/v1/models")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer sk-openai-key")
        // With no key nothing is asked, and a refused route leaves the table's own models.
        let unkeyed = Recorder(body: listed)
        let withoutKey = await AIController(settings: openAISettings(), keys: MemoryKeyStore(), hostedKeys: { _ in MemoryKeyStore() }, transport: unkeyed).models()
        XCTAssertEqual(withoutKey, table)
        XCTAssertEqual(unkeyed.seen.count, 0)
        let refused = await AIController(settings: openAISettings(), keys: MemoryKeyStore(), hostedKeys: { _ in MemoryKeyStore("k") }, transport: Recorder(status: 401, body: "{}")).models()
        XCTAssertEqual(refused, table)
    }

    func testThePageHearsOpenAIsNameModelAndDatedPrices() {
        XCTAssertEqual(
            SetAI.state(choice: .openAI, model: .opus, hostedModel: "gpt-6.2-sol"),
            SetAI(enabled: true, claude: AIClaudeState(model: "gpt-6.2-sol", rates: AIRates(input: 2, output: 10, cacheRead: 0.1), pricesDate: "2026-11-21", promptBytes: AICommand.promptBytes, provider: "OpenAI"))
        )
        XCTAssertEqual(SetAI.state(choice: .openAI, model: .opus, hostedModel: "gpt-4o").claude?.model, "gpt-6.2-astra")
        XCTAssertEqual(SetAI.state(choice: .openAI, model: .opus, hostedModel: "gpt-4o").claude?.rates, AIRates(input: 8, output: 40, cacheRead: 0.4))
        XCTAssertEqual(SetAI.state(choice: .openAI, model: .opus, hostedModel: "gpt-6-luna").claude?.rates, AIRates(input: 0.1, output: 0.5, cacheRead: 0.01))
        XCTAssertNil(SetAI.state(choice: .claude, model: .opus).claude?.provider)
    }

    // M41.16: Gemini through Google's OpenAI-compatible base, with its own key, models and prices.
    func testGeminiRunsThroughItsOwnBaseAndKey() async throws {
        let settings = AppSettings(defaults: storage)
        settings.aiChoice = .gemini
        XCTAssertEqual(settings.model(for: .gemini), "gemini-4-hydrogen")
        let geminiKeys = MemoryKeyStore()
        let openAIKeys = MemoryKeyStore("sk-openai-key")
        let transport = Recorder(body: "data: {\"choices\":[{\"delta\":{\"content\":\"Fixed.\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
        let ai = AIController(settings: settings, keys: MemoryKeyStore(), hostedKeys: { $0 == .gemini ? geminiKeys : openAIKeys }, transport: transport)
        let unkeyed = await ai.availabilitySentence()
        XCTAssertEqual(unkeyed, "Add your Gemini API key to use Gemini.")
        try ai.saveKey("gemini-key")
        XCTAssertEqual(geminiKeys.read(), "gemini-key")
        XCTAssertEqual(openAIKeys.read(), "sk-openai-key")
        let provider = try XCTUnwrap(ai.provider())
        for try await _ in provider.stream(AIRequest(instructions: "i", context: [], task: "t", text: "x")) {}
        let request = try XCTUnwrap(transport.seen.first)
        XCTAssertEqual(request.url?.absoluteString, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer gemini-key")
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: request.httpBody ?? Data()) as? [String: Any])
        XCTAssertEqual(body["model"] as? String, "gemini-4-hydrogen")
        XCTAssertEqual(KeychainStore.query(service: HostedService.gemini.keychainService)[kSecAttrService as String] as? String, "com.tayler.margin.gemini")
    }

    /// Google's page shows no `/models` reply, so an id may come as `models/gemini-…` or bare.
    func testGeminisModelsMayCarryAModelsPrefix() async throws {
        let listed = #"{"object":"list","data":[{"id":"models/gemini-3.5-flash-lite","object":"model"},{"id":"models/embedding-001","object":"model"},{"id":"gemini-4-hydrogen","object":"model"}]}"#
        let transport = Recorder(body: listed)
        let settings = AppSettings(defaults: storage)
        settings.aiChoice = .gemini
        let models = await AIController(settings: settings, keys: MemoryKeyStore(), hostedKeys: { _ in MemoryKeyStore("gemini-key") }, transport: transport).models()
        XCTAssertEqual(models, ["gemini-4-hydrogen", "gemini-3.5-flash-lite"])
        XCTAssertEqual(transport.seen.first?.url?.absoluteString, "https://generativelanguage.googleapis.com/v1beta/openai/models")
    }

    /// Gemini's cache costs nothing to write, so a context counts at the input rate.
    func testThePageHearsGeminisPrices() {
        XCTAssertEqual(
            SetAI.state(choice: .gemini, model: .opus, hostedModel: "gemini-4-neon"),
            SetAI(enabled: true, claude: AIClaudeState(model: "gemini-4-neon", rates: AIRates(input: 3, output: 15, cacheRead: 0.15, cacheWrite: 3), pricesDate: "2026-11-21", promptBytes: AICommand.promptBytes, provider: "Gemini"))
        )
        XCTAssertEqual(SetAI.state(choice: .gemini, model: .opus, hostedModel: "gemini-4-carbon").claude?.rates, AIRates(input: 4, output: 20, cacheRead: 0.2, cacheWrite: 4))
        XCTAssertEqual(SetAI.state(choice: .gemini, model: .opus, hostedModel: "gpt-6.2-astra").claude?.model, "gemini-4-hydrogen")
    }

    // M41.17: OpenRouter, with its own key, no attribution headers, and its list prices plus its fee.
    func testOpenRouterRunsWithItsOwnKeyAndNoAttribution() async throws {
        let settings = AppSettings(defaults: storage)
        settings.aiChoice = .openRouter
        XCTAssertEqual(settings.model(for: .openRouter), "anthropic/claude-sonnet-5.5")
        let routerKeys = MemoryKeyStore()
        let transport = Recorder(body: ": OPENROUTER PROCESSING\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"Fixed.\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
        let ai = AIController(settings: settings, keys: MemoryKeyStore(), hostedKeys: { $0 == .openRouter ? routerKeys : MemoryKeyStore("other") }, transport: transport)
        let unkeyed = await ai.availabilitySentence()
        XCTAssertEqual(unkeyed, "Add your OpenRouter API key to use OpenRouter.")
        try ai.saveKey("sk-or-key")
        XCTAssertEqual(routerKeys.read(), "sk-or-key")
        let provider = try XCTUnwrap(ai.provider())
        var text = ""
        for try await event in provider.stream(AIRequest(instructions: "i", context: [], task: "t", text: "x")) {
            if case .text(let piece) = event { text += piece }
        }
        XCTAssertEqual(text, "Fixed.")
        let request = try XCTUnwrap(transport.seen.first)
        XCTAssertEqual(request.url?.absoluteString, "https://openrouter.ai/api/v1/chat/completions")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer sk-or-key")
        XCTAssertNil(request.value(forHTTPHeaderField: "HTTP-Referer"))
        XCTAssertNil(request.value(forHTTPHeaderField: "X-OpenRouter-Title"))
        XCTAssertNil(request.value(forHTTPHeaderField: "X-Title"))
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: request.httpBody ?? Data()) as? [String: Any])
        XCTAssertEqual(body["model"] as? String, "anthropic/claude-sonnet-5.5")
        XCTAssertEqual(KeychainStore.query(service: HostedService.openRouter.keychainService)[kSecAttrService as String] as? String, "com.tayler.margin.openrouter")
        let listed = #"{"data":[{"id":"openai/gpt-6.2-astra"},{"id":"openrouter/auto"},{"id":"anthropic/claude-sonnet-5.5"}]}"#
        let models = await AIController(settings: settings, keys: MemoryKeyStore(), hostedKeys: { _ in MemoryKeyStore("sk-or-key") }, transport: Recorder(body: listed)).models()
        XCTAssertEqual(models, ["anthropic/claude-sonnet-5.5", "openai/gpt-6.2-astra"])
    }

    func testThePageHearsOpenRoutersPricesWithItsFee() {
        XCTAssertEqual(
            SetAI.state(choice: .openRouter, model: .opus, hostedModel: "anthropic/claude-opus-5.5"),
            SetAI(enabled: true, claude: AIClaudeState(model: "anthropic/claude-opus-5.5", rates: AIRates(input: 4.22, output: 21.1, cacheRead: 4.22, cacheWrite: 5.275), pricesDate: "2026-11-21", promptBytes: AICommand.promptBytes, provider: "OpenRouter"))
        )
        XCTAssertEqual(SetAI.state(choice: .openRouter, model: .opus, hostedModel: "openrouter/auto").claude?.model, "anthropic/claude-sonnet-5.5")
    }

    // M41.18: a model server on this Mac, on its own port, with no key.
    func testLocalRunsOnThisMacWithNoKeyOnItsPort() async throws {
        let settings = AppSettings(defaults: storage)
        settings.aiChoice = .local
        XCTAssertEqual(settings.localServer, .ollama)
        XCTAssertEqual(settings.localPort, 11434)
        let transport = Recorder(body: "data: {\"choices\":[{\"delta\":{\"content\":\"Fixed.\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
        let ai = AIController(settings: settings, keys: MemoryKeyStore("sk-ant-claude"), hostedKeys: { _ in MemoryKeyStore("other") }, transport: transport)
        let unchosen = await ai.availabilitySentence()
        XCTAssertEqual(unchosen, "Start Ollama, then choose a model.")
        settings.localModel = "llama4:8b"
        let chosen = await ai.availabilitySentence()
        XCTAssertEqual(chosen, "Stays on this Mac.")
        // The log names a local model at no cost.
        XCTAssertEqual(settings.runModel?.model, "llama4:8b")
        XCTAssertEqual(settings.runModel?.rates, AIRates(input: 0, output: 0, cacheRead: 0, cacheWrite: 0))
        var text = ""
        for try await event in try XCTUnwrap(ai.provider()).stream(AIRequest(instructions: "i", context: [], task: "t", text: "x")) {
            if case .text(let piece) = event { text += piece }
        }
        XCTAssertEqual(text, "Fixed.")
        let request = try XCTUnwrap(transport.seen.first)
        XCTAssertEqual(request.url?.absoluteString, "http://localhost:11434/v1/chat/completions")
        XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: request.httpBody ?? Data()) as? [String: Any])
        XCTAssertEqual(body["model"] as? String, "llama4:8b")
        settings.localPort = 11500
        for try await _ in try XCTUnwrap(ai.provider()).stream(AIRequest(instructions: "i", context: [], task: "t", text: "x")) {}
        XCTAssertEqual(transport.seen.last?.url?.absoluteString, "http://localhost:11500/v1/chat/completions")
    }

    /// LM Studio has its own port, which a server change takes until the user sets another.
    func testLMStudioTakesItsOwnPort() async throws {
        let settings = AppSettings(defaults: storage)
        settings.aiChoice = .local
        settings.localPort = 11500
        settings.localServer = .lmStudio
        XCTAssertEqual(settings.localPort, 1234)
        settings.localModel = "qwen3-4b"
        let transport = Recorder(body: "data: [DONE]\n\n")
        let ai = AIController(settings: settings, keys: MemoryKeyStore(), transport: transport)
        let unchosen = await ai.availabilitySentence()
        XCTAssertEqual(unchosen, "Stays on this Mac.")
        for try await _ in try XCTUnwrap(ai.provider()).stream(AIRequest(instructions: "i", context: [], task: "t", text: "x")) {}
        XCTAssertEqual(transport.seen.first?.url?.absoluteString, "http://localhost:1234/v1/chat/completions")
    }

    /// The server's own `/v1/models`, every one, since a local model costs nothing; none when it does not answer.
    func testLocalModelsComeFromTheServer() async throws {
        let settings = AppSettings(defaults: storage)
        settings.aiChoice = .local
        let transport = Recorder(body: #"{"object":"list","data":[{"id":"llama4:8b","object":"model"},{"id":"qwen3:4b","object":"model"}]}"#)
        let models = await AIController(settings: settings, keys: MemoryKeyStore(), transport: transport).models()
        XCTAssertEqual(models, ["llama4:8b", "qwen3:4b"])
        XCTAssertEqual(transport.seen.first?.url?.absoluteString, "http://localhost:11434/v1/models")
        XCTAssertNil(transport.seen.first?.value(forHTTPHeaderField: "Authorization"))
        let silent = await AIController(settings: settings, keys: MemoryKeyStore(), transport: Recorder(status: 500, body: "")).models()
        XCTAssertEqual(silent, [])
    }

    /// The page hears AI is on with no price, so each run says it stays on this Mac.
    func testThePageHearsLocalAsStayingOnThisMac() {
        XCTAssertEqual(SetAI.state(choice: .local, model: .opus), SetAI(enabled: true))
    }

    func testTheLogNamesOpenAIsModelAndCost() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("HostedProvidersTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = folder.appendingPathComponent("ai-log.jsonl")
        let provider = FakeProvider(events: [.text("x"), .finished(.done, AIUsage(input: 1_000_000, output: 100_000, cacheRead: 0))])
        let ai = AIRunner(provider: { provider }, send: { _ in }, describe: { ("openAI", nil) }, hosted: { (model: "gpt-6.2-sol", rates: AIRates(input: 2, output: 10, cacheRead: 0.1)) }, log: AILog(file: file))
        await ai.run(AIRun(run: 1, command: "ai.fixGrammar", scope: .selection, text: "teh"))
        let line = try XCTUnwrap(String(contentsOf: file, encoding: .utf8).split(separator: "\n").last)
        let entry = try JSONDecoder().decode(AILogEntry.self, from: Data(line.utf8))
        XCTAssertEqual(entry.provider, "openAI")
        XCTAssertEqual(entry.model, "gpt-6.2-sol")
        XCTAssertEqual(entry.cost, 3)
    }
}
