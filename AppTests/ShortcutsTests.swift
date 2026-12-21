import AppIntents
import XCTest
@testable import Margin

/// M41.13: each App Intent's perform() against a temp notes folder, as Shortcuts and Spotlight run it.
@MainActor
final class ShortcutsTests: XCTestCase {
    private var root: URL!
    private var model: AppModel!
    private var editor: FakeEditor!
    private let storage = MemorySettings()
    private var shown = 0
    private var spotlit: [[String]] = []
    private let pier = NoteEntity(id: "Pier.md", title: "Pier")
    private let lamps = NoteEntity(id: "Lamps.md", title: "Lamps")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("ShortcutsTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try write("Pier.md", "# Pier\n\nThe pier runs forty metres into the bay.\n")
        try write("Lamps.md", "# Lamps\n\nThe lamps are lit at dusk.")
        try write("Private.md", "---\nai: false\n---\nThe pier key is under the mat.\n")
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        model.backupsBase = root.appendingPathExtension("backups")
        model.spotlight = { [weak self] added, removed, replacing in
            self?.spotlit.append((replacing ? ["replace"] : []) + added.map(\.id.relativePath).sorted() + removed.map { "-" + $0.relativePath }.sorted())
        }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        IntentNotes.model = model
        IntentNotes.showPanel = { [weak self] in self?.shown += 1 }
    }

    override func tearDown() async throws {
        IntentNotes.model = nil
        IntentNotes.showPanel = {}
        try? FileManager.default.removeItem(at: root)
    }

    private func write(_ name: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(name))
    }

    private func text(_ name: String) throws -> String {
        try String(contentsOf: root.appendingPathComponent(name), encoding: .utf8)
    }

    /// The value an intent returned, which its opaque result type hides from the caller.
    private func value<T: _IntentValue>(_ result: some IntentResult, _: T.Type) -> T? {
        (result as? IntentResultContainer<T, Never, Never, Never>)?.value
    }

    func testNewNoteWritesItsTextAtTheTopAndDoesNotOpenIt() async throws {
        let opened = model.openNote
        let intent = NewNoteIntent()
        intent.title = "Harbour"
        intent.text = "The harbour wall is old.\n"
        let result = try await intent.perform()
        XCTAssertEqual(value(result, NoteEntity.self), NoteEntity(id: "Harbour.md", title: "Harbour"))
        XCTAssertEqual(try text("Harbour.md"), "The harbour wall is old.\n")
        XCTAssertEqual(model.openNote, opened)
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["Harbour.md", "Lamps.md", "Pier.md", "Private.md"])
        intent.text = nil
        let got1 = value(try await intent.perform(), NoteEntity.self)
        XCTAssertEqual(got1, NoteEntity(id: "Harbour 2.md", title: "Harbour 2"))
        XCTAssertEqual(try text("Harbour 2.md"), "")
    }

    func testAppendPutsTheTextOnItsOwnLineAtTheEnd() async throws {
        let intent = AppendToNoteIntent()
        intent.note = lamps
        intent.text = "They go out at dawn."
        let got2 = value(try await intent.perform(), NoteEntity.self)
        XCTAssertEqual(got2, lamps)
        XCTAssertEqual(try text("Lamps.md"), "# Lamps\n\nThe lamps are lit at dusk.\nThey go out at dawn.\n")
        intent.note = pier
        intent.text = "- Paint the rail\n"
        _ = try await intent.perform()
        XCTAssertEqual(try text("Pier.md"), "# Pier\n\nThe pier runs forty metres into the bay.\n- Paint the rail\n")
    }

    /// The open note's unsaved text is saved first, and the page gets the note with the text at its end.
    func testAppendToTheOpenNoteKeepsWhatWasTypedInIt() async throws {
        await model.open(NoteID(relativePath: "Pier.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "Pier.md"), epoch: model.epoch, version: 1, text: "# Pier\n\nThe pier runs forty metres into the bay. Typed\n")
        let intent = AppendToNoteIntent()
        intent.note = pier
        intent.text = "Then west."
        _ = try await intent.perform()
        XCTAssertEqual(try text("Pier.md"), "# Pier\n\nThe pier runs forty metres into the bay. Typed\nThen west.\n")
        let applied = editor.sent.compactMap { message -> String? in
            if case .applyExternalText(let apply) = message { return apply.text }
            return nil
        }
        XCTAssertEqual(applied.last, "# Pier\n\nThe pier runs forty metres into the bay. Typed\nThen west.\n")
    }

    func testAppendToANoteThatIsGoneSaysSo() async throws {
        let intent = AppendToNoteIntent()
        intent.note = NoteEntity(id: "Gone.md", title: "Gone")
        intent.text = "x"
        do {
            _ = try await intent.perform()
            XCTFail("a gone note took the text")
        } catch {
            XCTAssertEqual(error.localizedDescription, "Margin could not read Gone.md.")
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Gone.md").path))
    }

    func testFindNotesAnswersTheNotesThatHoldTheWords() async throws {
        let intent = FindNotesIntent()
        intent.words = "dusk"
        let got3 = value(try await intent.perform(), [NoteEntity].self)
        XCTAssertEqual(got3, [lamps])
        intent.words = "bay"
        let got4 = value(try await intent.perform(), [NoteEntity].self)
        XCTAssertEqual(got4, [pier])
        let got7 = try await NoteQuery().entities(for: ["Pier.md", "Gone.md"])
        XCTAssertEqual(got7, [pier])
        let got8 = try await NoteQuery().entities(matching: "dusk")
        XCTAssertEqual(got8, [lamps])
    }

    func testOpenNoteOpensItInThePanel() async throws {
        let intent = OpenNoteIntent()
        intent.target = pier
        _ = try await intent.perform()
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Pier.md"))
        XCTAssertEqual(shown, 1)
    }

    func testAskAboutNotesRefusesWithAIOff() async throws {
        AppSettings(defaults: storage).aiChoice = .off
        model.aiProvider = { FakeProvider(events: [.text("never"), .finished(.done, nil)]) }
        let intent = AskAboutNotesIntent()
        intent.question = "How far does the pier run?"
        do {
            _ = try await intent.perform()
            XCTFail("it answered with AI off")
        } catch {
            XCTAssertEqual(error.localizedDescription, "AI is off in Settings.")
        }
    }

    func testAskAboutNotesAnswersFromTheNotesAIMayRead() async throws {
        AppSettings(defaults: storage).aiChoice = .onDevice
        let provider = RecordingProvider(events: [.text("It runs forty metres [[Pier#Pier]] \"forty metres\".\n"), .finished(.done, nil)])
        model.aiProvider = { provider }
        let intent = AskAboutNotesIntent()
        intent.question = "How far does the pier run?"
        let got5 = value(try await intent.perform(), String.self)
        XCTAssertEqual(got5, "It runs forty metres [[Pier#Pier]] \"forty metres\".")
        let request = try XCTUnwrap(provider.requests.first)
        XCTAssertEqual(request.task, "Answer this question using only the notes given. After each claim, cite its note as [[Note#Heading]] followed by a short exact quote in double quotes. If the notes do not answer it, say so. Question: How far does the pier run?")
        // The passage is its whole section, heading line and all, as the page sends it.
        XCTAssertEqual(request.text, "Note: Pier.md\nHeading: Pier\n# Pier\n\nThe pier runs forty metres into the bay.")
        XCTAssertFalse(request.text.contains("mat"), "a note kept out of AI went")
        XCTAssertEqual(provider.requests.count, 1)
    }

    /// M41.19: Ask About Notes runs the model `.margin/ai.json` names for it.
    func testAskAboutNotesRunsTheModelTheFolderNames() async throws {
        AppSettings(defaults: storage).aiChoice = .claude
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try write(".margin/ai.json", #"{"models": {"ai.ask": "claude-haiku-5-5"}}"#)
        let provider = RecordingProvider(events: [.text("Forty metres."), .finished(.done, nil)])
        model.aiProvider = { provider }
        let intent = AskAboutNotesIntent()
        intent.question = "How far does the pier run?"
        _ = try await intent.perform()
        XCTAssertEqual(provider.requests.first?.model, "claude-haiku-5-5")
    }

    /// M41.19: the page hears each command's own model and its price with the saved commands.
    func testThePageHearsEachCommandsModel() async throws {
        AppSettings(defaults: storage).aiChoice = .claude
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/commands"), withIntermediateDirectories: true)
        try write(".margin/ai.json", #"{"models": {"ai.summarize": "claude-haiku-5-5", "ai.shorten": "gpt-6-luna"}}"#)
        try write(".margin/commands/Tighten.md", "---\nmodel: claude-sonnet-5-5\n---\n# Tighten\n\nMake it tighter.\n")
        await model.sendSavedCommands()
        let sent = editor.sent.compactMap { message -> SavedCommands? in
            if case .savedCommands(let commands) = message { return commands }
            return nil
        }
        XCTAssertEqual(sent.last?.models, [
            CommandModel(command: "ai.saved.Tighten.md", model: "claude-sonnet-5-5", rates: AIPrices.rates(for: .sonnet)),
            CommandModel(command: "ai.summarize", model: "claude-haiku-5-5", rates: AIPrices.rates(for: .haiku)),
        ])
    }

    func testAskAboutNotesSaysWhenNoNoteHoldsTheWords() async throws {
        AppSettings(defaults: storage).aiChoice = .onDevice
        let provider = RecordingProvider(events: [.text("never"), .finished(.done, nil)])
        model.aiProvider = { provider }
        let intent = AskAboutNotesIntent()
        intent.question = "Where is the lighthouse?"
        let got6 = value(try await intent.perform(), String.self)
        XCTAssertEqual(got6, "No note AI may read holds the words of that question.")
        XCTAssertEqual(provider.requests.count, 0)
    }

    func testSpotlightHoldsEachNoteAsItComesAndGoes() async throws {
        // M41.F11: the first list after launch replaces what Spotlight held, so notes deleted while Margin was closed go.
        XCTAssertEqual(spotlit, [["replace", "Lamps.md", "Pier.md", "Private.md"]])
        let intent = NewNoteIntent()
        intent.title = "Harbour"
        _ = try await intent.perform()
        XCTAssertEqual(spotlit.last, ["Harbour.md"])
        try FileManager.default.removeItem(at: root.appendingPathComponent("Lamps.md"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Lamps.md").path], rescan: false))
        XCTAssertEqual(spotlit.last, ["-Lamps.md"])
        let set = pier.attributeSet
        XCTAssertEqual([set.title, set.displayName, set.contentDescription], ["Pier", "Pier", "Pier.md"])
    }

    func testTheShortcutsAreTheFiveIntents() {
        XCTAssertEqual(MarginShortcuts.appShortcuts.count, 5)
    }
}

/// A provider that keeps each request it was given.
private final class RecordingProvider: AIProvider, @unchecked Sendable {
    let events: [AIEvent]
    private(set) var requests: [AIRequest] = []

    init(events: [AIEvent]) {
        self.events = events
    }

    func availability() async -> AIUnavailable? {
        nil
    }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        requests.append(request)
        let events = events
        return AsyncThrowingStream { continuation in
            for event in events { continuation.yield(event) }
            continuation.finish()
        }
    }
}
