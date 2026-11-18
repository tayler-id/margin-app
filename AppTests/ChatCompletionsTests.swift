import XCTest
@testable import Margin

/// Replays a status, a Retry-After and body bytes, and keeps the request it was sent.
final class ReplayTransport: ChatCompletionsTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var sent: [URLRequest] = []
    let status: Int
    let retryAfter: String?
    let body: String
    let failure: URLError?

    init(status: Int = 200, retryAfter: String? = nil, body: String = "", failure: URLError? = nil) {
        self.status = status
        self.retryAfter = retryAfter
        self.body = body
        self.failure = failure
    }

    var requests: [URLRequest] { lock.withLock { sent } }

    func send(_ request: URLRequest) async throws -> ChatCompletionsResponse {
        lock.withLock { sent.append(request) }
        if let failure { throw failure }
        let bytes = Array(body.utf8)
        let stream = AsyncThrowingStream<UInt8, Error> { continuation in
            for byte in bytes { continuation.yield(byte) }
            continuation.finish()
        }
        return ChatCompletionsResponse(status: status, retryAfter: retryAfter, body: stream)
    }
}

struct FixedKey: KeyStore {
    let key: String?
    func read() -> String? { key }
    func write(_ key: String) throws {}
    func delete() throws {}
}

final class ChatCompletionsTests: XCTestCase {
    private let openAI = ChatCompletionsHost(name: "OpenAI", base: URL(string: "https://api.openai.com/v1")!, local: false)
    private let gemini = ChatCompletionsHost(name: "Gemini", base: URL(string: "https://generativelanguage.googleapis.com/v1beta/openai/")!, local: false)
    private let openRouter = ChatCompletionsHost(name: "OpenRouter", base: URL(string: "https://openrouter.ai/api/v1")!, local: false)
    private let ollama = ChatCompletionsHost(name: "Ollama", base: URL(string: "http://localhost:11434/v1")!, local: true)

    private let request = AIRequest(
        instructions: "Rewrite the text.",
        context: [AIContextNote(title: ".margin/ai.md", text: "Write in British English.")],
        task: "Make it shorter.",
        text: "The harbour is forty metres wide.",
        format: nil
    )

    private func events(_ host: ChatCompletionsHost, model: String = "gpt-5.2", key: String? = "sk-test-123", _ transport: ReplayTransport, _ request: AIRequest? = nil) async throws -> [AIEvent] {
        let provider = ChatCompletionsProvider(host: host, model: model, keys: FixedKey(key: key), transport: transport)
        var found: [AIEvent] = []
        for try await event in provider.stream(request ?? self.request) { found.append(event) }
        return found
    }

    private func body(of request: URLRequest) throws -> NSDictionary {
        try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? NSDictionary)
    }

    // MARK: The request

    func testTheRequestGoesToChatCompletionsWithTheKeyAsABearer() async throws {
        let transport = ReplayTransport(body: "data: [DONE]\n\n")
        _ = try await events(openAI, transport)
        let sent = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(sent.url?.absoluteString, "https://api.openai.com/v1/chat/completions")
        XCTAssertEqual(sent.httpMethod, "POST")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Authorization"), "Bearer sk-test-123")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Content-Type"), "application/json")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Accept"), "text/event-stream")
    }

    func testABaseThatEndsInASlashKeepsOneSlash() async throws {
        let transport = ReplayTransport(body: "data: [DONE]\n\n")
        _ = try await events(gemini, model: "gemini-3-flash", transport)
        XCTAssertEqual(transport.requests.first?.url?.absoluteString, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions")
    }

    func testTheBodyHoldsTheInstructionsThenTheContextTextAndTask() async throws {
        let transport = ReplayTransport(body: "data: [DONE]\n\n")
        _ = try await events(openAI, transport)
        let expected: NSDictionary = [
            "model": "gpt-5.2",
            "stream": true,
            "stream_options": ["include_usage": true],
            "messages": [
                ["role": "system", "content": "Rewrite the text."],
                ["role": "user", "content": ".margin/ai.md:\nWrite in British English.\n\nThe harbour is forty metres wide.\n\nMake it shorter."],
            ],
        ]
        XCTAssertEqual(try body(of: XCTUnwrap(transport.requests.first)), expected)
    }

    func testAListingCommandAsksForItsJSONSchema() async throws {
        var listing = request
        listing.context = []
        listing.format = .checks
        let transport = ReplayTransport(body: "data: [DONE]\n\n")
        _ = try await events(openAI, transport, listing)
        let sent = try body(of: XCTUnwrap(transport.requests.first))
        let format = try XCTUnwrap(sent["response_format"] as? NSDictionary)
        XCTAssertEqual(format["type"] as? String, "json_schema")
        let schema = try XCTUnwrap(format["json_schema"] as? NSDictionary)
        XCTAssertEqual(schema["name"] as? String, "checks")
        XCTAssertEqual(schema["strict"] as? Bool, true)
        XCTAssertEqual(schema["schema"] as? NSDictionary, AIFormat.checks.schema as NSDictionary)
        XCTAssertEqual((sent["messages"] as? [NSDictionary])?.last?["content"] as? String, "The harbour is forty metres wide.\n\nMake it shorter.")
    }

    func testALocalHostSendsNoKey() async throws {
        let transport = ReplayTransport(body: "data: [DONE]\n\n")
        _ = try await events(ollama, model: "llama3.2", key: nil, transport)
        XCTAssertNil(transport.requests.first?.value(forHTTPHeaderField: "Authorization"))
        XCTAssertEqual(transport.requests.first?.url?.absoluteString, "http://localhost:11434/v1/chat/completions")
    }

    func testAHostThatNeedsAKeyAndHasNoneSendsNothing() async throws {
        let transport = ReplayTransport(body: "data: [DONE]\n\n")
        let found = try await events(openAI, key: nil, transport)
        XCTAssertEqual(found, [.finished(.failed("Add your OpenAI API key in Settings to use OpenAI."), nil)])
        XCTAssertEqual(transport.requests.count, 0)
        let provider = ChatCompletionsProvider(host: openAI, model: "gpt-5.2", keys: FixedKey(key: nil), transport: transport)
        let missing = await provider.availability()
        XCTAssertEqual(missing, .noKey)
        let local = ChatCompletionsProvider(host: ollama, model: "llama3.2", keys: FixedKey(key: nil), transport: transport)
        let ready = await local.availability()
        XCTAssertNil(ready)
    }

    // MARK: Streams in each provider's shape. docs/evidence/M41.14.log names the page each shape is from.

    /// OpenAI: a role delta, content deltas, a finish chunk, then usage on a chunk whose choices are empty, before [DONE].
    func testAnOpenAIStream() async throws {
        let body = """
        data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-5.2","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}],"usage":null}

        data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-5.2","choices":[{"index":0,"delta":{"content":"The harbour"},"finish_reason":null}],"usage":null}

        data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-5.2","choices":[{"index":0,"delta":{"content":" is 40 m wide."},"finish_reason":null}],"usage":null}

        data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-5.2","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":null}

        data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"gpt-5.2","choices":[],"usage":{"prompt_tokens":31,"completion_tokens":9,"total_tokens":40,"prompt_tokens_details":{"cached_tokens":16}}}

        data: [DONE]


        """
        let found = try await events(openAI, ReplayTransport(body: body))
        XCTAssertEqual(found, [.text("The harbour"), .text(" is 40 m wide."), .finished(.done, AIUsage(input: 31, output: 9, cacheRead: 16))])
    }

    /// Gemini's page shows no raw stream, so this is OpenAI's shape with the finish and usage on one chunk and CRLF line ends, which the parser must take too.
    func testAGeminiStream() async throws {
        let body = "data: {\"choices\":[{\"delta\":{\"content\":\"The harbour\",\"role\":\"assistant\"},\"index\":0}],\"created\":1,\"model\":\"gemini-3-flash\",\"object\":\"chat.completion.chunk\"}\r\n\r\n"
            + "data: {\"choices\":[{\"delta\":{\"content\":\" is 40 m wide.\",\"role\":\"assistant\"},\"finish_reason\":\"stop\",\"index\":0}],\"created\":1,\"model\":\"gemini-3-flash\",\"object\":\"chat.completion.chunk\",\"usage\":{\"completion_tokens\":9,\"prompt_tokens\":31,\"total_tokens\":40}}\r\n\r\n"
            + "data: [DONE]\r\n\r\n"
        let found = try await events(gemini, model: "gemini-3-flash", ReplayTransport(body: body))
        XCTAssertEqual(found, [.text("The harbour"), .text(" is 40 m wide."), .finished(.done, AIUsage(input: 31, output: 9, cacheRead: 0))])
    }

    /// OpenRouter: keep-alive comments, then an extra chunk before [DONE] that repeats the finish reason and carries the usage.
    func testAnOpenRouterStream() async throws {
        let body = """
        : OPENROUTER PROCESSING

        : OPENROUTER PROCESSING

        data: {"id":"gen-1","provider":"Anthropic","model":"anthropic/claude-sonnet-5.5","object":"chat.completion.chunk","created":1,"choices":[{"index":0,"delta":{"role":"assistant","content":"The harbour is 40 m wide."},"finish_reason":null,"native_finish_reason":null}]}

        data: {"id":"gen-1","provider":"Anthropic","model":"anthropic/claude-sonnet-5.5","object":"chat.completion.chunk","created":1,"choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":"stop","native_finish_reason":"end_turn"}]}

        data: {"id":"gen-1","provider":"Anthropic","model":"anthropic/claude-sonnet-5.5","object":"chat.completion.chunk","created":1,"choices":[{"index":0,"delta":{},"finish_reason":"stop","native_finish_reason":"end_turn"}],"usage":{"prompt_tokens":31,"completion_tokens":9,"total_tokens":40,"prompt_tokens_details":{"cached_tokens":0}}}

        data: [DONE]


        """
        let found = try await events(openRouter, model: "anthropic/claude-sonnet-5.5", ReplayTransport(body: body))
        XCTAssertEqual(found, [.text("The harbour is 40 m wide."), .finished(.done, AIUsage(input: 31, output: 9, cacheRead: 0))])
    }

    /// A host that sends no usage still finishes, with none.
    func testAStreamWithNoUsageFinishesWithNone() async throws {
        let body = """
        data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"llama3.2","system_fingerprint":"fp_ollama","choices":[{"index":0,"delta":{"role":"assistant","content":"The harbour is 40 m wide."},"finish_reason":null}]}

        data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"llama3.2","system_fingerprint":"fp_ollama","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":"stop"}]}

        data: [DONE]


        """
        let found = try await events(ollama, model: "llama3.2", key: nil, ReplayTransport(body: body))
        XCTAssertEqual(found, [.text("The harbour is 40 m wide."), .finished(.done, nil)])
    }

    func testTheFinishReasonSaysWhyItStopped() async throws {
        func ending(_ reason: String) -> String {
            "data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"Half\"},\"finish_reason\":\"\(reason)\"}]}\n\ndata: [DONE]\n\n"
        }
        let length = try await events(openAI, ReplayTransport(body: ending("length")))
        XCTAssertEqual(length, [.text("Half"), .finished(.length, nil)])
        let filtered = try await events(openAI, ReplayTransport(body: ending("content_filter")))
        XCTAssertEqual(filtered, [.text("Half"), .finished(.refused("OpenAI declined this text."), nil)])
    }

    /// OpenRouter sends an error as the last chunk once the status is already 200, and the stream ends there with no [DONE].
    func testAnErrorInTheStreamEndsTheRunWithItsMessage() async throws {
        let body = """
        data: {"id":"gen-1","object":"chat.completion.chunk","created":1,"model":"anthropic/claude-sonnet-5.5","choices":[{"index":0,"delta":{"content":"The har"},"finish_reason":null}]}

        data: {"id":"gen-1","object":"chat.completion.chunk","created":1,"model":"anthropic/claude-sonnet-5.5","provider":"Anthropic","error":{"code":502,"message":"Provider disconnected unexpectedly"},"choices":[{"index":0,"delta":{"content":""},"finish_reason":"error"}]}


        """
        let found = try await events(openRouter, ReplayTransport(body: body))
        XCTAssertEqual(found, [.text("The har"), .finished(.failed("OpenRouter stopped partway: Provider disconnected unexpectedly"), nil)])
    }

    func testAStreamCutBeforeItsEndSaysSo() async throws {
        let body = "data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"The har\"},\"finish_reason\":null}]}\n\n"
        let found = try await events(openAI, ReplayTransport(body: body))
        XCTAssertEqual(found, [.text("The har"), .finished(.failed("The reply stopped partway."), nil)])
    }

    // MARK: HTTP errors become sentences

    func testAKeyTheHostRefusesIsNamedButNeverRepeated() async throws {
        let body = #"{"error":{"message":"Incorrect API key provided: sk-test-123. You can find your API key at the dashboard.","type":"invalid_request_error","code":"invalid_api_key"}}"#
        let found = try await events(openAI, ReplayTransport(status: 401, body: body))
        XCTAssertEqual(found, [.finished(.failed("OpenAI did not accept this API key. Check it in Settings."), nil)])
        let forbidden = try await events(openAI, ReplayTransport(status: 403, body: body))
        XCTAssertEqual(forbidden, [.finished(.failed("OpenAI refused this key: Incorrect API key provided: your key. You can find your API key at the dashboard."), nil)])
    }

    func testEachStatusSaysWhatToDo() async throws {
        let rate = try await events(openAI, ReplayTransport(status: 429, retryAfter: "20", body: "{}"))
        XCTAssertEqual(rate, [.finished(.failed("OpenAI is rate limited. Try again in 20 seconds."), nil)])
        let busy = try await events(openAI, ReplayTransport(status: 503, body: "{}"))
        XCTAssertEqual(busy, [.finished(.failed("OpenAI is having trouble. Try again soon."), nil)])
        let credit = try await events(openRouter, ReplayTransport(status: 402, body: #"{"error":{"code":402,"message":"Insufficient credits"}}"#))
        XCTAssertEqual(credit, [.finished(.failed("Your OpenRouter account needs credit."), nil)])
        let model = try await events(ollama, model: "llama9", key: nil, ReplayTransport(status: 404, body: #"{"error":{"message":"model \"llama9\" not found, try pulling it first","type":"api_error"}}"#))
        XCTAssertEqual(model, [.finished(.failed("Ollama has no model named llama9."), nil)])
    }

    /// No page documents a list, but a body that is one still gives its message rather than a status number.
    func testAnErrorBodyInAListGivesItsMessage() async throws {
        let body = #"[{"error":{"code":400,"message":"Invalid JSON payload received.","status":"INVALID_ARGUMENT"}}]"#
        let found = try await events(gemini, ReplayTransport(status: 400, body: body))
        XCTAssertEqual(found, [.finished(.failed("Gemini refused the request: Invalid JSON payload received."), nil)])
    }

    func testAHostThatCannotBeReachedSaysWhere() async throws {
        let local = try await events(ollama, model: "llama3.2", key: nil, ReplayTransport(failure: URLError(.cannotConnectToHost)))
        XCTAssertEqual(local, [.finished(.failed("Margin could not reach Ollama at http://localhost:11434/v1. Check that it is running."), nil)])
        let remote = try await events(openAI, ReplayTransport(failure: URLError(.notConnectedToInternet)))
        XCTAssertEqual(remote, [.finished(.failed("OpenAI needs an internet connection."), nil)])
        let cancelled = try await events(openAI, ReplayTransport(failure: URLError(.cancelled)))
        XCTAssertEqual(cancelled, [.finished(.cancelled, nil)])
    }
}
