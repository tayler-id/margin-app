import FoundationModels
import XCTest
@testable import Margin

/// SPEC "AI". The backend is injected, so nothing here reaches Apple's model.
final class OnDeviceProviderTests: XCTestCase {
    private let request = AIRequest(instructions: "You edit prose.", context: [], task: "Fix the grammar.", text: "teh note")
    private typealias GenerationError = LanguageModelSession.GenerationError
    private let context = LanguageModelSession.GenerationError.Context(debugDescription: "test")

    private func backend(replies: [String] = [], error: Error? = nil, unavailable: AIUnavailable? = nil) -> OnDeviceBackend {
        OnDeviceBackend(
            availability: { unavailable },
            respond: { _, _ in
                AsyncThrowingStream { continuation in
                    for reply in replies { continuation.yield(reply) }
                    continuation.finish(throwing: error)
                }
            },
            tokens: { $0.count }
        )
    }

    private func events(_ provider: some AIProvider) async throws -> [AIEvent] {
        var seen: [AIEvent] = []
        for try await event in provider.stream(request) { seen.append(event) }
        return seen
    }

    func testEachReasonSaysWhatToDo() {
        XCTAssertEqual(AIUnavailable.deviceNotEligible.sentence, "This Mac cannot run Apple's on-device model. Choose Claude to use AI.")
        XCTAssertEqual(AIUnavailable.appleIntelligenceOff.sentence, "Turn on Apple Intelligence in System Settings to use this.")
        XCTAssertEqual(AIUnavailable.modelNotReady.sentence, "The on-device model is still downloading. Try again soon.")
        XCTAssertEqual(AIUnavailable.noKey.sentence, "Add your Anthropic API key to use Claude.")
        XCTAssertEqual(AIUnavailable.offline.sentence, "Claude needs an internet connection.")
    }

    func testAvailabilityComesFromTheBackend() async {
        for reason in [AIUnavailable.deviceNotEligible, .appleIntelligenceOff, .modelNotReady] {
            let unavailable = await OnDeviceProvider(backend: backend(unavailable: reason)).availability()
            XCTAssertEqual(unavailable, reason)
        }
        let available = await OnDeviceProvider(backend: backend()).availability()
        XCTAssertNil(available)
    }

    func testTheFrameworksReasonsMapToOurs() {
        XCTAssertNil(OnDeviceBackend.reason(for: .available))
        XCTAssertEqual(OnDeviceBackend.reason(for: .unavailable(.deviceNotEligible)), .deviceNotEligible)
        XCTAssertEqual(OnDeviceBackend.reason(for: .unavailable(.appleIntelligenceNotEnabled)), .appleIntelligenceOff)
        XCTAssertEqual(OnDeviceBackend.reason(for: .unavailable(.modelNotReady)), .modelNotReady)
    }

    /// The framework sends the whole reply so far each time, and a proposal wants only what is new.
    func testTheGrowingReplyArrivesAsNewTextThenFinishes() async throws {
        let seen = try await events(OnDeviceProvider(backend: backend(replies: ["The", "The no", "The note"])))
        XCTAssertEqual(seen, [
            .text("The"), .text(" no"), .text("te"),
            .finished(.done, AIUsage(input: "You edit prose.\nFix the grammar.\n\nteh note".count, output: "The note".count, cacheRead: 0)),
        ])
    }

    func testAnUnchangedSnapshotSendsNothing() async throws {
        let seen = try await events(OnDeviceProvider(backend: backend(replies: ["The", "The"])))
        XCTAssertEqual(seen.filter { if case .text = $0 { true } else { false } }, [.text("The")])
    }

    func testThePromptHoldsTheTaskContextAndText() {
        XCTAssertEqual(OnDeviceProvider.prompt(for: request), "Fix the grammar.\n\nteh note")
        let withNotes = AIRequest(instructions: "", context: [AIContextNote(title: "Style", text: "Short words.")], task: "Rewrite.", text: "words")
        XCTAssertEqual(OnDeviceProvider.prompt(for: withNotes), "Style:\nShort words.\n\nRewrite.\n\nwords")
    }

    func testTheContextWindowOverflowSaysSo() async throws {
        let seen = try await events(OnDeviceProvider(backend: backend(replies: ["Par"], error: GenerationError.exceededContextWindowSize(context))))
        XCTAssertEqual(seen, [.text("Par"), .finished(.failed("Too long for the on-device model"), nil)])
    }

    func testEachFrameworkFailureMapsToAFinish() {
        XCTAssertEqual(OnDeviceProvider.finish(for: GenerationError.exceededContextWindowSize(context)), .failed("Too long for the on-device model"))
        XCTAssertEqual(OnDeviceProvider.finish(for: GenerationError.guardrailViolation(context)), .refused("The on-device model declined this text."))
        XCTAssertEqual(OnDeviceProvider.finish(for: GenerationError.refusal(.init(transcriptEntries: []), context)), .refused("The on-device model declined this text."))
        XCTAssertEqual(OnDeviceProvider.finish(for: GenerationError.unsupportedLanguageOrLocale(context)), .failed("The on-device model does not read this language."))
        XCTAssertEqual(OnDeviceProvider.finish(for: GenerationError.assetsUnavailable(context)), .failed(AIUnavailable.modelNotReady.sentence))
        XCTAssertEqual(OnDeviceProvider.finish(for: GenerationError.rateLimited(context)), .failed("The on-device model is busy. Try again."))
        XCTAssertEqual(OnDeviceProvider.finish(for: GenerationError.concurrentRequests(context)), .failed("The on-device model is busy. Try again."))
        XCTAssertEqual(OnDeviceProvider.finish(for: CancellationError()), .cancelled)
    }

    func testAnEstimateIsAboutFourBytesAToken() {
        XCTAssertEqual(OnDeviceProvider.estimate(""), 0)
        XCTAssertEqual(OnDeviceProvider.estimate("abc"), 1)
        XCTAssertEqual(OnDeviceProvider.estimate(String(repeating: "a", count: 400)), 100)
    }

    /// Esc stops the run, which must reach the model so it stops working.
    func testStoppingTheStreamCancelsTheModel() async throws {
        let stopped = expectation(description: "the model's stream ended")
        let hanging = OnDeviceBackend(
            availability: { nil },
            respond: { _, _ in
                AsyncThrowingStream { continuation in
                    continuation.yield("The")
                    continuation.onTermination = { _ in stopped.fulfill() }
                }
            },
            tokens: { $0.count }
        )
        let provider = OnDeviceProvider(backend: hanging)
        let request = request
        let reader = Task {
            for try await _ in provider.stream(request) {}
        }
        try await Task.sleep(for: .milliseconds(50))
        reader.cancel()
        await fulfillment(of: [stopped], timeout: 2)
    }

    func testTheFakePlaysBackItsEventsAndReason() async throws {
        let script: [AIEvent] = [.text("one"), .text(" two"), .finished(.done, AIUsage(input: 1, output: 2, cacheRead: 0))]
        let seen = try await events(FakeProvider(unavailable: nil, events: script))
        XCTAssertEqual(seen, script)
        let unavailable = await FakeProvider(unavailable: .noKey, events: []).availability()
        XCTAssertEqual(unavailable, .noKey)
    }
}
