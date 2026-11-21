import Foundation

enum ClaudeModel: String, CaseIterable, Codable, Sendable {
    case opus = "claude-opus-5-5"
    case sonnet = "claude-sonnet-5-5"
    case haiku = "claude-haiku-5-5"
}

/// Turns the Messages API's stream into AIEvents. Thinking and other blocks never reach a proposal.
struct ClaudeReply {
    private var input = 0
    private var output = 0
    private var cacheRead = 0
    private var cacheWrite = 0
    private var stop: String?
    private var finished = false

    mutating func handle(_ event: SSEEvent) -> [AIEvent] {
        guard !finished, let json = (try? JSONSerialization.jsonObject(with: Data(event.data.utf8))) as? [String: Any] else { return [] }
        switch json["type"] as? String {
        case "message_start":
            let usage = (json["message"] as? [String: Any])?["usage"] as? [String: Any]
            input = usage?["input_tokens"] as? Int ?? 0
            cacheRead = usage?["cache_read_input_tokens"] as? Int ?? 0
            cacheWrite = usage?["cache_creation_input_tokens"] as? Int ?? 0
        case "content_block_delta":
            if let text = (json["delta"] as? [String: Any])?["text"] as? String { return [.text(text)] }
        case "message_delta":
            stop = (json["delta"] as? [String: Any])?["stop_reason"] as? String
            output = (json["usage"] as? [String: Any])?["output_tokens"] as? Int ?? output
        case "message_stop":
            finished = true
            return [.finished(finish, AIUsage(input: input, output: output, cacheRead: cacheRead, cacheWrite: cacheWrite))]
        case "error":
            finished = true
            return [.finished(Self.finish(forErrorType: (json["error"] as? [String: Any])?["type"] as? String), nil)]
        default:
            break
        }
        return []
    }

    /// A stream that ended with no message_stop was cut, and what arrived stays in the proposal.
    mutating func end() -> [AIEvent] {
        finished ? [] : [.finished(.failed("The reply stopped partway."), nil)]
    }

    private var finish: AIFinish {
        switch stop {
        case "max_tokens": .length
        case "refusal": .refused("Claude declined this text.")
        default: .done
        }
    }

    private static func finish(forErrorType type: String?) -> AIFinish {
        switch type {
        case "overloaded_error": ClaudeProvider.finish(status: 529, retryAfter: nil, message: nil)
        case "rate_limit_error": ClaudeProvider.finish(status: 429, retryAfter: nil, message: nil)
        case "api_error": ClaudeProvider.finish(status: 500, retryAfter: nil, message: nil)
        default: .failed("The reply stopped partway.")
        }
    }
}

/// Runs a request on Claude through the Messages API with the user's own key (SPEC "AI"). Swift has
/// no official SDK, so this posts over URLSession. The only network call in Margin outside App/Database.
struct ClaudeProvider: AIProvider {
    let keys: any KeyStore
    var model = ClaudeModel.opus
    var session = URLSession(configuration: .ephemeral)

    func availability() async -> AIUnavailable? {
        keys.read() == nil ? .noKey : nil
    }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        let (keys, model, session) = (keys, model, session)
        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    guard let key = keys.read() else { throw URLError(.userAuthenticationRequired) }
                    let (bytes, response) = try await session.bytes(for: Self.urlRequest(for: request, key: key, model: model))
                    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                    if status == 200 {
                        var parser = SSEParser()
                        var reply = ClaudeReply()
                        for try await byte in bytes {
                            guard let event = parser.feed(byte) else { continue }
                            reply.handle(event).forEach { continuation.yield($0) }
                        }
                        if let event = parser.finish() { reply.handle(event).forEach { continuation.yield($0) } }
                        reply.end().forEach { continuation.yield($0) }
                    } else {
                        var body = Data()
                        for try await byte in bytes { body.append(byte) }
                        let retryAfter = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "retry-after")
                        let finish = Self.finish(status: status, retryAfter: retryAfter, message: Self.message(in: body)?.replacingOccurrences(of: key, with: "your key"))
                        continuation.yield(.finished(finish, nil))
                    }
                } catch {
                    continuation.yield(.finished(Self.finish(for: error), nil))
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    static func urlRequest(for request: AIRequest, key: String, model: ClaudeModel) throws -> URLRequest {
        guard let url = URL(string: "https://api.anthropic.com/v1/messages") else { throw URLError(.badURL) }
        var built = URLRequest(url: url)
        built.httpMethod = "POST"
        built.setValue(key, forHTTPHeaderField: "x-api-key")
        built.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
        built.setValue("server-side-fallback-2026-07-01", forHTTPHeaderField: "anthropic-beta")
        built.setValue("application/json", forHTTPHeaderField: "content-type")
        built.httpBody = try JSONSerialization.data(withJSONObject: requestBody(for: request, model: request.model.flatMap(ClaudeModel.init(rawValue:)) ?? model))
        return built
    }

    /// What stays the same from run to run comes first, so a later run reads it from Claude's
    /// cache, and what changes follows the one mark. Anything that varies before the mark, such as
    /// a timestamp, ends every cache hit with no error.
    static func requestBody(for request: AIRequest, model: ClaudeModel) -> [String: Any] {
        let mark = ["type": "ephemeral"]
        var system: [String: Any] = ["type": "text", "text": request.instructions]
        var content: [[String: Any]] = []
        if request.context.isEmpty {
            system["cache_control"] = mark
        } else {
            let notes = request.context.map { "\($0.title):\n\($0.text)" }.joined(separator: "\n\n")
            content.append(["type": "text", "text": notes, "cache_control": mark])
        }
        // Claude's vision page puts an image before the text that asks about it.
        for image in request.images {
            content.append(["type": "image", "source": ["type": "base64", "media_type": image.mediaType, "data": image.data.base64EncodedString()]])
        }
        content.append(["type": "text", "text": [request.text, request.task].filter { !$0.isEmpty }.joined(separator: "\n\n")])
        var output: [String: Any] = ["effort": "medium"]
        if let format = request.format { output["format"] = ["type": "json_schema", "schema": format.schema] }
        return [
            "model": model.rawValue, "max_tokens": 64000, "stream": true, "thinking": ["type": "adaptive"],
            "output_config": output, "fallbacks": "default", "system": [system],
            "messages": request.history.map { ["role": $0.role.rawValue, "content": $0.text] } + [["role": "user", "content": content]],
        ]
    }

    private static func message(in body: Data) -> String? {
        guard let json = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] else { return nil }
        return (json["error"] as? [String: Any])?["message"] as? String
    }

    static func finish(status: Int, retryAfter: String?, message: String?) -> AIFinish {
        switch status {
        case 401: .failed("Claude did not accept this API key. Check it in Settings.")
        case 403: .failed("Claude refused this key: \(message ?? "it may not do this.")")
        case 402: .failed("Your Anthropic account needs attention.")
        case 413: .failed("This text is too long to send.")
        case 429: .failed(retryAfter.map { "Claude is rate limited. Try again in \($0) seconds." } ?? "Claude is rate limited. Try again soon.")
        case 529: .failed("Claude is busy. Try again soon.")
        case 500...: .failed("Claude is having trouble. Try again soon.")
        default: .failed("Claude refused the request: \(message ?? "status \(status)")")
        }
    }

    static func finish(for error: Error) -> AIFinish {
        if error is CancellationError { return .cancelled }
        guard let failure = error as? URLError else { return .failed(error.localizedDescription) }
        switch failure.code {
        case .cancelled: return .cancelled
        case .userAuthenticationRequired: return .failed(AIUnavailable.noKey.sentence)
        case .notConnectedToInternet, .networkConnectionLost, .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed, .timedOut:
            return .failed(AIUnavailable.offline.sentence)
        default: return .failed(failure.localizedDescription)
        }
    }
}
