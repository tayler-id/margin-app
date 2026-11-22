import XCTest
@testable import MarginPhone

/// M37.4: a note opens in the bundled page through the same host and bridge as the Mac's, and an edit
/// reaches its file.
@MainActor
final class PhoneEditorTests: XCTestCase {
    private var root: URL!
    private let pier = NoteID(relativePath: "Pier.md")
    private var file: URL { root.appendingPathComponent("Pier.md") }

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PhoneEditorTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("# Pier\n\nForty metres.\n".utf8).write(to: file)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func editor() throws -> PhoneEditor {
        let web = try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: web.appendingPathComponent("index.html").path), "the app holds the built page")
        return PhoneEditor(webRoot: web)
    }

    private func text() -> String? { try? String(contentsOf: file, encoding: .utf8) }

    /// Waits for the file to read `expected`, up to five seconds, and says what it read when it never does.
    private func waitForFile(_ expected: String) async {
        for _ in 0..<50 where text() != expected { try? await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(text(), expected)
    }

    func testANoteOpensInThePageAndTypingReachesItsFile() async throws {
        let store = NoteStore(root: root)
        _ = try await store.scan()
        let editor = try editor()
        try await editor.open(pier, in: store)
        try await editor.host.send(.runCommand(RunCommand(name: "caret", text: "Forty metres.")))
        try await editor.host.send(.insertText(InsertText(id: pier, text: " From the wall.")))
        let flushed = await editor.flush()
        XCTAssertEqual(flushed, .written)
        await waitForFile("# Pier\n\nForty metres. From the wall.\n")
    }

    func testTheBarsTaskButtonMakesTheCaretsLineATask() async throws {
        let store = NoteStore(root: root)
        _ = try await store.scan()
        let editor = try editor()
        try await editor.open(pier, in: store)
        try await editor.host.send(.runCommand(RunCommand(name: "caret", text: "Forty")))
        try await editor.run(.task)
        _ = await editor.flush()
        await waitForFile("# Pier\n\n- [ ] Forty metres.\n")
        XCTAssertEqual(PhoneEditor.Action.allCases.map(\.command), ["editor.heading2", "editor.bulletList", "editor.taskItem", "editor.link"])
    }

    /// Running code and queries stay on the Mac (D55), so the phone's page shows no Run.
    func testThePagesCodeBlockShowsNoRunOnThePhone() async throws {
        try Data("# Squares\n\n```python\nprint(6 * 7)\n```\n".utf8).write(to: root.appendingPathComponent("Squares.md"))
        let store = NoteStore(root: root)
        _ = try await store.scan()
        let editor = try editor()
        try await editor.open(NoteID(relativePath: "Squares.md"), in: store)
        try? await Task.sleep(for: .milliseconds(800))
        let runs = try await editor.host.webView.callAsyncJavaScript("return document.querySelectorAll('.cm-query-run').length", arguments: [:], contentWorld: .page)
        XCTAssertEqual(runs as? Int, 0)
        let lines = try await editor.host.webView.callAsyncJavaScript("return document.querySelectorAll('.cm-line').length", arguments: [:], contentWorld: .page)
        XCTAssertGreaterThan(lines as? Int ?? 0, 0, "the note is in the page")
    }

    func testASaveFromAnEarlierOpeningOfTheNoteIsDropped() async throws {
        let store = NoteStore(root: root)
        _ = try await store.scan()
        let editor = try editor()
        try await editor.open(pier, in: store)
        try await editor.open(pier, in: store)
        let result = await editor.save(Save(id: pier, epoch: 1, version: 9, text: "Old\n"))
        XCTAssertEqual(result.outcome, .stale)
        XCTAssertEqual(text(), "# Pier\n\nForty metres.\n")
    }
}
