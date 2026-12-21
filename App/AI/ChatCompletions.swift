import Foundation

/// One host that answers OpenAI's Chat Completions API (M41.14, D37): its name for sentences, the
/// base its routes hang from, and whether it runs on this Mac and so takes no key. No host is
/// written here, since each joins the network rule only when the owner allows it.
struct ChatCompletionsHost: Sendable, Equatable {
    let name: String
    let base: URL
    let local: Bool
}

/// What a transport hands back: the status, the Retry-After header, and the body as it arrives.
struct ChatCompletionsResponse: Sendable {
    let status: Int
    let retryAfter: String?
    let body: AsyncThrowingStream<UInt8, Error>
}

/// Sends one request. Tests replay recorded bytes, and a host the owner allows gets one that reaches it.
protocol ChatCompletionsTransport: Sendable {
    func send(_ request: URLRequest) async throws -> ChatCompletionsResponse
}

/// Turns a Chat Completions stream into AIEvents. Usage can come on the finish chunk, on a chunk
/// with no choices before `[DONE]`, or not at all, and a host that hit an error after its 200 sends
/// the error as the last chunk.
struct ChatCompletionsReply {
    let name: String
    private var usage: AIUsage?
    private var stop: String?
    private var finished = false
    /// The calls a round asks for, by their place in the reply, each built from its pieces (M50.9).
    private var calls: [Int: (id: String, name: String, arguments: String)] = [:]

    init(name: String) {
        self.name = name
    }

    mutating func handle(_ event: SSEEvent) -> [AIEvent] {
        guard !finished else { return [] }
        if event.data == "[DONE]" {
            finished = true
            let uses = calls.keys.sorted().compactMap { calls[$0] }.map { AIEvent.toolUse(AIToolUse(id: $0.id, name: $0.name, input: $0.arguments)) }
            return uses + [.finished(finish, usage)]
        }
        guard let json = (try? JSONSerialization.jsonObject(with: Data(event.data.utf8))) as? [String: Any] else { return [] }
        if let error = json["error"] as? [String: Any] {
            finished = true
            return [.finished(.failed("\(name) stopped partway: \(error["message"] as? String ?? "an error with no message")"), nil)]
        }
        if let counts = json["usage"] as? [String: Any] {
            let cached = (counts["prompt_tokens_details"] as? [String: Any])?["cached_tokens"] as? Int ?? 0
            usage = AIUsage(input: counts["prompt_tokens"] as? Int ?? 0, output: counts["completion_tokens"] as? Int ?? 0, cacheRead: cached)
        }
        guard let choice = (json["choices"] as? [[String: Any]])?.first else { return [] }
        if let reason = choice["finish_reason"] as? String { stop = reason }
        let delta = choice["delta"] as? [String: Any]
        for piece in delta?["tool_calls"] as? [[String: Any]] ?? [] {
            let at = piece["index"] as? Int ?? 0
            var call = calls[at] ?? ("", "", "")
            if let id = piece["id"] as? String { call.id = id }
            let function = piece["function"] as? [String: Any]
            if let name = function?["name"] as? String { call.name += name }
            if let arguments = function?["arguments"] as? String { call.arguments += arguments }
            calls[at] = call
        }
        guard let text = delta?["content"] as? String, !text.isEmpty else { return [] }
        return [.text(text)]
    }

    /// A stream that ended before `[DONE]` was cut, and what arrived stays in the proposal.
    mutating func end() -> [AIEvent] {
        finished ? [] : [.finished(.failed("The reply stopped partway."), nil)]
    }

    private var finish: AIFinish {
        switch stop {
        case "length": .length
        case "content_filter": .refused("\(name) declined this text.")
        default: .done
        }
    }
}

/// Runs a request on any Chat Completions host through one transport (SPEC "More providers").
struct ChatCompletionsProvider: AIProvider {
    let host: ChatCompletionsHost
    let model: String
    let keys: any KeyStore
    let transport: any ChatCompletionsTransport

    func availability() async -> AIUnavailable? {
        if host.local { return model.isEmpty ? .noModel : nil }
        return keys.read() != nil ? nil : .noKey
    }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        let (host, model, keys, transport) = (host, model, keys, transport)
        return AsyncThrowingStream { continuation in
            let task = Task {
                let key = keys.read()
                do {
                    if !host.local, key == nil {
                        continuation.yield(.finished(.failed("Add your \(host.name) API key in Settings to use \(host.name)."), nil))
                        continuation.finish()
                        return
                    }
                    let response = try await transport.send(Self.urlRequest(for: request, host: host, model: model, key: key))
                    if response.status == 200 {
                        var parser = SSEParser()
                        var reply = ChatCompletionsReply(name: host.name)
                        for try await byte in response.body {
                            guard let event = parser.feed(byte) else { continue }
                            reply.handle(event).forEach { continuation.yield($0) }
                        }
                        if let event = parser.finish() { reply.handle(event).forEach { continuation.yield($0) } }
                        reply.end().forEach { continuation.yield($0) }
                    } else {
                        var body = Data()
                        for try await byte in response.body { body.append(byte) }
                        var message = Self.message(in: body)
                        if let key { message = message?.replacingOccurrences(of: key, with: "your key") }
                        continuation.yield(.finished(Self.finish(status: response.status, retryAfter: response.retryAfter, message: message, host: host, model: model), nil))
                    }
                } catch {
                    continuation.yield(.finished(Self.finish(for: error, host: host), nil))
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    static func urlRequest(for request: AIRequest, host: ChatCompletionsHost, model: String, key: String?) throws -> URLRequest {
        var built = URLRequest(url: host.base.appendingPathComponent("chat/completions"))
        built.httpMethod = "POST"
        if let key, !host.local { built.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
        built.setValue("application/json", forHTTPHeaderField: "Content-Type")
        built.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        built.httpBody = try JSONSerialization.data(withJSONObject: requestBody(for: request, model: model))
        return built
    }

    /// The instructions go as the system message, a chat's earlier turns after it, and the context
    /// notes, the text and the task as one user message, in the order Claude's request puts them.
    static func requestBody(for request: AIRequest, model: String) -> [String: Any] {
        let notes = request.context.map { "\($0.title):\n\($0.text)\n\n" }.joined()
        let asked = [request.text, request.task].filter { !$0.isEmpty }.joined(separator: "\n\n")
        let earlier = request.history.map { ["role": $0.role.rawValue, "content": $0.text] }
        // M50.9: each round of tool calls goes back as the assistant's calls, then one message a result.
        let rounds: [[String: Any]] = request.exchanges.flatMap { exchange -> [[String: Any]] in
            let calls: [[String: Any]] = exchange.uses.map { ["id": $0.id, "type": "function", "function": ["name": $0.name, "arguments": $0.input]] }
            let said: Any = exchange.text.isEmpty ? NSNull() : exchange.text
            return [["role": "assistant", "content": said, "tool_calls": calls]] + exchange.results.map { ["role": "tool", "tool_call_id": $0.id, "content": $0.text] }
        }
        var body: [String: Any] = [
            "model": request.model ?? model, "stream": true, "stream_options": ["include_usage": true],
            "messages": [["role": "system", "content": request.instructions]] + earlier + [["role": "user", "content": notes + asked]] + rounds,
        ]
        if !request.tools.isEmpty {
            body["tools"] = request.tools.map { tool -> [String: Any] in
                let schema = (try? JSONSerialization.jsonObject(with: Data(tool.schema.utf8))) ?? ["type": "object"]
                return ["type": "function", "function": ["name": tool.name, "description": tool.description, "parameters": schema]]
            }
        }
        if let format = request.format {
            body["response_format"] = ["type": "json_schema", "json_schema": ["name": format == .checks ? "checks" : "findings", "strict": true, "schema": format.schema]]
        }
        return body
    }

    /// The error's own words, from `{"error": {"message": …}}`, `{"error": "…"}` or a list of either.
    private static func message(in body: Data) -> String? {
        let json = try? JSONSerialization.jsonObject(with: body)
        let object = (json as? [String: Any]) ?? (json as? [[String: Any]])?.first
        if let error = object?["error"] as? [String: Any] { return error["message"] as? String }
        return object?["error"] as? String
    }

    static func finish(status: Int, retryAfter: String?, message: String?, host: ChatCompletionsHost, model: String) -> AIFinish {
        let name = host.name
        switch status {
        case 401: return .failed("\(name) did not accept this API key. Check it in Settings.")
        case 402: return .failed("Your \(name) account needs credit.")
        case 403: return .failed("\(name) refused this key: \(message ?? "it may not do this.")")
        case 404: return .failed("\(name) has no model named \(model).")
        case 413: return .failed("This text is too long to send.")
        case 429: return .failed(retryAfter.map { "\(name) is rate limited. Try again in \($0) seconds." } ?? "\(name) is rate limited. Try again soon.")
        case 500...: return .failed("\(name) is having trouble. Try again soon.")
        default: return .failed("\(name) refused the request: \(message ?? "status \(status)")")
        }
    }

    static func finish(for error: Error, host: ChatCompletionsHost) -> AIFinish {
        if error is CancellationError { return .cancelled }
        guard let failure = error as? URLError else { return .failed(error.localizedDescription) }
        switch failure.code {
        case .cancelled:
            return .cancelled
        case .notConnectedToInternet, .networkConnectionLost, .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed, .timedOut:
            return .failed(host.local ? "Margin could not reach \(host.name) at \(host.base.absoluteString). Check that it is running." : "\(host.name) needs an internet connection.")
        default:
            return .failed(failure.localizedDescription)
        }
    }
}
