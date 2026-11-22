import XCTest
@testable import Margin

/// M35.3: the page's runCode reaches the runner, and its answer comes back as the page reads it.
@MainActor
final class CodeRunTests: XCTestCase {
    private func model() -> AppModel {
        AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
    }

    func testARunAnswersWithTheProgramsOutput() async {
        let reply = await model().runCode(RunCode(run: 1, language: "python", text: "print(6 * 7)"))
        XCTAssertEqual(reply, CodeReply(stdout: "42\n", stderr: "", status: 0, stdoutCut: false, stderrCut: false, ms: reply.ms))
    }

    func testAStoppedRunSaysHowAndAMissingInterpreterSaysWhy() async throws {
        let model = model()
        model.codeRunner = CodeRunner(tools: CodeTools(developerFolder: { nil }, exists: { _ in false }), limit: .milliseconds(300))
        let python = await model.runCode(RunCode(run: 1, language: "python", text: "print(1)"))
        XCTAssertEqual(python, CodeReply(problem: "Python needs the Command Line Tools. Run xcode-select --install in Terminal."))
        let loop = await model.runCode(RunCode(run: 2, language: "zsh", text: "while true; do :; done"))
        XCTAssertEqual(loop.stopped, .clock)
        XCTAssertNil(loop.status)
    }

    func testStopCodeStopsTheRunItNames() async throws {
        let model = model()
        let running = Task { await model.runCode(RunCode(run: 9, language: "zsh", text: "sleep 20")) }
        try await Task.sleep(for: .milliseconds(500))
        await model.stopCode(StopCode(run: 9))
        let reply = await running.value
        XCTAssertEqual(reply.stopped, .user)
    }

    func testALanguageMarginDoesNotRunSaysWhich() async {
        let reply = await model().runCode(RunCode(run: 1, language: "ruby", text: "puts 1"))
        XCTAssertEqual(reply, CodeReply(problem: "Margin runs Python, JavaScript, shell and Swift blocks."))
    }
}
