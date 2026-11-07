import XCTest
@testable import Margin

final class AIWorkspaceTests: XCTestCase {
    private var root: URL!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AIWorkspaceTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func write(_ name: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(".margin/\(name)"))
    }

    private func note(_ path: String) -> NoteID { NoteID(relativePath: path) }

    func testNoFilesMeansNoRules() {
        XCTAssertEqual(AIWorkspace.read(root: root), AIWorkspace())
    }

    func testAGoodFolderIsRead() throws {
        try write("ai.md", "Write for engineers.\n")
        try write("ai.json", #"{"exclude": ["Private", "Journal/Secret/"]}"#)
        XCTAssertEqual(AIWorkspace.read(root: root), AIWorkspace(instructions: "Write for engineers.\n", excluded: ["Private", "Journal/Secret"]))
    }

    func testAnEmptyInstructionsFileIsNoInstructions() throws {
        try write("ai.md", "  \n")
        XCTAssertNil(AIWorkspace.read(root: root).instructions)
    }

    func testABadFileSaysWhy() throws {
        for (text, reason) in [
            ("not json", ".margin/ai.json is not valid JSON."),
            (#"{"exclude": "Private"}"#, ".margin/ai.json needs exclude to be a list of folders."),
            (#"{"exclude": [1]}"#, ".margin/ai.json needs exclude to be a list of folders."),
        ] {
            try write("ai.json", text)
            XCTAssertEqual(AIWorkspace.read(root: root).problem, reason, text)
        }
    }

    /// A misspelled key would otherwise let the folder it names through.
    func testAFieldMarginDoesNotKnowPausesEveryRun() throws {
        try write("ai.json", #"{"excludes": ["Private"]}"#)
        XCTAssertEqual(AIWorkspace.read(root: root).problem, ".margin/ai.json has a field Margin does not know: excludes.")
    }

    func testAFileThatCannotBeOpenedSaysSo() throws {
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/ai.json"), withIntermediateDirectories: true)
        XCTAssertEqual(AIWorkspace.read(root: root).problem, ".margin/ai.json could not be read.")
    }

    func testFoldersReadTheSameHoweverTheyAreWritten() throws {
        try write("ai.json", #"{"exclude": ["./Private/", "/Journal", "", "/"]}"#)
        XCTAssertEqual(AIWorkspace.read(root: root).excluded, ["Private", "Journal"])
    }

    func testAnEmptyFileOfRulesExcludesNothing() throws {
        try write("ai.json", "{}")
        XCTAssertEqual(AIWorkspace.read(root: root), AIWorkspace())
    }

    /// The file may be what keeps a note out, so a broken one stops every run.
    func testABadFilePausesEveryRun() throws {
        try write("ai.json", "not json")
        XCTAssertEqual(AIWorkspace.read(root: root).refusal(note: note("Plan.md"), text: "words"), "AI is paused for this folder. .margin/ai.json is not valid JSON.")
    }

    func testAnExcludedFolderRefusesAndNamesIt() {
        let workspace = AIWorkspace(excluded: ["Private"])
        XCTAssertEqual(workspace.refusal(note: note("Private/Plan.md"), text: "words"), "Private is kept out of AI by .margin/ai.json.")
        XCTAssertEqual(workspace.refusal(note: note("Private/Deep/Plan.md"), text: "words"), "Private is kept out of AI by .margin/ai.json.")
    }

    func testAFolderMatchesWholeNamesInAnyCase() {
        let workspace = AIWorkspace(excluded: ["Private"])
        XCTAssertNil(workspace.refusal(note: note("PrivateNotes/Plan.md"), text: "words"))
        XCTAssertNil(workspace.refusal(note: note("Plan.md"), text: "words"))
        XCTAssertNotNil(workspace.refusal(note: note("private/Plan.md"), text: "words"), "this Mac's folders ignore case")
    }

    func testAFolderNamedWithAnAccentMatchesEitherForm() {
        XCTAssertNotNil(AIWorkspace(excluded: ["Cafe\u{301}"]).refusal(note: note("Caf\u{E9}/Plan.md"), text: "words"))
    }

    func testANoteThatOptsOutRefuses() {
        XCTAssertEqual(AIWorkspace().refusal(note: note("Plan.md"), text: "---\nai: false\n---\nwords"), "This note says ai: false, so it stays out of AI.")
    }

    func testFrontMatterAloneCounts() {
        for (text, out) in [
            ("---\nai: false\n---\nwords", true),
            ("---\ntitle: x\nai: no\n---\n", true),
            ("---\nAI: FALSE\n---\n", true),
            ("---\nai: \"false\"\n---\n", true),
            ("---\r\nai: false\r\n---\r\nwords", true),
            ("---\nai: false # private\n---\n", true),
            ("---\nai: off\n---\n", true),
            ("--- \nai: false\n---  \n", true),
            ("+++\nai = false\n+++\nwords", true),
            ("+++\nai: false\n+++\n", false),
            ("---\nai = false\n---\n", false),
            ("---\nairline: false\n---\n", false),
            ("---\nai: true\n---\n", false),
            ("ai: false\n", false),
            ("words\n---\nai: false\n---\n", false),
            ("---\ntitle: x\n---\nai: false\n", false),
            ("---\nai: false\n", false),
            ("", false),
        ] as [(String, Bool)] {
            XCTAssertEqual(AIWorkspace.optsOut(text), out, text)
        }
    }

    func testOnlyAClosedFenceOnTheFirstLineOptsANoteOut() {
        for text in ["---\nai: false\n---", "---\nai: false\n---\nBody.\n", "+++\nai = false\n+++\n", "  ---  \nai: false\n---\n", "---\r\nai: false\r\n---\r\n", "---\ntitle: x\nAI: No # kept\n---\n"] {
            XCTAssertTrue(AIWorkspace.optsOut(text), text)
        }
        for text in ["", "---", "---\nai: false\n", "\n---\nai: false\n---\n", "Body\n---\nai: false\n---\n", "---\nai: true\n---\n", "+++\nai: false\n+++\n", "---\nai: false\n+++\n"] {
            XCTAssertFalse(AIWorkspace.optsOut(text), text)
        }
    }

    func testAnOpenNoteWithNoRulesIsFine() {
        XCTAssertNil(AIWorkspace().refusal(note: note("Plan.md"), text: "words"))
    }
}

@MainActor
final class AIPreparationTests: XCTestCase {
    private var sent: [NativeToWeb] = []
    private let run = AIRun(run: 7, command: "ai.rewrite", scope: .selection, text: "words")

    func testARefusedRunReachesNoProviderAndSaysWhy() async {
        let provider = RecordingProvider()
        let ai = AIRunner(provider: { provider }, send: { [weak self] in self?.sent.append($0) }, prepare: { _ in .refused("Private is kept out of AI by .margin/ai.json.") })
        await ai.run(run)
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .failed, reason: "Private is kept out of AI by .margin/ai.json.")))])
        XCTAssertEqual(provider.requests.value, [])
    }

    func testTheProjectsNotesGoWithTheRequest() async throws {
        let provider = RecordingProvider()
        let project = AIContextNote(title: "Project instructions", text: "Write for engineers.")
        await AIRunner(provider: { provider }, send: { _ in }, prepare: { _ in .ready([project]) }).run(run)
        XCTAssertEqual(provider.requests.value.first?.context, [project])
    }

    func testTheModelPreparesFromTheOpenNoteAndTheFolder() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("AIPreparationTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Private"), withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        try Data("Write for engineers.\n".utf8).write(to: root.appendingPathComponent(".margin/ai.md"))
        try Data(#"{"exclude": ["Private"]}"#.utf8).write(to: root.appendingPathComponent(".margin/ai.json"))
        try Data("open words\n".utf8).write(to: root.appendingPathComponent("Open.md"))
        try Data("---\nai: false\n---\nkept out\n".utf8).write(to: root.appendingPathComponent("Out.md"))
        try Data("hidden\n".utf8).write(to: root.appendingPathComponent("Private/Plan.md"))
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.open(NoteID(relativePath: "Open.md"))
        var prepared = await model.aiPreparation()
        XCTAssertEqual(prepared, .ready([AIContextNote(title: "Project instructions", text: "Write for engineers.\n")]))
        await model.open(NoteID(relativePath: "Out.md"))
        prepared = await model.aiPreparation()
        XCTAssertEqual(prepared, .refused("This note says ai: false, so it stays out of AI."))
        await model.open(NoteID(relativePath: "Private/Plan.md"))
        prepared = await model.aiPreparation()
        XCTAssertEqual(prepared, .refused("Private is kept out of AI by .margin/ai.json."))
    }

    /// The page cancels while native reads the rules, so nothing may leave after that.
    func testACancelDuringTheChecksStopsTheRun() async {
        let provider = RecordingProvider()
        let gate = Gate()
        let ai = AIRunner(provider: { provider }, send: { [weak self] in self?.sent.append($0) }, prepare: { _ in await gate.wait(); return .ready([]) })
        let running = Task { await ai.run(run) }
        await gate.reached()
        await ai.cancel(AICancel(run: 7))
        gate.open()
        await running.value
        XCTAssertEqual(provider.requests.value, [])
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .cancelled)))])
    }

    func testAPageThatDiesDuringTheChecksStopsTheRun() async {
        let provider = RecordingProvider()
        let gate = Gate()
        let ai = AIRunner(provider: { provider }, send: { [weak self] in self?.sent.append($0) }, prepare: { _ in await gate.wait(); return .ready([]) })
        let running = Task { await ai.run(run) }
        await gate.reached()
        await ai.pageGone()
        gate.open()
        await running.value
        XCTAssertEqual(provider.requests.value, [])
        XCTAssertEqual(sent, [])
    }

    func testARefusalBeatsAProviderThatCannotRun() async {
        let ai = AIRunner(provider: { RecordingProvider(unavailable: .noKey) }, send: { [weak self] in self?.sent.append($0) }, prepare: { _ in .refused("kept out") })
        await ai.run(run)
        XCTAssertEqual(sent, [.aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .failed, reason: "kept out")))])
    }

    func testTheReplyCountsTheContextAndNamesTheRefusal() {
        XCTAssertEqual(AIPreparation.ready([AIContextNote(title: "Project instructions", text: "Write for café owners.\n")]).reply, AIPrepared(context: [AIPreparedContext(title: "Project instructions", words: 4, bytes: 24)]))
        XCTAssertEqual(AIPreparation.refused("kept out").reply, AIPrepared(refusal: "kept out", context: []))
    }

    func testANoteThatOptedOutSecondsAgoCounts() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("AIPreparationTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        try Data("words\n".utf8).write(to: root.appendingPathComponent("Open.md"))
        let editor = FakeEditor()
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.open(NoteID(relativePath: "Open.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "Open.md"), epoch: model.epoch, version: 1, text: "---\nai: false\n---\nwords\n")
        let prepared = await model.aiPreparation()
        XCTAssertEqual(prepared, .refused("This note says ai: false, so it stays out of AI."))
    }

    func testWithNoNoteOpenARunRefuses() async {
        let prepared = await AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings())).aiPreparation()
        XCTAssertEqual(prepared, .refused("Open a note first."))
    }
}

/// Holds a check open until the test lets it go.
@MainActor private final class Gate {
    private var entered: CheckedContinuation<Void, Never>?
    private var held: CheckedContinuation<Void, Never>?
    private var isIn = false

    func wait() async {
        isIn = true
        entered?.resume()
        entered = nil
        await withCheckedContinuation { held = $0 }
    }

    func reached() async {
        if isIn { return }
        await withCheckedContinuation { entered = $0 }
    }

    func open() {
        held?.resume()
        held = nil
    }
}

/// Keeps every request it gets.
private final class RecordingProvider: AIProvider, @unchecked Sendable {
    final class Requests: @unchecked Sendable {
        private let lock = NSLock()
        private var list: [AIRequest] = []
        var value: [AIRequest] { lock.withLock { list } }
        func add(_ request: AIRequest) { lock.withLock { list.append(request) } }
    }

    let requests = Requests()
    private let unavailable: AIUnavailable?

    init(unavailable: AIUnavailable? = nil) {
        self.unavailable = unavailable
    }

    func availability() async -> AIUnavailable? { unavailable }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        requests.add(request)
        return AsyncThrowingStream { continuation in
            continuation.yield(.finished(.done, nil))
            continuation.finish()
        }
    }
}
