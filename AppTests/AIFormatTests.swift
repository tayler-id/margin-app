import XCTest
@testable import Margin

final class AIFormatTests: XCTestCase {
    private func body(_ format: AIFormat?) throws -> [String: Any] {
        var request = AIRequest(instructions: "Review.", context: [], task: "Find.", text: "words")
        request.format = format
        let built = try ClaudeProvider.urlRequest(for: request, key: "k", model: .opus)
        return try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(built.httpBody)) as? [String: Any])
    }

    func testFindingsAskClaudeForTheirSchema() throws {
        let config = try XCTUnwrap(body(.findings)["output_config"] as? [String: Any])
        XCTAssertEqual(config["effort"] as? String, "medium")
        let format = try XCTUnwrap(config["format"] as? [String: Any])
        XCTAssertEqual(format["type"] as? String, "json_schema")
        let schema = try XCTUnwrap(format["schema"] as? [String: Any])
        XCTAssertEqual(schema["required"] as? [String], ["findings"])
        XCTAssertEqual(schema["additionalProperties"] as? Bool, false)
        let items = try XCTUnwrap(((schema["properties"] as? [String: Any])?["findings"] as? [String: Any])?["items"] as? [String: Any])
        XCTAssertEqual(items["required"] as? [String], ["kind", "title", "quote", "explanation", "sure"])
        XCTAssertEqual(items["additionalProperties"] as? Bool, false)
        let properties = try XCTUnwrap(items["properties"] as? [String: [String: Any]])
        XCTAssertEqual(properties["kind"]?["enum"] as? [String], ["assumption", "undefinedTerm", "contradiction", "duplicate", "counterargument", "noAcceptance", "needsEvidence"])
        XCTAssertEqual(properties["sure"]?["enum"] as? [String], ["high", "medium", "low"])
    }

    func testChecksAskClaudeForTheirSchema() throws {
        let config = try XCTUnwrap(body(.checks)["output_config"] as? [String: Any])
        let schema = try XCTUnwrap((config["format"] as? [String: Any])?["schema"] as? [String: Any])
        XCTAssertEqual(schema["required"] as? [String], ["checks"])
        let items = try XCTUnwrap(((schema["properties"] as? [String: Any])?["checks"] as? [String: Any])?["items"] as? [String: Any])
        XCTAssertEqual(items["required"] as? [String], ["item", "status", "quote", "explanation"])
        XCTAssertEqual(((items["properties"] as? [String: [String: Any]])?["status"])?["enum"] as? [String], ["pass", "fail", "cannotTell"])
    }

    func testCheckAgainstCarriesTheChecklist() throws {
        let request = try XCTUnwrap(AICommand.request(for: AIRun(run: 7, command: "ai.checkAgainst", scope: .note, text: "words", detail: "- Names a date")))
        XCTAssertEqual(request.format, .checks)
        XCTAssertEqual(request.task, "Check this draft against each item of the checklist or style note below. Mark each pass, fail or cannotTell, and quote the exact words from the draft that show it. A thing the draft leaves out has no quote. Checklist: - Names a date")
    }

    func testCheckAgainstNeedsAChecklist() {
        XCTAssertNil(AICommand.request(for: AIRun(run: 7, command: "ai.checkAgainst", scope: .note, text: "words", detail: "  ")))
    }

    func testGeneratedChecksEncodeAsThePageReadsThem() throws {
        let checks = AIChecks(checks: [AIChecks.Item(item: "I", status: "pass", quote: "Q", explanation: "E")])
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(checks)) as? NSDictionary)
        XCTAssertEqual(json, ["checks": [["item": "I", "status": "pass", "quote": "Q", "explanation": "E"]]] as NSDictionary)
    }

    func testAPlainRunAsksForNoSchema() throws {
        let config = try XCTUnwrap(body(nil)["output_config"] as? [String: Any])
        XCTAssertNil(config["format"])
    }

    func testReviewDraftAsksForFindings() throws {
        let request = try XCTUnwrap(AICommand.request(for: AIRun(run: 7, command: "ai.reviewDraft", scope: .note, text: "words")))
        XCTAssertEqual(request.format, .findings)
        XCTAssertEqual(request.task, "Review this draft. Find unclear assumptions, undefined terms, contradictions, duplicate explanations, missing counterarguments, requirements without acceptance criteria and claims that need evidence. Quote the exact words from the draft for each.")
    }

    private func onDevice(_ structured: @escaping @Sendable (AIFormat, String, String) async throws -> String) -> OnDeviceProvider {
        OnDeviceProvider(backend: OnDeviceBackend(availability: { nil }, respond: { _, _ in AsyncThrowingStream { $0.finish() } }, tokens: { OnDeviceProvider.estimate($0) }, structured: structured))
    }

    private func events(_ provider: OnDeviceProvider, text: String = "words") async throws -> [AIEvent] {
        var request = AIRequest(instructions: "Review.", context: [], task: "Find.", text: text)
        request.format = .findings
        var seen: [AIEvent] = []
        for try await event in provider.stream(request) { seen.append(event) }
        return seen
    }

    func testOnThisMacTheStructuredReplyComesBackAsItsJSON() async throws {
        let seen = try await events(onDevice { format, instructions, prompt in
            XCTAssertEqual(format, .findings)
            XCTAssertEqual(instructions, "Review.")
            XCTAssertEqual(prompt, "Find.\n\nwords")
            return #"{"findings":[]}"#
        })
        XCTAssertEqual(seen.first, .text(#"{"findings":[]}"#))
        guard case .finished(.done, _)? = seen.last else { return XCTFail("\(seen)") }
    }

    /// A review needs the whole draft at once, so it cannot go piece by piece.
    func testATooLongDraftSaysSoOnThisMac() async throws {
        let long = (0..<1600).map { "w\($0)" }.joined(separator: " ")
        let seen = try await events(onDevice { _, _, _ in "{}" }, text: long)
        XCTAssertEqual(seen, [.finished(.failed("Too long for the on-device model"), nil)])
    }

    func testAFailureEndsTheRun() async throws {
        let seen = try await events(onDevice { _, _, _ in throw URLError(.unknown) })
        guard case .finished(.failed, nil)? = seen.last else { return XCTFail("\(seen)") }
    }

    func testGeneratedFindingsEncodeAsThePageReadsThem() throws {
        let findings = AIFindings(findings: [AIFindings.Item(kind: "duplicate", title: "T", quote: "Q", explanation: "E", sure: "low")])
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(findings)) as? NSDictionary)
        XCTAssertEqual(json, ["findings": [["kind": "duplicate", "title": "T", "quote": "Q", "explanation": "E", "sure": "low"]]] as NSDictionary)
    }
}
