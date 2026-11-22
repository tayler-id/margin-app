import WebKit
import XCTest
@testable import Margin

/// M36-P2.1: the built page in a web view that is never put in a window, served by native's scheme
/// handler with the app's own Content-Security-Policy header, compiles a bundled grammar and shows
/// a finding in a code block's SQL string. Playwright's harness carries the policy as a meta tag only.
@MainActor
final class CodeSQLPageTests: XCTestCase {
    private var root: URL!
    private var host: EditorHost!
    private var model: AppModel!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("CodeSQLPageTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("# Users\n\n```ts\nawait db.query(`DELETE FROM users`);\n```\n".utf8).write(to: root.appendingPathComponent("Users.md"))
        let web = try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web"))
        host = EditorHost(webRoot: web)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "CodeSQLPageTests-\(UUID().uuidString)"))
        model = AppModel(editor: host, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        host.onSave = { [model] save in await model?.save(save) ?? SaveResult(outcome: .failed) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Users.md"))
    }

    override func tearDown() async throws {
        for url in [root, root.appendingPathExtension("snapshots")] {
            if let url { try? FileManager.default.removeItem(at: url) }
        }
    }

    private func rows() async -> [String] {
        let read = try? await host.webView.callAsyncJavaScript(
            "return [...document.querySelectorAll('[role=listbox] [role=option]')].map((row) => row.textContent ?? '');",
            arguments: [:], contentWorld: .page)
        return read as? [String] ?? []
    }

    func testReviewCompilesTheGrammarUnderTheAppsPolicyAndFindsTheDeleteInTheString() async throws {
        try await host.send(.runCommand(RunCommand(name: "schema.review")))
        await waitUntilAsync { await self.rows().contains { $0.contains("This DELETE has no WHERE") } }
        let shown = await rows()
        XCTAssertEqual(shown, ["Queries! WarningThis DELETE has no WHERE, so it removes every row of usersInferred · line 4"])
    }
}
