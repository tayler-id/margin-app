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

    func testACacheWriteReachesThePage() async {
        await runner(FakeProvider(unavailable: nil, events: [.finished(.done, AIUsage(input: 3, output: 2, cacheRead: 1, cacheWrite: 900))])).run(run())
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .done), usage: AIUsageRow(input: 3, output: 2, cacheRead: 1, cacheWrite: 900)))])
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

    func testDraftFromTemplateWithNoTemplateBuildsNothing() {
        XCTAssertNil(AICommand.request(for: run("ai.draftFromTemplate", detail: " \n")))
        XCTAssertNil(AICommand.request(for: run("ai.draftFromTemplate")))
    }

    /// M23.7: Review hands a finding over as the run's detail, and with no finding there is nothing to ask.
    func testAFindingIsExplainedOrFixedOnlyWithTheFindingItself() {
        let explain = AICommand.request(for: run("ai.explainFinding", detail: " logs has no primary key. Nothing tells two rows apart. "))
        XCTAssertEqual(explain?.task, "A review of this SQL found: logs has no primary key. Nothing tells two rows apart. Explain in a few plain sentences why that matters for this SQL and what could be done about it. Write plain text only, with no Markdown, no code block and no rewritten SQL.")
        XCTAssertEqual(explain?.text, "teh note")
        let fix = AICommand.request(for: run("ai.proposeFix", detail: "= NULL is never true."))
        XCTAssertEqual(fix?.task, "A review of this SQL found: = NULL is never true. Rewrite the SQL so that this no longer holds, and change nothing else. Return only the SQL, with no code fence around it.")
        XCTAssertNil(AICommand.request(for: run("ai.explainFinding")))
        XCTAssertNil(AICommand.request(for: run("ai.proposeFix", detail: "  ")))
    }

    func testAnUnknownCommandRunsNothing() async {
        await runner(FakeProvider(unavailable: nil, events: [.text("never")])).run(run("ai.gone"))
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .failed, reason: "Margin does not know that command.")))])
    }

    func testEachCommandHasItsTaskAndTheTextGoesOutAsWritten() throws {
        for (command, detail, task) in [
            ("ai.rewrite", nil, "Rewrite this so it reads better."),
            ("ai.outline", nil, "Write a Markdown outline of this as a nested bullet list. Return only the outline."),
            ("ai.summarize", nil, "Summarize this in one short paragraph. Return only the summary."),
            ("ai.notesToDraft", nil, "Turn these rough notes into a clear draft in full sentences. Keep every fact and add none."),
            ("ai.suggestHeadings", nil, "Add Markdown headings where the topic changes, and change nothing else."),
            ("ai.suggestTitle", nil, "Suggest one short title for this note. Return only the title, on one line, with no Markdown."),
            ("ai.proseToTable", nil, "Turn this into a Markdown table with a header row. Return only the table, with any heading it sits under."),
            ("ai.proseToChecklist", nil, "Turn this into a Markdown task list, with one - [ ] item a line. Return only the list."),
            ("ai.actionItems", nil, "List the action items in these meeting notes as a Markdown task list, with one - [ ] item a line. After an item, put the person who owns it and its due date in parentheses when the notes name them, such as - [ ] Send the budget (Ada, Friday). Leave out anything the notes already write as a task. Return only the list, or nothing when there are none."),
            ("ai.meetingNotes", nil, "Turn this meeting transcript into meeting notes under three level 2 headings, in this order: ## Summary, with a short paragraph of what was discussed; ## Decisions, with a bullet list of what was decided; ## Action items, with a Markdown task list, one - [ ] item a line, and the person who owns an item and its due date in parentheses when the transcript names them. Write None. under a heading the transcript gives nothing for. Leave the transcript's times out. Return only the notes."),
            ("ai.proseToDiagram", nil, "Draw this as a Mermaid diagram. Return only one fenced mermaid code block."),
            ("ai.explain", nil, "Explain what this code or equation does, in a few plain sentences."),
            ("ai.writeTests", nil, "Write tests for this code, in the language its fence names. They run after the code in one program, so call its functions and names directly, and do not import or repeat the code. A failed check must end the program with a non-zero exit status: use assert in Python, throw an Error in JavaScript, test and exit 1 in a shell, and precondition in Swift. Return only one fenced code block whose info string is the code's language and then test, such as ```python test."),
            ("ai.shorten", nil, "Make this shorter."),
            ("ai.expand", nil, "Expand this with more detail."),
            ("ai.fixGrammar", nil, "Fix the spelling and grammar."),
            ("ai.changeTone", "friendlier", "Change the tone to: friendlier."),
            ("ai.changeReadingLevel", "grade 8", "Change the reading level to: grade 8."),
            ("ai.translate", "French", "Translate this into French."),
            ("ai.draftFromTemplate", "# Plan\n\n## Problem\n\n## Goals\n", "Write a draft from these notes that follows the template below. Keep the template's headings in their order, fill each part from the notes, and leave a part empty when the notes say nothing for it. Keep every fact and add none. Template:\n\n# Plan\n\n## Problem\n\n## Goals"),
        ] as [(String, String?, String)] {
            let request = try XCTUnwrap(AICommand.request(for: run(command, detail: detail)), command)
            XCTAssertEqual(request.task, task)
            XCTAssertEqual(request.text, "teh note")
            XCTAssertEqual(request.instructions, AICommand.instructions)
            XCTAssertEqual(request.context, [])
        }
    }

    /// M41.12: Fill Property with AI names the property and asks for its value alone, and needs both.
    func testFillPropertyAsksForOneValueOfTheProperty() throws {
        var fill = run("ai.fillProperty", detail: " a one-line summary ")
        fill.property = " summary "
        let request = try XCTUnwrap(AICommand.request(for: fill))
        XCTAssertEqual(request.task, "Write the value of this note's front matter property summary. Return only the value, on one line, with no key, no quotes and no Markdown. What to write: a one-line summary")
        XCTAssertEqual(request.text, "teh note")
        XCTAssertEqual(request.instructions, AICommand.instructions)
        XCTAssertNil(request.format)
        XCTAssertNil(AICommand.request(for: run("ai.fillProperty", detail: "a one-line summary")))
        fill.detail = "  "
        XCTAssertNil(AICommand.request(for: fill))
        let decoded = try JSONDecoder().decode(AIRun.self, from: Data(#"{"run":3,"command":"ai.fillProperty","scope":"note","text":"x","detail":"a one-line summary","note":"Pier.md","property":"summary"}"#.utf8))
        XCTAssertEqual(decoded.property, "summary")
        XCTAssertEqual(decoded.note, NoteID(relativePath: "Pier.md"))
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

    /// M25-P1-2: a page that died cannot cancel its own runs, and it will number new ones from 1 again.
    func testThePageGoingAwayStopsEveryRunAndTellsNobody() async throws {
        let hanging = HangingProvider()
        let ai = runner(hanging)
        let running = Task { await ai.run(run()) }
        await hanging.started.wait()
        sent = []
        await ai.pageGone()
        await running.value
        XCTAssertEqual(sent, [], "the page that would hear it is gone")
    }

    func testAnOldRunEndingCannotClearANewRunWithTheSameNumber() async throws {
        let first = HangingProvider()
        let second = HangingProvider()
        var provider: any AIProvider = first
        let ai = AIRunner(provider: { provider }, send: { [weak self] in self?.sent.append($0) })
        let old = Task { await ai.run(run()) }
        await first.started.wait()
        await ai.pageGone()
        provider = second
        let new = Task { await ai.run(run()) }
        await second.started.wait()
        await old.value
        sent = []
        await ai.cancel(AICancel(run: 7))
        await new.value
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .cancelled)))], "Stop still reaches the new run")
    }

    func testTheHostSaysWhenThePageGoes() {
        let host = EditorHost(webRoot: FileManager.default.temporaryDirectory.appendingPathComponent("no-web-\(UUID().uuidString)"))
        var gone = 0
        host.onPageGone = { gone += 1 }
        host.webViewWebContentProcessDidTerminate(host.webView)
        XCTAssertEqual(gone, 1, "the web process died")
        host.reload(remoteImages: true)
        XCTAssertEqual(gone, 2, "a reload loses the page's runs too")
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

/// M25-P3-1: a stopped run logged 0 tokens and no cost, though the provider bills what went out and what came back.
@MainActor
final class StoppedRunLogTests: XCTestCase {
    func testAStoppedRunLogsAnEstimateMarkedAsOne() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("StoppedRunLogTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = folder.appendingPathComponent("ai-log.jsonl")
        let hanging = HangingProvider()
        let ai = AIRunner(provider: { hanging }, send: { _ in }, describe: { ("claude", .opus) }, log: AILog(file: file))
        let run = AIRun(run: 7, command: "ai.fixGrammar", scope: .selection, text: String(repeating: "teh note ", count: 40), detail: nil)
        let running = Task { await ai.run(run) }
        await hanging.started.wait()
        try await Task.sleep(for: .milliseconds(100))
        await ai.cancel(AICancel(run: 7))
        await running.value
        let line = try XCTUnwrap(String(contentsOf: file, encoding: .utf8).split(separator: "\n").last)
        let entry = try JSONDecoder().decode(AILogEntry.self, from: Data(line.utf8))
        let request = try XCTUnwrap(AICommand.request(for: run))
        let sent = request.instructions.utf8.count + request.task.utf8.count + run.text.utf8.count
        XCTAssertEqual(entry.finish, .cancelled)
        XCTAssertEqual(entry.estimated, true)
        XCTAssertEqual([entry.input, entry.output], [(sent + 3) / 4, 1], "\"Par\" came back, one token")
        XCTAssertNotNil(entry.cost)
    }
}
