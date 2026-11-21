import Foundation

/// The hosted providers the owner allowed for D37, each reached through the Chat Completions client,
/// with its key in a Keychain item of its own (M41.15). Only this file and ClaudeProvider.swift
/// name a host, and tools/lint-network.mjs holds this file to the hosts it lists.
enum HostedService: String, CaseIterable, Sendable {
    case openAI

    var name: String {
        switch self {
        case .openAI: "OpenAI"
        }
    }

    var host: ChatCompletionsHost? {
        switch self {
        case .openAI: URL(string: "https://api.openai.com/v1").map { ChatCompletionsHost(name: name, base: $0, local: false) }
        }
    }

    var keychainService: String {
        switch self {
        case .openAI: "com.tayler.margin.openai"
        }
    }

    /// The model its own docs say to start with.
    var defaultModel: String {
        switch self {
        case .openAI: "gpt-6.2-astra"
        }
    }

    /// The models `/models` names, kept to the ones in `priced` and in its order, so each has a price.
    static func models(in body: Data, priced: [String]) -> [String] {
        let json = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        let listed = Set(((json?["data"] as? [[String: Any]]) ?? []).compactMap { $0["id"] as? String })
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
