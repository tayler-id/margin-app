import XCTest
@testable import Margin

@MainActor
final class AIRunnerTests: XCTestCase {
    private var sent: [NativeToWeb] = []
    private let usage = AIUsage(input: 3, output: 2, cacheRead: 0)

    private func runner(_ provider: (any AIProvider)?) -> AIRunner {
        AIRunner(provider: { provider }, send: { [weak self] in self?.sent.append($0) })
    }

    private func run(_ command: String = "ai.fixGrammar", detail: String? = nil) -> AIRun {
        AIRun(run: 7, command: command, scope: .selection, text: "teh note", detail: detail)
    }

    func testAReplyReachesThePageInOrder() async {
        await runner(FakeProvider(unavailable: nil, events: [.text("The "), .text("note"), .finished(.done, usage)])).run(run())
        XCTAssertEqual(sent, [
            .aiText(AIText(run: 7, text: "The ")), .aiText(AIText(run: 7, text: "note")),
            .aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .done), usage: AIUsageRow(input: 3, output: 2, cacheRead: 0))),
        ])
    }

    func testEachFinishReachesThePage() async {
        for (finish, row) in [
            (AIFinish.length, AIFinishRow(kind: .length)),
            (.refused("No."), AIFinishRow(kind: .refused, reason: "No.")),
            (.failed("Broke."), AIFinishRow(kind: .failed, reason: "Broke.")),
            (.cancelled, AIFinishRow(kind: .cancelled)),
        ] {
            sent = []
            await runner(FakeProvider(unavailable: nil, events: [.finished(finish, nil)])).run(run())
            XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: row))])
        }
    }

    func testWithOffTheRunFailsAndNothingIsBuilt() async {
        await runner(nil).run(run())
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .failed, reason: "AI is off in Settings.")))])
    }

    func testAnUnavailableProviderSaysWhatToDo() async {
        await runner(FakeProvider(unavailable: .noKey, events: [.text("never")])).run(run())
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .failed, reason: AIUnavailable.noKey.sentence)))])
    }

    func testAnUnknownCommandRunsNothing() async {
        await runner(FakeProvider(unavailable: nil, events: [.text("never")])).run(run("ai.gone"))
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .failed, reason: "Margin does not know that command.")))])
    }

    func testEachCommandHasItsTaskAndTheTextGoesOutAsWritten() throws {
        for (command, detail, task) in [
            ("ai.rewrite", nil, "Rewrite this so it reads better."),
            ("ai.shorten", nil, "Make this shorter."),
            ("ai.expand", nil, "Expand this with more detail."),
            ("ai.fixGrammar", nil, "Fix the spelling and grammar."),
            ("ai.changeTone", "friendlier", "Change the tone to: friendlier."),
            ("ai.changeReadingLevel", "grade 8", "Change the reading level to: grade 8."),
            ("ai.translate", "French", "Translate this into French."),
        ] as [(String, String?, String)] {
            let request = try XCTUnwrap(AICommand.request(for: run(command, detail: detail)), command)
            XCTAssertEqual(request.task, task)
            XCTAssertEqual(request.text, "teh note")
            XCTAssertEqual(request.instructions, AICommand.instructions)
            XCTAssertEqual(request.context, [])
        }
    }

    func testACommandThatNeedsADetailRefusesWithoutOne() {
        XCTAssertNil(AICommand.request(for: run("ai.translate")))
        XCTAssertNil(AICommand.request(for: run("ai.translate", detail: "   ")))
    }

    func testTheInstructionsSayToReturnOnlyTheText() {
        XCTAssertTrue(AICommand.instructions.contains("Return only the edited text"))
        XCTAssertTrue(AICommand.instructions.contains("Markdown"))
    }

    func testCancelStopsTheRunAndThePageHearsOnce() async throws {
        let hanging = HangingProvider()
        let ai = runner(hanging)
        let running = Task { await ai.run(run()) }
        await hanging.started.wait()
        await ai.cancel(AICancel(run: 7))
        await running.value
        XCTAssertEqual(sent.filter { if case .aiDone = $0 { true } else { false } }, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .cancelled)))])
    }

    func testCancellingARunThatEndedDoesNothing() async {
        let ai = runner(FakeProvider(unavailable: nil, events: [.finished(.done, nil)]))
        await ai.run(run())
        sent = []
        await ai.cancel(AICancel(run: 7))
        XCTAssertEqual(sent, [])
    }
}

/// Sends one piece and waits, like a model still working.
private final class HangingProvider: AIProvider, @unchecked Sendable {
    actor Signal {
        private var fired = false
        private var waiter: CheckedContinuation<Void, Never>?
        func fire() {
            fired = true
            waiter?.resume()
            waiter = nil
        }
        func wait() async {
            if fired { return }
            await withCheckedContinuation { waiter = $0 }
        }
    }

    let started = Signal()

    func availability() async -> AIUnavailable? { nil }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        let started = started
        return AsyncThrowingStream { continuation in
            continuation.yield(.text("Par"))
            Task { await started.fire() }
        }
    }
}
