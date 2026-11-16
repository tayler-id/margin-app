import XCTest
@testable import Margin

/// M32.7: `.margin/hooks.json` names the commands that run on save and on open. Native sends the
/// file's text, as it sends the snippets file, and the page reads it and runs the hooks.
@MainActor
final class NoteHooksTests: XCTestCase {
    private let good = #"{"save": "editor.formatDocument", "open": "editor.foldSection"}"#

    private func root(_ text: String? = nil) throws -> URL {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteHooksTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        if let text { try Data(text.utf8).write(to: root.appendingPathComponent(".margin/hooks.json")) }
        return root
    }

    private func model(_ editor: FakeEditor, at root: URL) -> AppModel {
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        return model
    }

    private func hooksSent(_ editor: FakeEditor) -> [NativeToWeb] {
        editor.sent.filter { if case .hooks = $0 { true } else { false } }
    }

    func testTheFileIsReadAsItIsAndAFolderInItsPlaceIsAProblem() throws {
        XCTAssertEqual(NoteHooks.read(root: try root(good + "\n")), SnippetsFile(text: good + "\n"))
        XCTAssertEqual(NoteHooks.read(root: try root()), SnippetsFile())
        let folder = try root()
        try FileManager.default.createDirectory(at: folder.appendingPathComponent(".margin/hooks.json"), withIntermediateDirectories: true)
        XCTAssertEqual(NoteHooks.read(root: folder), SnippetsFile(problem: "It is a folder, not a file."))
    }

    func testOnlyAnEventOnTheHooksFileSendsItAgain() {
        XCTAssertTrue(NoteHooks.touched(["/Notes/A.md", "/Notes/.margin/hooks.json"]))
        XCTAssertFalse(NoteHooks.touched(["/Notes/.margin/hooks.json.sb-1234", "/Notes/hooks.json", "/Notes/.margin/snippets.json", "/Notes/Old/.margin-hooks.json"]))
    }

    func testTheModelSendsTheFileWhenTheFolderOpensAndAgainToAPageThatReloaded() async throws {
        let root = try root(good)
        let editor = FakeEditor()
        let model = model(editor, at: root)
        try await model.choose(root, remember: false)
        await model.stopWatching()
        XCTAssertEqual(hooksSent(editor), [.hooks(SnippetsFile(text: good))])
        editor.sent.removeAll()
        await model.sendHooks()
        XCTAssertEqual(hooksSent(editor), [], "the page already holds this file")
        await model.sendHooks(reloaded: true)
        XCTAssertEqual(hooksSent(editor), [.hooks(SnippetsFile(text: good))])
    }

    func testAFolderWithNoFileClearsTheHooksTheLastFolderLeft() async throws {
        let first = try root(good)
        let second = try root()
        let editor = FakeEditor()
        let model = model(editor, at: first)
        try await model.choose(first, remember: false)
        try await model.choose(second, remember: false)
        await model.stopWatching()
        XCTAssertEqual(hooksSent(editor), [.hooks(SnippetsFile(text: good)), .hooks(SnippetsFile())])
    }
}
