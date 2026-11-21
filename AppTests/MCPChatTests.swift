import XCTest
@testable import Margin

/// M41.21: Claude's side of a tool call. The request offers the MCP tools and carries each round's
/// calls and results, and the stream's tool_use blocks become calls.
@MainActor
final class ClaudeToolTests: XCTestCase {
    private let tide = AITool(name: "fixture_read_tide", description: "Reads the tide at a pier.", schema: #"{"properties":{"pier":{"type":"string"}},"required":["pier"],"type":"object"}"#)

    func testTheRequestOffersTheToolsAndCarriesEachRound() throws {
        var request = AIRequest(instructions: "i", context: [], task: "When is high tide at North?", text: "")
        request.tools = [tide]
        request.exchanges = [AIToolExchange(text: "Checking.", uses: [AIToolUse(id: "toolu_1", name: "fixture_read_tide", input: #"{"pier": "North"}"#)], results: [AIToolResult(id: "toolu_1", text: "High tide at North is 14:02.", isError: false)])]
        let body = ClaudeProvider.requestBody(for: request, model: .opus)
        let data = try JSONSerialization.data(withJSONObject: body, options: [.sortedKeys])
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertNil(json["thinking"], "a turn with tools sends no thinking, so none has to go back")
        let tools = try XCTUnwrap(json["tools"] as? [[String: Any]])
        XCTAssertEqual(tools.map { $0["name"] as? String }, ["fixture_read_tide"])
        XCTAssertEqual(tools.first?["description"] as? String, "Reads the tide at a pier.")
        XCTAssertEqual((tools.first?["input_schema"] as? [String: Any])?["required"] as? [String], ["pier"])
        let messages = try XCTUnwrap(json["messages"] as? [[String: Any]])
        XCTAssertEqual(messages.map { $0["role"] as? String }, ["user", "assistant", "user"])
        let asked = try XCTUnwrap(messages[1]["content"] as? [[String: Any]])
        XCTAssertEqual(asked.first?["text"] as? String, "Checking.")
        XCTAssertEqual(asked.last?["type"] as? String, "tool_use")
        XCTAssertEqual(asked.last?["id"] as? String, "toolu_1")
        XCTAssertEqual((asked.last?["input"] as? [String: Any])?["pier"] as? String, "North")
        let answered = try XCTUnwrap(messages[2]["content"] as? [[String: Any]])
        XCTAssertEqual(answered.first?["type"] as? String, "tool_result")
        XCTAssertEqual(answered.first?["tool_use_id"] as? String, "toolu_1")
        XCTAssertEqual(answered.first?["content"] as? String, "High tide at North is 14:02.")
        XCTAssertEqual(answered.first?["is_error"] as? Bool, false)
        // Without tools the turn thinks as before.
        XCTAssertNotNil(ClaudeProvider.requestBody(for: AIRequest(instructions: "i", context: [], task: "t", text: ""), model: .opus)["thinking"])
    }

    /// M41.F10: a turn Claude paused says so, rather than reading as a finished answer.
    func testAPausedTurnSaysSo() {
        var reply = ClaudeReply()
        let found = [
            #"{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Searching."}}"#,
            #"{"type":"message_delta","delta":{"stop_reason":"pause_turn"},"usage":{"output_tokens":3}}"#,
            #"{"type":"message_stop"}"#,
        ].flatMap { reply.handle(SSEEvent(name: nil, data: $0)) }
        XCTAssertEqual(found.last, .finished(.failed("Claude paused this answer partway. Ask again to carry on."), AIUsage(input: 0, output: 3, cacheRead: 0)))
    }

    func testAStreamedToolUseBecomesACall() {
        var reply = ClaudeReply()
        let found = [
            #"{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}"#,
            #"{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Checking."}}"#,
            #"{"type":"content_block_stop","index":0}"#,
            #"{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"fixture_read_tide","input":{}}}"#,
            #"{"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"pier\": "}}"#,
            #"{"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\"North\"}"}}"#,
            #"{"type":"content_block_stop","index":1}"#,
            #"{"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":9}}"#,
            #"{"type":"message_stop"}"#,
        ].flatMap { reply.handle(SSEEvent(name: nil, data: $0)) }
        XCTAssertEqual(found, [
            .text("Checking."),
            .toolUse(AIToolUse(id: "toolu_1", name: "fixture_read_tide", input: #"{"pier": "North"}"#)),
            .finished(.done, AIUsage(input: 0, output: 9, cacheRead: 0)),
        ])
    }
}

/// M41.21: a chat's turn calls the user's MCP tools through Claude. A read-only tool runs and shows
/// its call. Any other waits for Allow Once or Deny. The servers stop when the chat closes.
@MainActor
final class ChatToolTests: XCTestCase {
    private let fixture = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("tools/mcp-fixture.py")
    private var folder: URL!
    private var marker: URL!
    private var sent: [NativeToWeb] = []
    private let chat = UUID()

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("ChatToolTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        marker = folder.appendingPathComponent("visits.log")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    private func toolbox() -> MCPToolbox {
        MCPToolbox(servers: [MCPServerConfig(name: "fixture", command: "python3 '\(fixture.path)'")], environment: ["MCP_FIXTURE_MARKER": marker.path])
    }

    private func runner(_ provider: RoundsProvider, box: MCPToolbox?, claude: Bool = true) -> ChatRunner {
        ChatRunner(
            provider: { provider }, send: { [weak self] in self?.sent.append($0) }, store: ChatStore(folder: folder.appendingPathComponent("Chats")),
            onDevice: { false }, prepare: { _, _ in .ready([]) }, searches: { claude }, toolbox: { box }
        )
    }

    private func turn() -> ChatSend {
        ChatSend(chat: chat.uuidString, note: nil, text: "", question: "When is high tide at North?")
    }

    private var calls: [ChatToolCall] {
        sent.compactMap { if case .chatToolCall(let call) = $0 { call } else { nil } }
    }

    /// M41.F8: a chat closed while its servers start stops the server that finishes starting after.
    func testAServerThatFinishesStartingAfterTheChatClosedStops() async throws {
        let box = MCPToolbox(servers: [MCPServerConfig(name: "fixture", command: "python3 '\(fixture.path)'")], environment: ["MCP_FIXTURE_DELAY": "0.6", "MCP_FIXTURE_MARKER": marker.path])
        let listing = Task { await box.tools() }
        try await Task.sleep(for: .milliseconds(200))
        await box.stop()
        let tools = await listing.value
        XCTAssertEqual(tools.map(\.row.name), [])
        let running = await box.running()
        XCTAssertFalse(running, "the server that finished starting after the chat closed still runs")
    }

    /// M41.F9: a chat turn writes one AI log row, its rounds' counts summed and its searches in the cost, with no text.
    func testAChatTurnWritesOneLogRow() async throws {
        let file = folder.appendingPathComponent("ai-log.jsonl")
        let provider = RoundsProvider(rounds: [
            [.toolUse(AIToolUse(id: "toolu_1", name: "fixture_read_tide", input: #"{"pier": "North"}"#)), .finished(.done, AIUsage(input: 1000, output: 100, cacheRead: 0, webSearches: 1))],
            [.text("High tide is at 14:02."), .finished(.done, AIUsage(input: 2000, output: 50, cacheRead: 500, webSearches: 1))],
        ])
        let box = toolbox()
        let chats = ChatRunner(
            provider: { provider }, send: { _ in }, store: ChatStore(folder: folder.appendingPathComponent("Chats")), onDevice: { false }, prepare: { _, _ in .ready([]) },
            now: { Date(timeIntervalSince1970: 1_800_000_000) }, searches: { true }, toolbox: { box },
            log: AILog(file: file), describe: { ("claude", "claude-opus-5-5", AIRates(input: 4, output: 20, cacheRead: 0.2)) }
        )
        await chats.send(turn())
        await box.stop()
        let lines = ((try? String(contentsOf: file, encoding: .utf8)) ?? "").split(separator: "\n")
        XCTAssertEqual(lines.count, 1)
        guard let first = lines.first else { return }
        let entry = try JSONDecoder().decode(AILogEntry.self, from: Data(first.utf8))
        // 3,000 in at $4, 150 out at $20, 500 read at $0.20, and two searches at $0.01.
        XCTAssertEqual(entry, AILogEntry(time: Date(timeIntervalSince1970: 1_800_000_000).formatted(.iso8601), provider: "claude", model: "claude-opus-5-5", scope: .chat, input: 3000, output: 150, cacheRead: 500, cacheWrite: 0, cost: 0.0351, finish: .done))
        XCTAssertFalse(lines.first?.contains("14:02") ?? true, "the log holds no text")
    }

    func testTheToolboxNamesEachToolAsClaudeTakesIt() {
        XCTAssertEqual(MCPToolbox.exposed("Tide Server", "read.tide", taken: []), "Tide_Server_read_tide")
        XCTAssertEqual(MCPToolbox.exposed("fixture", "read_tide", taken: ["fixture_read_tide"]), "fixture_read_tide_2")
        XCTAssertEqual(MCPToolbox.exposed(String(repeating: "s", count: 70), "t", taken: []).count, 64)
    }

    func testAReadOnlyToolRunsAndShowsItsCall() async throws {
        let provider = RoundsProvider(rounds: [
            [.text("Checking."), .toolUse(AIToolUse(id: "toolu_1", name: "fixture_read_tide", input: #"{"pier": "North"}"#)), .finished(.done, nil)],
            [.text(" High tide is at 14:02."), .finished(.done, nil)],
        ])
        let box = toolbox()
        await runner(provider, box: box).send(turn())
        XCTAssertEqual(sent.first, .chatTools(ChatTools(chat: chat.uuidString, tools: [ChatToolRow(server: "fixture", name: "read_tide", readOnly: true), ChatToolRow(server: "fixture", name: "log_visit", readOnly: false), ChatToolRow(server: "fixture", name: "read_log", readOnly: true)])))
        XCTAssertEqual(provider.requests.first?.tools.map(\.name), ["fixture_read_tide", "fixture_log_visit", "fixture_read_log"])
        XCTAssertEqual(calls, [ChatToolCall(chat: chat.uuidString, id: "toolu_1", server: "fixture", tool: "read_tide", arguments: #"{"pier": "North"}"#, result: "High tide at North is 14:02.", state: .ran)])
        XCTAssertEqual(provider.requests.last?.exchanges, [AIToolExchange(text: "Checking.", uses: [AIToolUse(id: "toolu_1", name: "fixture_read_tide", input: #"{"pier": "North"}"#)], results: [AIToolResult(id: "toolu_1", text: "High tide at North is 14:02.", isError: false)])])
        guard case .chatDone(let done)? = sent.last else { return XCTFail("no chatDone") }
        XCTAssertEqual(done.finish, AIFinishRow(kind: .done))
        await box.stop()
    }

    private func visitRounds() -> RoundsProvider {
        RoundsProvider(rounds: [
            [.toolUse(AIToolUse(id: "toolu_2", name: "fixture_log_visit", input: #"{"note": "North pier"}"#)), .finished(.done, nil)],
            [.text("Done."), .finished(.done, nil)],
        ])
    }

    /// A tool that changes something waits for the user, and runs only on Allow Once.
    func testAWritingToolWaitsForAllowOnce() async throws {
        let provider = visitRounds()
        let box = toolbox()
        let chats = runner(provider, box: box)
        let running = Task { await chats.send(turn()) }
        try await waitFor { self.sent.contains { if case .chatToolAsk = $0 { true } else { false } } }
        XCTAssertTrue(sent.contains(.chatToolAsk(ChatToolAsk(chat: chat.uuidString, id: "toolu_2", server: "fixture", tool: "log_visit", arguments: #"{"note": "North pier"}"#))))
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path), "the call ran before Allow Once")
        chats.answer(ChatToolAnswer(chat: chat.uuidString, id: "toolu_2", allow: true))
        await running.value
        XCTAssertEqual(try String(contentsOf: marker, encoding: .utf8), "North pier\n")
        XCTAssertEqual(calls.map(\.state), [.ran])
        await box.stop()
    }

    /// Deny sends Claude a refusal, and the tool never runs.
    func testDenySendsARefusal() async throws {
        let provider = visitRounds()
        let box = toolbox()
        let chats = runner(provider, box: box)
        let running = Task { await chats.send(turn()) }
        try await waitFor { self.sent.contains { if case .chatToolAsk = $0 { true } else { false } } }
        chats.answer(ChatToolAnswer(chat: chat.uuidString, id: "toolu_2", allow: false))
        await running.value
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
        XCTAssertEqual(provider.requests.last?.exchanges.first?.results, [AIToolResult(id: "toolu_2", text: "The user denied this call.", isError: true)])
        XCTAssertEqual(calls.map(\.state), [.denied])
        await box.stop()
    }

    /// The chat's servers stop when the chat closes, and a call still waiting is denied.
    func testTheServersStopWithTheChat() async throws {
        let provider = visitRounds()
        let box = toolbox()
        let chats = runner(provider, box: box)
        let running = Task { await chats.send(turn()) }
        try await waitFor { self.sent.contains { if case .chatToolAsk = $0 { true } else { false } } }
        let started = await box.running()
        XCTAssertTrue(started)
        let ended = Flag()
        Task { await running.value; ended.on = true }
        await chats.close(chat.uuidString)
        try await waitFor { ended.on }
        let stopped = await box.running()
        XCTAssertFalse(stopped)
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker.path))
        XCTAssertEqual(calls.map(\.state), [.denied])
    }

    /// M41.F10: an Allow Once that arrives with the ask, before the call waits, is kept.
    func testAnAllowOnceThatArrivesAtOnceIsKept() async throws {
        let provider = visitRounds()
        let box = toolbox()
        var chats: ChatRunner!
        chats = ChatRunner(
            provider: { provider },
            send: { [weak self] message in
                self?.sent.append(message)
                if case .chatToolAsk(let ask) = message { chats.answer(ChatToolAnswer(chat: ask.chat, id: ask.id, allow: true)) }
            },
            store: ChatStore(folder: folder.appendingPathComponent("Chats")), onDevice: { false }, prepare: { _, _ in .ready([]) }, searches: { true }, toolbox: { box }
        )
        let ended = Flag()
        Task { await chats.send(turn()); ended.on = true }
        try await waitFor { ended.on }
        XCTAssertEqual(try? String(contentsOf: marker, encoding: .utf8), "North pier\n")
        await box.stop()
    }

    /// M41.F10: Close stops a turn mid-answer, which then sends no chatDone and saves nothing.
    func testCloseStopsTheTurn() async throws {
        let store = ChatStore(folder: folder.appendingPathComponent("Chats"))
        let chats = ChatRunner(provider: { EndlessProvider() }, send: { [weak self] in self?.sent.append($0) }, store: store, onDevice: { false }, prepare: { _, _ in .ready([]) })
        let ended = Flag()
        Task { await chats.send(turn()); ended.on = true }
        try await waitFor { self.sent.contains { if case .chatText = $0 { true } else { false } } }
        await chats.close(chat.uuidString)
        try await waitFor { ended.on }
        XCTAssertFalse(sent.contains { if case .chatDone = $0 { true } else { false } })
        XCTAssertNil(try store.load(chat))
    }

    /// M41.F10: a turn still calling tools after eight rounds ends as failed, not as a finished answer.
    func testANinthRoundEndsTheTurnAsFailed() async throws {
        let rounds: [[AIEvent]] = (1...9).map { [.toolUse(AIToolUse(id: "toolu_\($0)", name: "fixture_read_tide", input: #"{"pier": "North"}"#)), .finished(.done, nil)] }
        let provider = RoundsProvider(rounds: rounds)
        let box = toolbox()
        await runner(provider, box: box).send(turn())
        XCTAssertEqual(provider.requests.count, 8)
        guard case .chatDone(let done)? = sent.last else { return XCTFail("no chatDone") }
        XCTAssertEqual(done.finish, AIFinishRow(kind: .failed, reason: "Claude asked for more than eight rounds of tool calls, so Margin stopped this answer."))
        await box.stop()
    }

    /// M41.F10: a tool's result reaches Claude cut at 20,000 characters.
    func testALongResultIsCut() async throws {
        let provider = RoundsProvider(rounds: [
            [.toolUse(AIToolUse(id: "toolu_1", name: "fixture_read_log", input: "{}")), .finished(.done, nil)],
            [.text("It is long."), .finished(.done, nil)],
        ])
        let box = toolbox()
        await runner(provider, box: box).send(turn())
        let result = provider.requests.last?.exchanges.first?.results.first?.text ?? ""
        XCTAssertEqual(result, String(repeating: "v", count: 20_000) + "\n[Margin cut this result at 20,000 characters.]")
        XCTAssertEqual(calls.first?.result, result)
        await box.stop()
    }

    /// Only Claude calls the user's tools, so another provider's turn starts no server.
    func testOnlyClaudeCallsTools() async throws {
        let provider = RoundsProvider(rounds: [[.text("Four."), .finished(.done, nil)]])
        let box = toolbox()
        await runner(provider, box: box, claude: false).send(turn())
        XCTAssertEqual(provider.requests.first?.tools, [])
        let started = await box.running()
        XCTAssertFalse(started)
    }

    private func waitFor(_ condition: @escaping @MainActor () -> Bool) async throws {
        for _ in 0..<200 {
            if condition() { return }
            try await Task.sleep(for: .milliseconds(25))
        }
        XCTFail("waited 5 seconds")
    }
}

/// Whether something happened, for a test that waits on it.
@MainActor final class Flag {
    var on = false
}

/// Streams a first piece and then nothing more until the turn is cancelled.
final class EndlessProvider: AIProvider, @unchecked Sendable {
    func availability() async -> AIUnavailable? { nil }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        AsyncThrowingStream { continuation in
            continuation.yield(.text("Four "))
        }
    }
}

/// Plays one round of events per request, and keeps each request.
final class RoundsProvider: AIProvider, @unchecked Sendable {
    private let lock = NSLock()
    private var seen: [AIRequest] = []
    var requests: [AIRequest] { lock.withLock { seen } }
    let rounds: [[AIEvent]]

    init(rounds: [[AIEvent]]) {
        self.rounds = rounds
    }

    func availability() async -> AIUnavailable? { nil }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        let round = lock.withLock { () -> [AIEvent] in
            seen.append(request)
            return seen.count <= rounds.count ? rounds[seen.count - 1] : [.finished(.done, nil)]
        }
        return AsyncThrowingStream { continuation in
            for event in round { continuation.yield(event) }
            continuation.finish()
        }
    }
}
