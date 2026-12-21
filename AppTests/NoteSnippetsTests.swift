import XCTest
@testable import Margin

/// M18.5: the user's snippets are `<notes root>/.margin/snippets.json`. Native sends the file's
/// text and the page reads it.
@MainActor
final class NoteSnippetsTests: XCTestCase {
    private let good = #"{"version": 1, "snippets": [{"name": "Signature", "trigger": "sig", "body": "Best"}]}"#

    private func root(_ text: String? = nil) throws -> URL {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteSnippetsTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        if let text { try Data(text.utf8).write(to: file(in: root)) }
        return root
    }

    private func file(in root: URL) -> URL {
        root.appendingPathComponent(".margin/snippets.json")
    }

    func testTheFilesTextIsReadAsItIs() throws {
        let root = try root(good + "\n")
        XCTAssertEqual(NoteSnippets.read(root: root), SnippetsFile(text: good + "\n"))
    }

    func testAFolderWithNoFileHasNeitherTextNorAProblem() throws {
        XCTAssertEqual(NoteSnippets.read(root: try root()), SnippetsFile())
    }

    func testAFileThatIsNotUTF8IsAProblemThatSaysSo() throws {
        let root = try root()
        try Data([0xFF, 0xFE, 0x41, 0xD8]).write(to: file(in: root))
        XCTAssertEqual(NoteSnippets.read(root: root), SnippetsFile(problem: "It is not UTF-8 text."))
    }

    func testAFolderNamedLikeTheFileIsAProblemThatSaysSo() throws {
        let root = try root()
        try FileManager.default.createDirectory(at: file(in: root), withIntermediateDirectories: true)
        XCTAssertEqual(NoteSnippets.read(root: root), SnippetsFile(problem: "It is a folder, not a file."))
    }

    func testAFileThatCannotBeReadIsAProblemThatSaysSo() throws {
        let root = try root(good)
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: file(in: root).path)
        addTeardownBlock { [path = file(in: root).path] in try? FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: path) }
        XCTAssertEqual(NoteSnippets.read(root: root), SnippetsFile(problem: "Margin could not read it."))
    }

    func testAFileOverOneMegabyteIsNotReadAndSaysSo() throws {
        let root = try root()
        try Data(repeating: 0x20, count: NoteSnippets.limit).write(to: file(in: root))
        XCTAssertEqual(NoteSnippets.read(root: root), SnippetsFile(text: String(repeating: " ", count: NoteSnippets.limit)), "exactly the limit is read")
        try Data(repeating: 0x20, count: NoteSnippets.limit + 1).write(to: file(in: root))
        XCTAssertEqual(NoteSnippets.read(root: root), SnippetsFile(problem: "It is larger than 1 MB."))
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

    func testAnOlderReadThatFinishesLateDoesNotReplaceANewerOne() async throws {
        let root = try root()
        let editor = FakeEditor()
        let model = model(editor, at: root)
        try await model.choose(root, remember: false)
        await model.stopWatching()
        let calls = Calls()
        let gate = DispatchSemaphore(value: 0)
        model.readSnippets = { _ in
            guard calls.next() == 1 else { return SnippetsFile(text: "new") }
            gate.wait()
            return SnippetsFile(text: "old")
        }
        async let first: Void = model.sendSnippets()
        while calls.made < 1 { try await Task.sleep(for: .milliseconds(5)) }
        await model.sendSnippets()
        gate.signal()
        await first
        XCTAssertEqual(snippetsSent(editor), [.snippets(SnippetsFile(text: "new"))], "the read that began first is dropped")
    }

    func testMovingTheMarginFolderAwayClearsThePage() async throws {
        let root = try root(good)
        let editor = FakeEditor()
        let model = model(editor, at: root)
        try await model.choose(root, remember: false)
        try FileManager.default.moveItem(at: root.appendingPathComponent(".margin"), to: root.appendingPathComponent(".margin-old"))
        let wanted = NativeToWeb.snippets(SnippetsFile())
        for _ in 0..<100 where !editor.sent.contains(wanted) { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(editor.sent.contains(wanted))
        await model.stopWatching()
    }

    private func model(_ editor: FakeEditor, at root: URL) -> AppModel {
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        return model
    }

    private func snippetsSent(_ editor: FakeEditor) -> [NativeToWeb] {
        editor.sent.filter { if case .snippets = $0 { true } else { false } }
    }

    func testTheModelSendsTheFileWhenTheFolderOpensAndNothingForAFolderWithNone() async throws {
        let with = try root(good)
        let editor = FakeEditor()
        let model = model(editor, at: with)
        try await model.choose(with, remember: false)
        XCTAssertEqual(snippetsSent(editor), [.snippets(SnippetsFile(text: good))])
        await model.stopWatching()

        let bare = FakeEditor()
        let other = self.model(bare, at: with)
        try await other.choose(try root(), remember: false)
        XCTAssertEqual(snippetsSent(bare), [])
        await other.stopWatching()
    }

    func testAFolderWithNoFileClearsWhatThePageHeldFromTheLastFolderOnce() async throws {
        let first = try root(good)
        let second = try root()
        let editor = FakeEditor()
        let model = model(editor, at: first)
        try await model.choose(first, remember: false)
        try await model.choose(second, remember: false)
        await model.sendSnippets()
        XCTAssertEqual(snippetsSent(editor), [.snippets(SnippetsFile(text: good)), .snippets(SnippetsFile())])
        await model.stopWatching()
    }

    func testAChangeToTheFileReachesThePage() async throws {
        let root = try root(good)
        let editor = FakeEditor()
        let model = model(editor, at: root)
        try await model.choose(root, remember: false)
        try Data("{ not json".utf8).write(to: file(in: root))
        let wanted = NativeToWeb.snippets(SnippetsFile(text: "{ not json"))
        for _ in 0..<100 where !editor.sent.contains(wanted) { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(editor.sent.contains(wanted), "the page reads the text and says what is wrong with it")
        await model.stopWatching()
    }

    func testAReloadedPageGetsTheFileAgainAndAPageWithNoneGetsNothing() async throws {
        let root = try root(good)
        let editor = FakeEditor()
        let model = model(editor, at: root)
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent.removeAll()
        await model.sendSnippets()
        XCTAssertEqual(editor.sent, [], "the page already holds this file")
        await model.sendSnippets(reloaded: true)
        XCTAssertEqual(editor.sent, [.snippets(SnippetsFile(text: good))])
        try FileManager.default.removeItem(at: file(in: root))
        editor.sent.removeAll()
        await model.sendSnippets(reloaded: true)
        XCTAssertEqual(editor.sent, [], "the reloaded page holds none, so there is nothing to clear")
    }
}
