import XCTest
@testable import Margin

/// Plays a recorded reply to the provider, so no test reaches the network.
final class StubResponse: URLProtocol, @unchecked Sendable {
    struct Reply {
        var status = 200
        var headers: [String: String] = [:]
        var body = ""
        var error: URLError?
    }

    nonisolated(unsafe) static var reply = Reply()
    nonisolated(unsafe) static var seen: [URLRequest] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        Self.seen.append(request)
        let reply = Self.reply
        if let error = reply.error {
            client?.urlProtocol(self, didFailWithError: error)
            return
        }
        guard let url = request.url, let response = HTTPURLResponse(url: url, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: reply.headers) else { return }
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(reply.body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

final class ClaudeProviderTests: XCTestCase {
    private let key = "sk-ant-planted-key-0123456789"
    private let request = AIRequest(instructions: "You edit prose.", context: [], task: "Fix the grammar.", text: "teh note")

    private let opening = """
    event: message_start
    data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],"model":"claude-opus-5-5","usage":{"input_tokens":120,"cache_read_input_tokens":40,"output_tokens":1}}}

    event: content_block_start
    data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}

    event: ping
    data: {"type":"ping"}

    event: content_block_delta
    data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"The "}}

    event: content_block_delta
    data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"note"}}


    """

    private func ending(_ stop: String) -> String {
        """
        event: content_block_stop
        data: {"type":"content_block_stop","index":0}

        event: message_delta
        data: {"type":"message_delta","delta":{"stop_reason":"\(stop)"},"usage":{"output_tokens":7}}

        event: message_stop
        data: {"type":"message_stop"}


        """
    }

    private var provider: ClaudeProvider {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubResponse.self]
        return ClaudeProvider(keys: MemoryKeyStore(key), session: URLSession(configuration: configuration))
    }

    private func events(_ reply: StubResponse.Reply) async throws -> [AIEvent] {
        StubResponse.reply = reply
        StubResponse.seen = []
        var seen: [AIEvent] = []
        for try await event in provider.stream(request) { seen.append(event) }
        return seen
    }

    private let usage = AIUsage(input: 120, output: 7, cacheRead: 40)

    func testAWholeReplyStreamsItsTextAndUsage() async throws {
        let seen = try await events(.init(body: opening + ending("end_turn")))
        XCTAssertEqual(seen, [.text("The "), .text("note"), .finished(.done, usage)])
    }

    func testThinkingNeverReachesTheProposal() async throws {
        let thinking = """
        event: content_block_delta
        data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Let me consider"}}


        """
        let seen = try await events(.init(body: thinking + opening + ending("end_turn")))
        XCTAssertEqual(seen.first, .text("The "))
    }

    func testAStreamCutMidwaySaysSoAndKeepsWhatArrived() async throws {
        let seen = try await events(.init(body: opening))
        XCTAssertEqual(seen, [.text("The "), .text("note"), .finished(.failed("The reply stopped partway."), nil)])
    }

    func testARefusalArrivesAsAStopReason() async throws {
        let seen = try await events(.init(body: opening + ending("refusal")))
        XCTAssertEqual(seen.last, .finished(.refused("Claude declined this text."), usage))
    }

    func testMaxTokensFinishesAsLength() async throws {
        let seen = try await events(.init(body: opening + ending("max_tokens")))
        XCTAssertEqual(seen.last, .finished(.length, usage))
    }

    func testAnErrorEventMidStreamEndsTheRun() async throws {
        let failure = """
        event: error
        data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}


        """
        let seen = try await events(.init(body: opening + failure))
        XCTAssertEqual(seen, [.text("The "), .text("note"), .finished(.failed("Claude is busy. Try again soon."), nil)])
    }

    /// A 403 is a good key without permission, so sending the user back to their key would mislead.
    func testA403SaysWhatTheKeyMayNotDo() async throws {
        let seen = try await events(.init(status: 403, body: #"{"type":"error","error":{"type":"permission_error","message":"Your key cannot use this model."}}"#))
        XCTAssertEqual(seen, [.finished(.failed("Claude refused this key: Your key cannot use this model."), nil)])
    }

    func testA401NamesTheKey() async throws {
        let seen = try await events(.init(status: 401, body: #"{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}"#))
        XCTAssertEqual(seen, [.finished(.failed("Claude did not accept this API key. Check it in Settings."), nil)])
    }

    func testA429SaysHowLongToWait() async throws {
        let seen = try await events(.init(status: 429, headers: ["retry-after": "30"], body: "{}"))
        XCTAssertEqual(seen, [.finished(.failed("Claude is rate limited. Try again in 30 seconds."), nil)])
    }

    func testA429WithNoRetryAfterStillReads() {
        XCTAssertEqual(ClaudeProvider.finish(status: 429, retryAfter: nil, message: nil), .failed("Claude is rate limited. Try again soon."))
    }

    func testA500SaysTryAgain() async throws {
        let seen = try await events(.init(status: 500, body: "{}"))
        XCTAssertEqual(seen, [.finished(.failed("Claude is having trouble. Try again soon."), nil)])
    }

    func testOtherStatuses() {
        XCTAssertEqual(ClaudeProvider.finish(status: 529, retryAfter: nil, message: nil), .failed("Claude is busy. Try again soon."))
        XCTAssertEqual(ClaudeProvider.finish(status: 402, retryAfter: nil, message: nil), .failed("Your Anthropic account needs attention."))
        XCTAssertEqual(ClaudeProvider.finish(status: 413, retryAfter: nil, message: nil), .failed("This text is too long to send."))
        XCTAssertEqual(ClaudeProvider.finish(status: 400, retryAfter: nil, message: "bad"), .failed("Claude refused the request: bad"))
    }

    func testOfflineSaysSo() async throws {
        let seen = try await events(.init(error: URLError(.notConnectedToInternet)))
        XCTAssertEqual(seen, [.finished(.failed(AIUnavailable.offline.sentence), nil)])
    }

    func testACancelledRunFinishesAsCancelled() {
        XCTAssertEqual(ClaudeProvider.finish(for: URLError(.cancelled)), .cancelled)
        XCTAssertEqual(ClaudeProvider.finish(for: CancellationError()), .cancelled)
    }

    func testNoKeyMeansUnavailable() async {
        let without = await ClaudeProvider(keys: MemoryKeyStore()).availability()
        XCTAssertEqual(without, .noKey)
        let with = await ClaudeProvider(keys: MemoryKeyStore(key)).availability()
        XCTAssertNil(with)
    }

    func testARunWithNoKeySaysSoAndSendsNothing() async throws {
        StubResponse.seen = []
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubResponse.self]
        var seen: [AIEvent] = []
        for try await event in ClaudeProvider(keys: MemoryKeyStore(), session: URLSession(configuration: configuration)).stream(request) { seen.append(event) }
        XCTAssertEqual(seen, [.finished(.failed(AIUnavailable.noKey.sentence), nil)])
        XCTAssertEqual(StubResponse.seen.count, 0)
    }

    func testTheRequestIsWhatTheAPIAsksFor() throws {
        let built = try ClaudeProvider.urlRequest(for: request, key: key, model: .opus)
        XCTAssertEqual(built.url?.absoluteString, "https://api.anthropic.com/v1/messages")
        XCTAssertEqual(built.httpMethod, "POST")
        XCTAssertEqual(built.value(forHTTPHeaderField: "x-api-key"), key)
        XCTAssertEqual(built.value(forHTTPHeaderField: "anthropic-version"), "2026-10-21")
        XCTAssertEqual(built.value(forHTTPHeaderField: "anthropic-beta"), "server-side-fallback-2026-07-01")
        XCTAssertEqual(built.value(forHTTPHeaderField: "content-type"), "application/json")
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(built.httpBody)) as? NSDictionary)
        XCTAssertEqual(body, [
            "model": "claude-opus-5-5", "max_tokens": 64000, "stream": true, "thinking": ["type": "adaptive"],
            "output_config": ["effort": "medium"], "fallbacks": "default",
            "system": [["type": "text", "text": "You edit prose.", "cache_control": ["type": "ephemeral"]]],
            "messages": [["role": "user", "content": [["type": "text", "text": "teh note\n\nFix the grammar."]]]],
        ] as NSDictionary)
    }

    func testTheModelPickerReachesTheBody() throws {
        let built = try ClaudeProvider.urlRequest(for: request, key: key, model: .haiku)
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(built.httpBody)) as? NSDictionary)
        XCTAssertEqual(body["model"] as? String, "claude-haiku-5-5")
    }

    func testTheBodyHasNoTemperature() throws {
        let built = try ClaudeProvider.urlRequest(for: request, key: key, model: .opus)
        let text = try XCTUnwrap(String(data: XCTUnwrap(built.httpBody), encoding: .utf8))
        XCTAssertFalse(text.contains("temperature"))
    }

    /// The key rides in one header and nowhere else: not the body, not a failure a user or a log could read.
    func testAPlantedKeyAppearsOnlyInTheHeader() async throws {
        let built = try ClaudeProvider.urlRequest(for: request, key: key, model: .opus)
        XCTAssertFalse(try XCTUnwrap(String(data: XCTUnwrap(built.httpBody), encoding: .utf8)).contains(key))
        XCTAssertFalse(built.url?.absoluteString.contains(key) ?? true)
        let echoed = try await events(.init(status: 400, body: #"{"type":"error","error":{"type":"invalid_request_error","message":"bad key \#(key)"}}"#))
        XCTAssertFalse(String(describing: echoed).contains(key), "a server message that echoes the key is cut from the failure")
    }

    func testTheRunSendsTheKeyToTheHost() async throws {
        _ = try await events(.init(body: opening + ending("end_turn")))
        XCTAssertEqual(StubResponse.seen.first?.value(forHTTPHeaderField: "x-api-key"), key)
        XCTAssertEqual(StubResponse.seen.first?.url?.host, "api.anthropic.com")
    }

    func testTheKeychainQueryNamesOneItem() {
        let query = KeychainStore.query()
        XCTAssertEqual(query[kSecClass as String] as? String, kSecClassGenericPassword as String)
        XCTAssertEqual(query[kSecAttrService as String] as? String, "com.tayler.margin.anthropic")
        XCTAssertEqual(query[kSecAttrAccount as String] as? String, "api-key")
    }

    func testTheMemoryStoreHoldsAKey() {
        let store = MemoryKeyStore()
        XCTAssertNil(store.read())
        store.write(key)
        XCTAssertEqual(store.read(), key)
        store.delete()
        XCTAssertNil(store.read())
    }
}

final class SSEParserTests: XCTestCase {
    private func parse(_ text: String) -> [SSEEvent] {
        var parser = SSEParser()
        var events = Array(text.utf8).compactMap { parser.feed($0) }
        if let last = parser.finish() { events.append(last) }
        return events
    }

    func testANamedEvent() {
        XCTAssertEqual(parse("event: ping\ndata: {}\n\n"), [SSEEvent(name: "ping", data: "{}")])
    }

    func testDataWithNoName() {
        XCTAssertEqual(parse("data: hello\n\n"), [SSEEvent(name: nil, data: "hello")])
    }

    func testTwoDataLinesJoinWithANewline() {
        XCTAssertEqual(parse("data: one\ndata: two\n\n"), [SSEEvent(name: nil, data: "one\ntwo")])
    }

    func testACommentAndABlankRunAreSkipped() {
        XCTAssertEqual(parse(": keep alive\n\n\n\ndata: x\n\n"), [SSEEvent(name: nil, data: "x")])
    }

    func testCarriageReturnsAreLineEnds() {
        XCTAssertEqual(parse("event: a\r\ndata: b\r\n\r\n"), [SSEEvent(name: "a", data: "b")])
    }

    func testNoSpaceAfterTheColonStillReads() {
        XCTAssertEqual(parse("data:tight\n\n"), [SSEEvent(name: nil, data: "tight")])
    }

    func testAMultibyteCharacterSplitAcrossBytesSurvives() {
        XCTAssertEqual(parse("data: café 📝\n\n"), [SSEEvent(name: nil, data: "café 📝")])
    }

    func testAnEventWithNoBlankLineAtTheEndStillArrives() {
        XCTAssertEqual(parse("data: last"), [SSEEvent(name: nil, data: "last")])
    }

    func testAPartialLineWithNoDataIsDropped() {
        XCTAssertEqual(parse("event: only"), [])
    }
}

/// The cache keys on the exact bytes the API renders, system first, up to the mark.
final class ClaudeCacheTests: XCTestCase {
    private let rules = [AIContextNote(title: "Project instructions", text: "Write for engineers.")]

    private func built(task: String = "Fix the grammar.", text: String = "the note", context: [AIContextNote]) throws -> Data {
        try XCTUnwrap(ClaudeProvider.urlRequest(for: AIRequest(instructions: "You edit prose.", context: context, task: task, text: text), key: "k", model: .opus).httpBody)
    }

    private func blocks(_ body: Data) throws -> [[String: Any]] {
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: body) as? [String: Any])
        let system = try XCTUnwrap(json["system"] as? [[String: Any]])
        let messages = try XCTUnwrap(json["messages"] as? [[String: Any]])
        return try system + XCTUnwrap(messages.first?["content"] as? [[String: Any]])
    }

    private func upToTheMark(_ body: Data) throws -> Data {
        let all = try blocks(body)
        let mark = try XCTUnwrap(all.firstIndex { $0["cache_control"] != nil })
        return try JSONSerialization.data(withJSONObject: Array(all[...mark]), options: .sortedKeys)
    }

    func testTwoTasksShareEveryByteUpToTheMark() throws {
        let first = try built(task: "Fix the grammar.", text: "one note", context: rules)
        let second = try built(task: "Make this shorter.", text: "another", context: rules)
        XCTAssertEqual(try upToTheMark(first), try upToTheMark(second))
        XCTAssertNotEqual(first, second)
    }

    func testChangedInstructionsChangeWhatIsCached() throws {
        let other = [AIContextNote(title: "Project instructions", text: "Write for lawyers.")]
        XCTAssertNotEqual(try upToTheMark(built(context: rules)), try upToTheMark(built(context: other)))
    }

    func testTheContextComesFirstAndTheTaskLast() throws {
        let texts = try blocks(built(context: rules)).map { $0["text"] as? String }
        XCTAssertEqual(texts, ["You edit prose.", "Project instructions:\nWrite for engineers.", "the note\n\nFix the grammar."])
    }

    func testTheMarkSitsOnTheLastThingThatStaysTheSame() throws {
        let marks = try blocks(built(context: rules)).map { $0["cache_control"] as? [String: String] }
        XCTAssertEqual(marks, [nil, ["type": "ephemeral"], nil])
    }

    func testEveryNoteGoesInTheCachedBlockInOrder() throws {
        let notes = rules + [AIContextNote(title: "Plan.md", text: "Ship in May.")]
        let texts = try blocks(built(context: notes)).map { $0["text"] as? String }
        XCTAssertEqual(texts[1], "Project instructions:\nWrite for engineers.\n\nPlan.md:\nShip in May.")
    }

    func testARequestHasOneMark() throws {
        for context in [rules, []] {
            let body = try XCTUnwrap(String(data: built(context: context), encoding: .utf8))
            XCTAssertEqual(body.components(separatedBy: "cache_control").count - 1, 1)
        }
    }

    func testAWriteToTheCacheCounts() {
        var reply = ClaudeReply()
        _ = reply.handle(SSEEvent(name: "message_start", data: #"{"type":"message_start","message":{"usage":{"input_tokens":12,"cache_creation_input_tokens":900,"cache_read_input_tokens":40,"output_tokens":1}}}"#))
        _ = reply.handle(SSEEvent(name: "message_delta", data: #"{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":7}}"#))
        XCTAssertEqual(reply.handle(SSEEvent(name: "message_stop", data: #"{"type":"message_stop"}"#)), [.finished(.done, AIUsage(input: 12, output: 7, cacheRead: 40, cacheWrite: 900))])
    }
}
