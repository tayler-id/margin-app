import XCTest
@testable import Margin

/// M41.20: Web Search in Chat. With Claude, a turn may search the web at most five times, each search
/// shows its query and pages, the answer's citations list its sources, and each search costs $0.01.
@MainActor
final class WebSearchTests: XCTestCase {
    private let pier = AIPage(title: "Pier - Wikipedia", url: "https://en.wikipedia.org/wiki/Pier")

    private func request(search: Bool) -> AIRequest {
        var request = AIRequest(instructions: "i", context: [], task: "How long is the pier?", text: "")
        request.webSearch = search
        return request
    }

    func testTheSearchToolGoesOnlyWhenAsked() {
        XCTAssertNil(ClaudeProvider.requestBody(for: request(search: false), model: .opus)["tools"])
        XCTAssertEqual(ClaudeProvider.requestBody(for: request(search: true), model: .opus)["tools"] as? [[String: AnyHashable]], [["type": "web_search_20260209", "name": "web_search", "max_uses": 5]])
        XCTAssertEqual(ClaudeProvider.requestBody(for: request(search: true), model: .sonnet)["tools"] as? [[String: AnyHashable]], [["type": "web_search_20260209", "name": "web_search", "max_uses": 5]])
        // Haiku keeps the version without dynamic filtering.
        XCTAssertEqual(ClaudeProvider.requestBody(for: request(search: true), model: .haiku)["tools"] as? [[String: AnyHashable]], [["type": "web_search_20250305", "name": "web_search", "max_uses": 5]])
    }

    private func events(_ lines: [String]) -> [AIEvent] {
        var reply = ClaudeReply()
        return lines.flatMap { reply.handle(SSEEvent(name: nil, data: $0)) }
    }

    /// A recorded turn: the query streams in pieces, the results come whole, and a citation sits between text.
    func testARecordedSearchBecomesItsQueryPagesAndCitations() {
        let found = events([
            #"{"type":"message_start","message":{"usage":{"input_tokens":10}}}"#,
            #"{"type":"content_block_start","index":0,"content_block":{"type":"server_tool_use","id":"srvtoolu_1","name":"web_search","input":{}}}"#,
            #"{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":""}}"#,
            #"{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\"query\": \"pier"}}"#,
            #"{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":" length\"}"}}"#,
            #"{"type":"content_block_stop","index":0}"#,
            #"{"type":"content_block_start","index":1,"content_block":{"type":"web_search_tool_result","tool_use_id":"srvtoolu_1","content":[{"type":"web_search_result","url":"https://en.wikipedia.org/wiki/Pier","title":"Pier - Wikipedia","encrypted_content":"Eqg","page_age":null}]}}"#,
            #"{"type":"content_block_stop","index":1}"#,
            #"{"type":"content_block_start","index":2,"content_block":{"type":"text","text":""}}"#,
            #"{"type":"content_block_delta","index":2,"delta":{"type":"text_delta","text":"The pier is "}}"#,
            #"{"type":"content_block_delta","index":2,"delta":{"type":"citations_delta","citation":{"type":"web_search_result_location","url":"https://en.wikipedia.org/wiki/Pier","title":"Pier - Wikipedia","cited_text":"Forty metres","encrypted_index":"Eo8"}}}"#,
            #"{"type":"content_block_delta","index":2,"delta":{"type":"text_delta","text":"forty metres."}}"#,
            #"{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":20,"server_tool_use":{"web_search_requests":1}}}"#,
            #"{"type":"message_stop"}"#,
        ])
        XCTAssertEqual(found, [
            .searched(AISearch(query: "pier length", pages: [pier])),
            .text("The pier is "),
            .cited(pier),
            .text("forty metres."),
            .finished(.done, AIUsage(input: 10, output: 20, cacheRead: 0, cacheWrite: 0, webSearches: 1)),
        ])
    }

    /// A search that fails comes back as an error in place of the pages, which says why.
    func testASearchThatFailsSaysWhy() {
        let found = events([
            #"{"type":"content_block_start","index":0,"content_block":{"type":"server_tool_use","id":"srvtoolu_6","name":"web_search","input":{"query":"pier"}}}"#,
            #"{"type":"content_block_stop","index":0}"#,
            #"{"type":"content_block_start","index":1,"content_block":{"type":"web_search_tool_result","tool_use_id":"srvtoolu_6","content":{"type":"web_search_tool_result_error","error_code":"max_uses_exceeded"}}}"#,
        ])
        XCTAssertEqual(found, [.searched(AISearch(query: "pier", pages: [], problem: "Claude made the five searches a turn allows."))])
        XCTAssertEqual(ClaudeReply.searchProblem("too_many_requests"), "The web search was rate limited. Try again soon.")
        XCTAssertEqual(ClaudeReply.searchProblem("query_too_long"), "The search was too long to run.")
        XCTAssertEqual(ClaudeReply.searchProblem("unavailable"), "The web search was not available.")
    }

    func testEachSearchCostsACent() {
        XCTAssertEqual(AIPrices.cost(AIUsage(input: 0, output: 0, cacheRead: 0, webSearches: 3), model: .opus), 0.03, accuracy: 0.000_001)
        XCTAssertEqual(AIPrices.cost(AIUsage(input: 1_000_000, output: 0, cacheRead: 0, webSearches: 1), model: .opus), 4.01, accuracy: 0.000_001)
    }

    /// The chat sends each search to the page and the cited pages once each with the answer, and keeps them in the saved turn.
    func testTheChatShowsTheSearchesAndTheSourcesItCited() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("WebSearchTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        let chat = UUID()
        var sent: [NativeToWeb] = []
        let provider = EventsProvider(events: [.searched(AISearch(query: "pier length", pages: [pier])), .text("Forty metres."), .cited(pier), .cited(pier), .finished(.done, nil)])
        let store = ChatStore(folder: folder)
        let runner = ChatRunner(provider: { provider }, send: { sent.append($0) }, store: store, onDevice: { false }, prepare: { _, _ in .ready([]) }, searches: { true })
        await runner.send(ChatSend(chat: chat.uuidString, note: nil, text: "", question: "How long is the pier?", webSearch: true))
        XCTAssertEqual(provider.requests.map(\.webSearch), [true])
        XCTAssertEqual(sent.first, .chatSearch(ChatSearch(chat: chat.uuidString, query: "pier length", pages: [pier])))
        guard case .chatDone(let done)? = sent.last else { return XCTFail("no chatDone") }
        XCTAssertEqual(done.sources, [pier])
        XCTAssertEqual(try store.load(chat)?.turns.last?.sources, [pier])
    }

    /// The switch counts only with Claude, whatever the page sent.
    func testOnlyClaudeSearches() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("WebSearchTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        let provider = EventsProvider(events: [.text("Forty."), .finished(.done, nil)])
        let runner = ChatRunner(provider: { provider }, send: { _ in }, store: ChatStore(folder: folder), onDevice: { false }, prepare: { _, _ in .ready([]) }, searches: { false })
        await runner.send(ChatSend(chat: UUID().uuidString, note: nil, text: "", question: "How long?", webSearch: true))
        XCTAssertEqual(provider.requests.map(\.webSearch), [false])
    }
}

private final class EventsProvider: AIProvider, @unchecked Sendable {
    private let lock = NSLock()
    private var seen: [AIRequest] = []
    var requests: [AIRequest] { lock.withLock { seen } }
    let events: [AIEvent]

    init(events: [AIEvent]) {
        self.events = events
    }

    func availability() async -> AIUnavailable? { nil }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        lock.withLock { seen.append(request) }
        let events = events
        return AsyncThrowingStream { continuation in
            for event in events { continuation.yield(event) }
            continuation.finish()
        }
    }
}
