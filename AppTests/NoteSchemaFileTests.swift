import XCTest
@testable import Margin

/// M21.3: the naming convention and the field groups are `<notes root>/.margin/schema.json`. Native
/// sends the file's text and the page reads it, as it does for the snippets file.
@MainActor
final class NoteSchemaFileTests: XCTestCase {
    private let good = #"{"version": 1, "naming": {"pk": "{table}_pkey"}}"#

    private func root(_ text: String? = nil) throws -> URL {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteSchemaFileTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        if let text { try Data(text.utf8).write(to: file(in: root)) }
        return root
    }

    private func file(in root: URL) -> URL {
        root.appendingPathComponent(".margin/schema.json")
    }

    func testAGoodFilesTextIsReadAsItIs() throws {
        XCTAssertEqual(NoteSchemaFile.read(root: try root(good + "\n")), SnippetsFile(text: good + "\n"))
    }

    func testAMissingFileHasNeitherTextNorAProblem() throws {
        XCTAssertEqual(NoteSchemaFile.read(root: try root()), SnippetsFile())
    }

    func testABadFileIsAProblemThatSaysWhatIsWrong() throws {
        let notText = try root()
        try Data([0xFF, 0xFE, 0x41, 0xD8]).write(to: file(in: notText))
        XCTAssertEqual(NoteSchemaFile.read(root: notText), SnippetsFile(problem: "It is not UTF-8 text."))

        let folder = try root()
        try FileManager.default.createDirectory(at: file(in: folder), withIntermediateDirectories: true)
        XCTAssertEqual(NoteSchemaFile.read(root: folder), SnippetsFile(problem: "It is a folder, not a file."))

        let large = try root()
        try Data(repeating: 0x20, count: NoteSnippets.limit + 1).write(to: file(in: large))
        XCTAssertEqual(NoteSchemaFile.read(root: large), SnippetsFile(problem: "It is larger than 1 MB."))
    }

    func testTheSnippetsFileIsNotTakenForTheSchemaFile() throws {
        let root = try root()
        try Data("{}".utf8).write(to: root.appendingPathComponent(".margin/snippets.json"))
        XCTAssertEqual(NoteSchemaFile.read(root: root), SnippetsFile())
    }

    private func model(_ editor: FakeEditor, at root: URL) -> AppModel {
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        return model
    }

    private func schemaSent(_ editor: FakeEditor) -> [NativeToWeb] {
        editor.sent.filter { if case .schemaConfig = $0 { true } else { false } }
    }

    func testTheModelSendsTheFileWhenTheFolderOpensAndNothingForAFolderWithNone() async throws {
        let with = try root(good)
        let editor = FakeEditor()
        let model = model(editor, at: with)
        try await model.choose(with, remember: false)
        XCTAssertEqual(schemaSent(editor), [.schemaConfig(SnippetsFile(text: good))])
        await model.stopWatching()

        let bare = FakeEditor()
        let other = self.model(bare, at: with)
        try await other.choose(try root(), remember: false)
        XCTAssertEqual(schemaSent(bare), [])
        await other.stopWatching()
    }

    func testAFolderWithNoFileClearsWhatThePageHeldFromTheLastFolderOnce() async throws {
        let first = try root(good)
        let second = try root()
        let editor = FakeEditor()
        let model = model(editor, at: first)
        try await model.choose(first, remember: false)
        try await model.choose(second, remember: false)
        await model.sendSchemaConfig()
        XCTAssertEqual(schemaSent(editor), [.schemaConfig(SnippetsFile(text: good)), .schemaConfig(SnippetsFile())])
        await model.stopWatching()
    }

    func testAChangeToTheFileReachesThePage() async throws {
        let root = try root(good)
        let editor = FakeEditor()
        let model = model(editor, at: root)
        try await model.choose(root, remember: false)
        try Data("{ not json".utf8).write(to: file(in: root))
        let wanted = NativeToWeb.schemaConfig(SnippetsFile(text: "{ not json"))
        for _ in 0..<100 where !editor.sent.contains(wanted) { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(editor.sent.contains(wanted), "the page reads the text and says what is wrong with it")
        await model.stopWatching()
    }

    func testMovingTheMarginFolderAwayClearsThePage() async throws {
        let root = try root(good)
        let editor = FakeEditor()
        let model = model(editor, at: root)
        try await model.choose(root, remember: false)
        try FileManager.default.moveItem(at: root.appendingPathComponent(".margin"), to: root.appendingPathComponent(".margin-old"))
        let wanted = NativeToWeb.schemaConfig(SnippetsFile())
        for _ in 0..<100 where !editor.sent.contains(wanted) { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(editor.sent.contains(wanted))
        await model.stopWatching()
    }

    func testAReloadedPageGetsTheFileAgainAndAPageThatHoldsItGetsNothing() async throws {
        let root = try root(good)
        let editor = FakeEditor()
        let model = model(editor, at: root)
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent.removeAll()
        await model.sendSchemaConfig()
        XCTAssertEqual(editor.sent, [], "the page already holds this file")
        await model.sendSchemaConfig(reloaded: true)
        XCTAssertEqual(editor.sent, [.schemaConfig(SnippetsFile(text: good))])
    }

    func testAnOlderReadThatFinishesLateDoesNotReplaceANewerOne() async throws {
        let root = try root()
        let editor = FakeEditor()
        let model = model(editor, at: root)
        try await model.choose(root, remember: false)
        await model.stopWatching()
        let calls = Calls()
        let gate = DispatchSemaphore(value: 0)
        model.readSchemaFile = { _ in
            guard calls.next() == 1 else { return SnippetsFile(text: "new") }
            gate.wait()
            return SnippetsFile(text: "old")
        }
        async let first: Void = model.sendSchemaConfig()
        while calls.made < 1 { try await Task.sleep(for: .milliseconds(5)) }
        await model.sendSchemaConfig()
        gate.signal()
        await first
        XCTAssertEqual(schemaSent(editor), [.schemaConfig(SnippetsFile(text: "new"))], "the read that began first is dropped")
    }

    /// Counts calls from any thread, for a reader a test swaps in.
    private final class Calls: @unchecked Sendable {
        private let lock = NSLock()
        private var count = 0
        func next() -> Int {
            lock.lock()
            defer { lock.unlock() }
            count += 1
            return count
        }
        var made: Int {
            lock.lock()
            defer { lock.unlock() }
            return count
        }
    }
}
