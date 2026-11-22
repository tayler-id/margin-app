import XCTest
@testable import Margin

/// M50.9: tools for the Chat Completions client, as OpenAI's function calling writes them.
final class ChatCompletionsToolTests: XCTestCase {
    private let tool = AITool(name: "read_section", description: "Reads a section.", schema: #"{"type":"object","properties":{"note":{"type":"string"}},"required":["note"]}"#)

    private func json(_ value: Any) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]), as: UTF8.self)
    }

    func testTheToolsGoAsFunctionsAndEachRoundGoesBackAsMessages() throws {
        var request = AIRequest(instructions: "Answer.", context: [], task: "Where is the pier?", text: "", format: nil)
        request.tools = [tool]
        request.exchanges = [AIToolExchange(text: "", uses: [AIToolUse(id: "call_1", name: "read_section", input: #"{"note":"Pier.md"}"#)], results: [AIToolResult(id: "call_1", text: "The pier is long.", isError: false)])]
        let body = ChatCompletionsProvider.requestBody(for: request, model: "gpt-6")
        XCTAssertEqual(try json(XCTUnwrap(body["tools"])), #"[{"function":{"description":"Reads a section.","name":"read_section","parameters":{"properties":{"note":{"type":"string"}},"required":["note"],"type":"object"}},"type":"function"}]"#)
        let messages = try XCTUnwrap(body["messages"] as? [[String: Any]])
        XCTAssertEqual(try json(Array(messages.dropFirst(2))), #"[{"content":null,"role":"assistant","tool_calls":[{"function":{"arguments":"{\"note\":\"Pier.md\"}","name":"read_section"},"id":"call_1","type":"function"}]},{"content":"The pier is long.","role":"tool","tool_call_id":"call_1"}]"#)
    }

    func testARequestWithNoToolsSendsNone() {
        let body = ChatCompletionsProvider.requestBody(for: AIRequest(instructions: "Answer.", context: [], task: "Hi", text: "", format: nil), model: "gpt-6")
        XCTAssertNil(body["tools"])
    }

    private func events(_ chunks: [String]) -> [AIEvent] {
        var reply = ChatCompletionsReply(name: "OpenAI")
        return chunks.flatMap { reply.handle(SSEEvent(name: nil, data: $0)) } + reply.end()
    }

    func testStreamedToolCallsBecomeToolUsesBeforeTheFinish() {
        let found = events([
            #"{"choices":[{"index":0,"delta":{"role":"assistant","content":null,"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read_section","arguments":""}}]}}]}"#,
            #"{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\"note\":"}}]}}]}"#,
            #"{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"Pier.md\"}"}}]}}]}"#,
            #"{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}"#,
            "[DONE]",
        ])
        XCTAssertEqual(found, [.toolUse(AIToolUse(id: "call_1", name: "read_section", input: #"{"note":"Pier.md"}"#)), .finished(.done, nil)])
    }

    func testTwoCallsInOneRoundKeepTheirOrder() {
        let found = events([
            #"{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_a","function":{"name":"links","arguments":"{\"note\":\"A.md\"}"}},{"index":1,"id":"call_b","function":{"name":"search_notes","arguments":""}}]}}]}"#,
            #"{"choices":[{"index":0,"delta":{"tool_calls":[{"index":1,"function":{"arguments":"{\"query\":\"pier\"}"}}]}}]}"#,
            #"{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}"#,
            "[DONE]",
        ])
        XCTAssertEqual(found, [
            .toolUse(AIToolUse(id: "call_a", name: "links", input: #"{"note":"A.md"}"#)),
            .toolUse(AIToolUse(id: "call_b", name: "search_notes", input: #"{"query":"pier"}"#)),
            .finished(.done, nil),
        ])
    }
}
