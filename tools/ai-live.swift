import Foundation

/// One real call to each provider, for make ai-live. It reads keys only from ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY and OPENROUTER_API_KEY,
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

    /// Two calls that share a context past the 512-token minimum, so the second reads it from
    /// the cache. A prefix that shifts between runs fails here with no other sign.
    static func checkCache(_ provider: some AIProvider) async throws {
        let context = [AIContextNote(title: "Project instructions", text: String(repeating: "Write short plain sentences for engineers. ", count: 200))]
        var reads = 0
        for task in ["Fix the spelling.", "Fix the grammar."] {
            var finished: AIEvent?
            let call = AIRequest(instructions: request.instructions, context: context, task: task, text: request.text)
            for try await event in provider.stream(call) {
                if case .text = event { continue }
                finished = event
            }
            guard case .finished(.done, let usage?)? = finished else {
                print("Claude cache: FAILED, \(String(describing: finished))")
                exit(1)
            }
            print("Claude cache: \(usage.input) in, \(usage.cacheWrite) written, \(usage.cacheRead) read")
            reads = usage.cacheRead
        }
        guard reads > 0 else {
            print("Claude cache: FAILED, cache_read_input_tokens was 0 on the second call")
            exit(1)
        }
    }

    /// M41.20: one turn that may search the web, which must search, cite and count its searches.
    static func checkSearch(_ provider: some AIProvider) async throws {
        var request = AIRequest(instructions: "Answer in one sentence, citing the page you used.", context: [], task: "Search the web for the population of Reykjavik.", text: "")
        request.webSearch = true
        var searches: [AISearch] = []
        var cited = 0
        var finished: AIEvent?
        for try await event in provider.stream(request) {
            switch event {
            case .searched(let search): searches.append(search)
            case .cited: cited += 1
            case .toolUse: continue
            case .text: continue
            case .finished: finished = event
            }
        }
        guard case .finished(.done, let usage?)? = finished, let first = searches.first, usage.webSearches > 0 else {
            print("Claude web search: FAILED, \(searches.count) searches, \(String(describing: finished))")
            exit(1)
        }
        print("Claude web search: ok, \(usage.webSearches) searches, \(cited) citations, first query \(first.query), \(first.pages.count) pages")
    }

    /// A real structured reply, since a schema a model refuses shows up nowhere else.
    static func checkFindings(_ name: String, _ provider: some AIProvider) async throws {
        try await checkStructured("\(name) findings", provider, .findings, key: "findings", task: "Find claims that need evidence in this draft. Quote the exact words.")
        try await checkStructured("\(name) checks", provider, .checks, key: "checks", task: "Check this draft against: - Names a date. Mark it pass, fail or cannotTell.")
    }

    static func checkStructured(_ name: String, _ provider: some AIProvider, _ format: AIFormat, key: String, task: String) async throws {
        if await provider.availability() != nil { return }
        var call = AIRequest(instructions: request.instructions, context: [], task: task, text: "Our app is the fastest on the market and everyone loves it.")
        call.format = format
        var reply = ""
        var finished: AIEvent?
        for try await event in provider.stream(call) {
            if case .text(let text) = event { reply += text } else { finished = event }
        }
        let parsed = (try? JSONSerialization.jsonObject(with: Data(reply.utf8))) as? [String: Any]
        guard case .finished(.done, _)? = finished, parsed?[key] is [Any] else {
            print("\(name): FAILED, \(String(describing: finished)), \(reply.prefix(200))")
            exit(1)
        }
        print("\(name): ok, \(reply.prefix(240))")
    }

    static func main() async throws {
        _ = try await check("on this Mac", OnDeviceProvider(backend: .system))
        try await checkFindings("on this Mac", OnDeviceProvider(backend: .system))
        if let key = ProcessInfo.processInfo.environment["ANTHROPIC_API_KEY"] {
            let claude = ClaudeProvider(keys: MemoryKeyStore(key))
            _ = try await check("Claude", claude)
            try await checkCache(claude)
            try await checkFindings("Claude", claude)
            try await checkSearch(claude)
        } else {
            print("Claude: skipped, no ANTHROPIC_API_KEY, and this call spends money")
        }
        // M41.15 and M41.16: each hosted provider's default model through the Chat Completions client,
        // with its key from the environment only.
        for (service, variable) in [(HostedService.openAI, "OPENAI_API_KEY"), (.gemini, "GEMINI_API_KEY"), (.openRouter, "OPENROUTER_API_KEY")] {
            guard let key = ProcessInfo.processInfo.environment[variable], let host = service.host else {
                print("\(service.name): skipped, no \(variable), and this call spends money")
                continue
            }
            let provider = ChatCompletionsProvider(host: host, model: service.defaultModel, keys: MemoryKeyStore(key), transport: URLSessionTransport())
            _ = try await check(service.name, provider)
            try await checkFindings(service.name, provider)
        }
        // M41.18: the first model a server on this Mac lists, at its default port, when one answers.
        for server in LocalServer.allCases {
            guard let host = server.host(port: server.defaultPort) else { continue }
            var request = URLRequest(url: host.base.appendingPathComponent("models"))
            request.timeoutInterval = 2
            guard let response = try? await URLSessionTransport().send(request), response.status == 200 else {
                print("\(server.name): skipped, nothing answers at \(host.base.absoluteString)")
                continue
            }
            var body = Data()
            for try await byte in response.body { body.append(byte) }
            guard let model = HostedService.ids(in: body).first else {
                print("\(server.name): skipped, it lists no model")
                continue
            }
            _ = try await check("\(server.name) \(model)", ChatCompletionsProvider(host: host, model: model, keys: MemoryKeyStore(), transport: URLSessionTransport()))
        }
    }
}
