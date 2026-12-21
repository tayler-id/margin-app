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
    /// Web searches (M41.20): a search's query as its pieces arrive, by block, then by its tool id.
    private var pending: [Int: (id: String, json: String)] = [:]
    private var queries: [String: String] = [:]
    private var webSearches = 0
    /// A tool call's input as its pieces arrive, by block (M41.21).
    private var calls: [Int: (id: String, name: String, json: String)] = [:]

    mutating func handle(_ event: SSEEvent) -> [AIEvent] {
        guard !finished, let json = (try? JSONSerialization.jsonObject(with: Data(event.data.utf8))) as? [String: Any] else { return [] }
        switch json["type"] as? String {
        case "message_start":
            let usage = (json["message"] as? [String: Any])?["usage"] as? [String: Any]
            input = usage?["input_tokens"] as? Int ?? 0
            cacheRead = usage?["cache_read_input_tokens"] as? Int ?? 0
            cacheWrite = usage?["cache_creation_input_tokens"] as? Int ?? 0
        case "content_block_start":
            return start(json["content_block"] as? [String: Any] ?? [:], at: json["index"] as? Int ?? -1)
        case "content_block_delta":
            let delta = json["delta"] as? [String: Any] ?? [:]
            if let text = delta["text"] as? String { return [.text(text)] }
            if let piece = delta["partial_json"] as? String, let index = json["index"] as? Int {
                pending[index]?.json += piece
                calls[index]?.json += piece
            }
            if let citation = delta["citation"] as? [String: Any], citation["type"] as? String == "web_search_result_location", let url = citation["url"] as? String {
                return [.cited(AIPage(title: citation["title"] as? String ?? url, url: url))]
            }
        case "content_block_stop":
            if let index = json["index"] as? Int, let search = pending.removeValue(forKey: index) {
                let input = (try? JSONSerialization.jsonObject(with: Data(search.json.utf8))) as? [String: Any]
                queries[search.id] = input?["query"] as? String ?? ""
            }
            if let index = json["index"] as? Int, let call = calls.removeValue(forKey: index) {
                return [.toolUse(AIToolUse(id: call.id, name: call.name, input: call.json.isEmpty ? "{}" : call.json))]
            }
        case "message_delta":
            stop = (json["delta"] as? [String: Any])?["stop_reason"] as? String
            let usage = json["usage"] as? [String: Any]
            output = usage?["output_tokens"] as? Int ?? output
            // The count is the turn's so far, so the last one stands.
            webSearches = (usage?["server_tool_use"] as? [String: Any])?["web_search_requests"] as? Int ?? webSearches
        case "message_stop":
            finished = true
            return [.finished(finish, AIUsage(input: input, output: output, cacheRead: cacheRead, cacheWrite: cacheWrite, webSearches: webSearches))]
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
        // M41.F10: a turn Claude paused, such as at its server tools' limit, is not a finished answer.
        case "pause_turn": .failed("Claude paused this answer partway. Ask again to carry on.")
        default: .done
        }
    }

    /// A search's query arrives whole in its start or in pieces after it, and its results whole.
    private mutating func start(_ block: [String: Any], at index: Int) -> [AIEvent] {
        switch block["type"] as? String {
        case "server_tool_use" where block["name"] as? String == "web_search":
            guard let id = block["id"] as? String else { return [] }
            if let query = (block["input"] as? [String: Any])?["query"] as? String, !query.isEmpty {
                queries[id] = query
            } else {
                pending[index] = (id, "")
            }
            return []
        case "tool_use":
            guard let id = block["id"] as? String, let name = block["name"] as? String else { return [] }
            let given = (block["input"] as? [String: Any]).flatMap { $0.isEmpty ? nil : try? JSONSerialization.data(withJSONObject: $0) }.flatMap { String(data: $0, encoding: .utf8) }
            calls[index] = (id, name, given ?? "")
            return []
        case "web_search_tool_result":
            let query = (block["tool_use_id"] as? String).flatMap { queries[$0] } ?? ""
            if let results = block["content"] as? [[String: Any]] {
                let pages = results.compactMap { result in (result["url"] as? String).map { AIPage(title: result["title"] as? String ?? $0, url: $0) } }
                return [.searched(AISearch(query: query, pages: pages))]
            }
            let code = (block["content"] as? [String: Any])?["error_code"] as? String
            return [.searched(AISearch(query: query, pages: [], problem: Self.searchProblem(code)))]
        default:
            return []
        }
    }

    /// Why a web search came back empty, in the user's words (M41.20).
    static func searchProblem(_ code: String?) -> String {
        switch code {
        case "max_uses_exceeded": "Claude made the five searches a turn allows."
        case "too_many_requests": "The web search was rate limited. Try again soon."
        case "query_too_long": "The search was too long to run."
        default: "The web search was not available."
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
        // M41.21: each round of tool calls goes back as the model's calls, then their results.
        let rounds: [[String: Any]] = request.exchanges.flatMap { exchange -> [[String: Any]] in
            let said: [[String: Any]] = exchange.text.isEmpty ? [] : [["type": "text", "text": exchange.text]]
            let uses: [[String: Any]] = exchange.uses.map { use in
                ["type": "tool_use", "id": use.id, "name": use.name, "input": (try? JSONSerialization.jsonObject(with: Data(use.input.utf8))) as? [String: Any] ?? [:]]
            }
            let results: [[String: Any]] = exchange.results.map { ["type": "tool_result", "tool_use_id": $0.id, "content": $0.text, "is_error": $0.isError] }
            return [["role": "assistant", "content": said + uses], ["role": "user", "content": results]]
        }
        var body: [String: Any] = [
            "model": model.rawValue, "max_tokens": 64000, "stream": true,
            "output_config": output, "fallbacks": "default", "system": [system],
            "messages": request.history.map { ["role": $0.role.rawValue, "content": $0.text] } + [["role": "user", "content": content]] + rounds,
        ]
        // A turn that calls the user's tools sends no thinking, so no thinking block has to go back with its calls.
        if request.tools.isEmpty { body["thinking"] = ["type": "adaptive"] }
        var tools: [[String: Any]] = []
        // M41.20: at most five searches a turn. Haiku keeps the version without dynamic filtering.
        if request.webSearch { tools.append(["type": model == .haiku ? "web_search_20250305" : "web_search_20260209", "name": "web_search", "max_uses": 5]) }
        tools += request.tools.map { tool in
            ["name": tool.name, "description": tool.description, "input_schema": (try? JSONSerialization.jsonObject(with: Data(tool.schema.utf8))) as? [String: Any] ?? ["type": "object"]]
        }
        if !tools.isEmpty { body["tools"] = tools }
        return body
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
