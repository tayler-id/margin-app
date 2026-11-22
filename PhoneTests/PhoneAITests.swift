import XCTest
@testable import MarginPhone

/// M37.8: the page's AI commands on the phone, run by the on-device model through the Mac's own
/// `AIRunner`, behind a setting that starts off.
@MainActor
final class PhoneAITests: XCTestCase {
    private var root: URL!

    /// How many times the runner asked for the on-device model.
    private final class Calls: @unchecked Sendable {
        private let lock = NSLock()
        private var count = 0
        func add() { lock.withLock { count += 1 } }
        var total: Int { lock.withLock { count } }
    }

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PhoneAITests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("# Pier\n\nForty metres from the wall, with a ladder at the end.\n".utf8).write(to: root.appendingPathComponent("Pier.md"))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func setUpPhone(calls: Calls) async throws -> (PhoneEditor, PhoneModel, PhoneAI, NoteMeta) {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PhoneAITests-\(UUID().uuidString)"))
        PhoneEditor.prepare(defaults)
        let settings = AppSettings(defaults: defaults)
        let editor = PhoneEditor(webRoot: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web")), settings: settings)
        let model = PhoneModel(access: FolderAccess(defaults: defaults))
        try await model.open(root)
        let ai = PhoneAI(editor: editor, model: model, settings: settings, makeOnDevice: {
            calls.add()
            return FakeProvider(events: [.text("A pier forty metres long."), .finished(.done, nil)])
        }, availability: { nil })
        return (editor, model, ai, try XCTUnwrap(model.shown.first { $0.title == "Pier" }))
    }

    private func proposal(_ editor: PhoneEditor) async -> String {
        (try? await editor.host.webView.callAsyncJavaScript("return document.querySelector('.cm-proposal')?.textContent ?? ''", arguments: [:], contentWorld: .page)) as? String ?? ""
    }

    func testAISummarizeRunsOnTheOnDeviceModelAndTheReplyArrivesAsAProposal() async throws {
        let calls = Calls()
        let (editor, model, ai, pier) = try await setUpPhone(calls: calls)
        XCTAssertFalse(ai.isOn, "AI starts off on the phone")
        await ai.set(true)
        XCTAssertTrue(ai.isOn)
        _ = try await model.show(pier, in: editor)
        try await editor.host.send(.runCommand(RunCommand(name: "ai.summarize")))
        for _ in 0..<50 where !(await proposal(editor)).contains("A pier forty metres long.") { try await Task.sleep(for: .milliseconds(100)) }
        let shown = await proposal(editor)
        XCTAssertTrue(shown.contains("A pier forty metres long."), "the proposal reads \(shown)")
        XCTAssertEqual(calls.total, 1)
    }

    /// The phone has no palette key, so the bar's AI button opens the page's AI list.
    func testTheAIButtonOpensThePagesAIList() async throws {
        let (editor, model, ai, pier) = try await setUpPhone(calls: Calls())
        await ai.set(true)
        _ = try await model.show(pier, in: editor)
        try await editor.openAI()
        try await Task.sleep(for: .milliseconds(300))
        let rows = (try? await editor.host.webView.callAsyncJavaScript("return [...document.querySelectorAll('[role=option]')].map((row) => row.textContent ?? '').join('|')", arguments: [:], contentWorld: .page)) as? String ?? ""
        XCTAssertTrue(rows.contains("Summarize"), "the list holds the AI commands, \(rows)")
        XCTAssertFalse(rows.contains("Bullet list"), "and only those")
    }

    /// The folder's AI rules hold on the phone: a note with `ai: false` sends nothing to the model.
    func testANoteKeptOutOfAIReachesNoModel() async throws {
        try Data("---\nai: false\n---\n# Pier\n\nPrivate.\n".utf8).write(to: root.appendingPathComponent("Pier.md"))
        let calls = Calls()
        let (editor, model, ai, pier) = try await setUpPhone(calls: calls)
        await ai.set(true)
        _ = try await model.show(pier, in: editor)
        let prepared = await model.aiPreparation(for: nil)
        XCTAssertEqual(prepared, .refused("This note says ai: false, so it stays out of AI."))
        try? await editor.host.send(.runCommand(RunCommand(name: "ai.summarize")))
        try await Task.sleep(for: .milliseconds(1500))
        XCTAssertEqual(calls.total, 0)
    }

    func testWithAIOffTheCommandAsksNoModel() async throws {
        let calls = Calls()
        let (editor, model, _, pier) = try await setUpPhone(calls: calls)
        _ = try await model.show(pier, in: editor)
        try? await editor.host.send(.runCommand(RunCommand(name: "ai.summarize")))
        try await Task.sleep(for: .milliseconds(1500))
        XCTAssertEqual(calls.total, 0)
        let shown = await proposal(editor)
        XCTAssertFalse(shown.contains("A pier forty metres long."))
    }

    /// M37.F2: AI on this device stays off while the on-device model cannot run, and says why in the phone's words.
    func testAIStaysOffWhileTheModelCannotRunHere() async throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PhoneAITests-\(UUID().uuidString)"))
        let settings = AppSettings(defaults: defaults)
        let editor = PhoneEditor(webRoot: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web")), settings: settings)
        let model = PhoneModel(access: FolderAccess(defaults: defaults))
        let ai = PhoneAI(editor: editor, model: model, settings: settings, makeOnDevice: { FakeProvider(events: []) }, availability: { .appleIntelligenceOff })
        let on = await ai.set(true)
        XCTAssertFalse(on)
        XCTAssertFalse(ai.isOn)
        XCTAssertEqual(settings.aiChoice, .off)
        let reason = await ai.unavailable()
        XCTAssertEqual(reason, "Turn on Apple Intelligence in Settings to use AI on this iPhone.")
        let ready = PhoneAI(editor: editor, model: model, settings: settings, makeOnDevice: { FakeProvider(events: []) }, availability: { nil })
        let none = await ready.unavailable()
        XCTAssertNil(none, "a model that can run leaves the footer's own words")
        let turnedOn = await ready.set(true)
        XCTAssertTrue(turnedOn)
        let stillNone = await ready.unavailable()
        XCTAssertNil(stillNone, "with AI on the footer says nothing of a Mac")
    }
}
