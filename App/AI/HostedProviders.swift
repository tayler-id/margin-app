import Foundation

/// The hosted providers the owner allowed for D37, each reached through the Chat Completions client,
/// with its key in a Keychain item of its own (M41.15). Only this file and ClaudeProvider.swift
/// name a host, and tools/lint-network.mjs holds this file to the hosts it lists.
enum HostedService: String, CaseIterable, Sendable {
    case openAI, gemini, openRouter

    var name: String {
        switch self {
        case .openAI: "OpenAI"
        case .gemini: "Gemini"
        case .openRouter: "OpenRouter"
        }
    }

    var host: ChatCompletionsHost? {
        switch self {
        case .openAI: URL(string: "https://api.openai.com/v1").map { ChatCompletionsHost(name: name, base: $0, local: false) }
        case .gemini: URL(string: "https://generativelanguage.googleapis.com/v1beta/openai").map { ChatCompletionsHost(name: name, base: $0, local: false) }
        case .openRouter: URL(string: "https://openrouter.ai/api/v1").map { ChatCompletionsHost(name: name, base: $0, local: false) }
        }
    }

    var keychainService: String {
        switch self {
        case .openAI: "com.tayler.margin.openai"
        case .gemini: "com.tayler.margin.gemini"
        case .openRouter: "com.tayler.margin.openrouter"
        }
    }

    /// The model its own docs say to start with.
    var defaultModel: String {
        switch self {
        case .openAI: "gpt-6.2-astra"
        case .gemini: "gemini-4-hydrogen"
        // OpenRouter names no default. Margin's prompts and structured replies are tested against Claude.
        case .openRouter: "anthropic/claude-sonnet-5.5"
        }
    }

    /// The ids a `/models` reply lists, in its order. Gemini's may come as `models/gemini-…`, which its
    /// chat route does not take, so the prefix goes.
    static func ids(in body: Data) -> [String] {
        let json = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        let ids = ((json?["data"] as? [[String: Any]]) ?? []).compactMap { $0["id"] as? String }
        return ids.map { $0.hasPrefix("models/") ? String($0.dropFirst("models/".count)) : $0 }
    }

    /// The models `/models` names, kept to the ones in `priced` and in its order, so each has a price.
    static func models(in body: Data, priced: [String]) -> [String] {
        let listed = Set(ids(in: body))
        return priced.filter { listed.contains($0) }
    }

    /// The `/models` request, with the key as Chat Completions sends it.
    func modelsRequest(key: String) -> URLRequest? {
        guard let host else { return nil }
        var request = URLRequest(url: host.base.appendingPathComponent("models"))
        request.httpMethod = "GET"
        request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        return request
    }
}

extension AIChoice {
    /// The hosted provider this choice runs, if it runs one through the Chat Completions client.
    var hosted: HostedService? {
        switch self {
        case .openAI: .openAI
        case .gemini: .gemini
        case .openRouter: .openRouter
        case .off, .onDevice, .claude, .local: nil
        }
    }
}

/// A model server on this Mac that answers Chat Completions (M41.18), on a port the user can change.
enum LocalServer: String, CaseIterable, Sendable {
    case ollama, lmStudio

    var name: String {
        switch self {
        case .ollama: "Ollama"
        case .lmStudio: "LM Studio"
        }
    }

    var defaultPort: Int {
        switch self {
        case .ollama: 11434
        case .lmStudio: 1234
        }
    }

    func host(port: Int) -> ChatCompletionsHost? {
        URL(string: "http://localhost:\(port)/v1").map { ChatCompletionsHost(name: name, base: $0, local: true) }
    }
}

/// Reaches a hosted provider over URLSession, with no cache and no cookies, as Claude's provider does.
struct URLSessionTransport: ChatCompletionsTransport {
    var session = URLSession(configuration: .ephemeral)

    func send(_ request: URLRequest) async throws -> ChatCompletionsResponse {
        let (bytes, response) = try await session.bytes(for: request)
        let http = response as? HTTPURLResponse
        let (body, continuation) = AsyncThrowingStream<UInt8, Error>.makeStream()
        let task = Task {
            do {
                for try await byte in bytes { continuation.yield(byte) }
                continuation.finish()
            } catch {
                continuation.finish(throwing: error)
            }
        }
        continuation.onTermination = { _ in task.cancel() }
        return ChatCompletionsResponse(status: http?.statusCode ?? 0, retryAfter: http?.value(forHTTPHeaderField: "Retry-After"), body: body)
    }
}
