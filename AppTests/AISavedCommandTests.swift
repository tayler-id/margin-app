import XCTest
@testable import Margin

final class AISavedCommandTests: XCTestCase {
    private var root: URL!
    private var folder: URL { root.appendingPathComponent(".margin/commands") }

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AISavedCommandTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func write(_ name: String, _ data: Data) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try data.write(to: folder.appendingPathComponent(name))
    }

    func testAGoodFileIsATitleAndAPrompt() {
        XCTAssertEqual(AISavedCommand.parse(file: "Haiku.md", text: "# Make a Haiku\n\nTurn this into a haiku.\n\nKeep it to three lines.\n"), AISavedCommand(file: "Haiku.md", title: "Make a Haiku", prompt: "Turn this into a haiku.\n\nKeep it to three lines."))
    }

    func testBlankLinesAndWindowsEndingsDoNotMatter() {
        XCTAssertEqual(AISavedCommand.parse(file: "H.md", text: "\n\n#  Spaced  \r\n\r\nPrompt\r\n"), AISavedCommand(file: "H.md", title: "Spaced", prompt: "Prompt"))
    }

    func testABrokenFileSaysWhyAndGoesByItsName() {
        for (text, problem) in [
            ("Turn this into a haiku.\n", "Haiku.md needs a # title on its first line."),
            ("## Too deep\n\nPrompt\n", "Haiku.md needs a # title on its first line."),
            ("#\n\nPrompt\n", "Haiku.md needs a # title on its first line."),
            ("#   \n\nPrompt\n", "Haiku.md needs a # title on its first line."),
            ("", "Haiku.md needs a # title on its first line."),
            ("# Title\n", "Haiku.md has no prompt under its title."),
            ("# Title\n\n  \n", "Haiku.md has no prompt under its title."),
        ] as [(String, String)] {
            XCTAssertEqual(AISavedCommand.parse(file: "Haiku.md", text: text), AISavedCommand(file: "Haiku.md", title: "Haiku.md (broken)", prompt: "", problem: problem), text)
        }
    }

    func testAFileThatIsNotTextSaysSo() throws {
        try write("Bad.md", Data([0xFF, 0xFE, 0x00, 0xD8]))
        XCTAssertEqual(AISavedCommand.read(root: root), [AISavedCommand(file: "Bad.md", title: "Bad.md (broken)", prompt: "", problem: "Bad.md is not UTF-8 text.")])
    }

    func testNoFolderIsNoCommands() {
        XCTAssertEqual(AISavedCommand.read(root: root), [])
    }

    func testOnlyMarkdownFilesCount_inNameOrder() throws {
        try write("b.md", Data("# Bee\n\nB\n".utf8))
        try write("a.MD", Data("# Ant\n\nA\n".utf8))
        try write("notes.txt", Data("# Text\n\nT\n".utf8))
        try write(".hidden.md", Data("# Hidden\n\nH\n".utf8))
        try FileManager.default.createDirectory(at: folder.appendingPathComponent("sub.md"), withIntermediateDirectories: true)
        XCTAssertEqual(AISavedCommand.read(root: root).map(\.title), ["Ant", "Bee"])
    }

    func testTheRowCarriesItsIdAndAnyProblem() {
        let broken = AISavedCommand.parse(file: "Haiku.md", text: "words")
        XCTAssertEqual(broken.row, SavedCommandRow(id: "ai.saved.Haiku.md", title: "Haiku.md (broken)", problem: "Haiku.md needs a # title on its first line."))
    }
}

@MainActor
final class AISavedRunTests: XCTestCase {
    private var sent: [NativeToWeb] = []
    private let haiku = AISavedCommand(file: "Haiku.md", title: "Make a Haiku", prompt: "Turn this into a haiku.")

    private func runner(_ saved: AISavedCommand?, provider: RecordingRequests) -> AIRunner {
        AIRunner(provider: { provider }, send: { [weak self] in self?.sent.append($0) }, saved: { _ in saved })
    }

    private func run(_ command: String) -> AIRun { AIRun(run: 7, command: command, scope: .selection, text: "words") }

    func testASavedCommandsPromptIsTheTask() async {
        let provider = RecordingRequests()
        await runner(haiku, provider: provider).run(run("ai.saved.Haiku.md"))
        XCTAssertEqual(provider.requests.value, [AIRequest(instructions: AICommand.instructions, context: [], task: "Turn this into a haiku.", text: "words")])
    }

    func testABrokenFileIsRefusedWithItsReason() async {
        let provider = RecordingRequests()
        await runner(AISavedCommand.parse(file: "Haiku.md", text: "words"), provider: provider).run(run("ai.saved.Haiku.md"))
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .failed, reason: "Haiku.md needs a # title on its first line.")))])
        XCTAssertEqual(provider.requests.value, [])
    }

    func testAFileGoneSinceTheListCameIsRefused() async {
        let provider = RecordingRequests()
        await runner(nil, provider: provider).run(run("ai.saved.Gone.md"))
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .failed, reason: "Margin does not know that command.")))])
    }

    func testTheModelSendsTheFoldersCommandsAndReadsOneFresh() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("AISavedRunTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/commands"), withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        let file = root.appendingPathComponent(".margin/commands/Haiku.md")
        try Data("# Make a Haiku\n\nOld prompt\n".utf8).write(to: file)
        let editor = FakeEditor()
        let settings = AppSettings(defaults: MemorySettings())
        settings.aiChoice = .onDevice
        let model = AppModel(editor: editor, settings: settings)
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        XCTAssertEqual(editor.sent.last { if case .savedCommands = $0 { true } else { false } }, .savedCommands(SavedCommands(list: [SavedCommandRow(id: "ai.saved.Haiku.md", title: "Make a Haiku")])))
        try Data("# Make a Haiku\n\nNew prompt\n".utf8).write(to: file)
        let fresh = await model.savedCommand("ai.saved.Haiku.md")
        XCTAssertEqual(fresh?.prompt, "New prompt")
        let missing = await model.savedCommand("ai.saved.Gone.md")
        XCTAssertNil(missing)
    }

    func testAFileAddedToTheFolderReachesThePage() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("AISavedRunTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/commands"), withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        let editor = FakeEditor()
        let settings = AppSettings(defaults: MemorySettings())
        settings.aiChoice = .onDevice
        let model = AppModel(editor: editor, settings: settings)
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        try Data("# Late\n\nPrompt\n".utf8).write(to: root.appendingPathComponent(".margin/commands/Late.md"))
        let wanted = NativeToWeb.savedCommands(SavedCommands(list: [SavedCommandRow(id: "ai.saved.Late.md", title: "Late")]))
        for _ in 0..<100 where !editor.sent.contains(wanted) { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(editor.sent.contains(wanted))
        await model.stopWatching()
    }

    func testWithAIOffNothingIsReadOrSent() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("AISavedRunTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/commands"), withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        try Data("# Make a Haiku\n\nPrompt\n".utf8).write(to: root.appendingPathComponent(".margin/commands/Haiku.md"))
        let editor = FakeEditor()
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.sendSavedCommands()
        XCTAssertFalse(editor.sent.contains { if case .savedCommands = $0 { true } else { false } })
    }

    func testASwitchToAFolderWithNoneClearsTheList() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("AISavedRunTests-\(UUID().uuidString)")
        let empty = root.appendingPathExtension("empty")
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/commands"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: empty, withIntermediateDirectories: true)
        addTeardownBlock {
            try? FileManager.default.removeItem(at: root)
            try? FileManager.default.removeItem(at: empty)
        }
        try Data("# Make a Haiku\n\nPrompt\n".utf8).write(to: root.appendingPathComponent(".margin/commands/Haiku.md"))
        let editor = FakeEditor()
        let settings = AppSettings(defaults: MemorySettings())
        settings.aiChoice = .onDevice
        let model = AppModel(editor: editor, settings: settings)
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        try await model.choose(empty, remember: false)
        XCTAssertEqual(editor.sent.last { if case .savedCommands = $0 { true } else { false } }, .savedCommands(SavedCommands(list: [])))
    }
}

/// Keeps every request it gets.
private final class RecordingRequests: AIProvider, @unchecked Sendable {
    final class Requests: @unchecked Sendable {
        private let lock = NSLock()
        private var list: [AIRequest] = []
        var value: [AIRequest] { lock.withLock { list } }
        func add(_ request: AIRequest) { lock.withLock { list.append(request) } }
    }

    let requests = Requests()

    func availability() async -> AIUnavailable? { nil }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        requests.add(request)
        return AsyncThrowingStream { continuation in
            continuation.yield(.finished(.done, nil))
            continuation.finish()
        }
    }
}
