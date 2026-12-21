import WebKit
import XCTest
@testable import Margin

/// M24.3 across the real bridge: the built editor page in a web view that is never put in a
/// window, with the real model behind it. The page's own tests stand in for native and see the
/// showMode message go, and this is where native gets it and changes the mode.
@MainActor
final class PreviewJumpPageTests: XCTestCase {
    private var root: URL!
    private var host: EditorHost!
    private var model: AppModel!
    private var asked: [EditorMode] = []

    private let note = "# Plan\n\nA paragraph with a *target* word in it.\n\nAnother paragraph.\n"

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PreviewJumpPageTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data(note.utf8).write(to: root.appendingPathComponent("Plan.md"))
        let web = try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: web.appendingPathComponent("index.html").path), "the test host holds the built page")
        host = EditorHost(webRoot: web)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PreviewJumpPageTests-\(UUID().uuidString)"))
        model = AppModel(editor: host, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.trashItem = NoteStoreTests.trash(into: root.appendingPathExtension("trash"))
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        host.onSave = { [model] save in await model?.save(save) ?? SaveResult(outcome: .failed) }
        // As AppDelegate wires it, with what was asked kept for the test to read.
        host.onShowMode = { [weak self] mode in
            self?.asked.append(mode)
            Task { await self?.model.setMode(mode) }
        }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Plan.md"))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
        try? FileManager.default.removeItem(at: root.appendingPathExtension("trash"))
    }

    private func page(_ script: String) async -> Any? {
        try? await host.webView.callAsyncJavaScript(script, arguments: [:], contentWorld: .page)
    }

    /// A web view in no window gets no animation frames, so the preview is never drawn here and
    /// nothing in it can be double-clicked. Show in Preview needs no frame, and it sends the same
    /// message the double-click sends, so it is the half this test can hold.
    func testShowInPreviewAsksNativeForThePreviewAndThePageGetsTheModeBack() async throws {
        XCTAssertEqual(model.mode, .edit)
        try await host.send(.runCommand(RunCommand(name: "editor.showInPreview")))
        await waitUntilAsync { self.model.mode == .preview }
        XCTAssertEqual(asked, [.preview])
        await waitUntilAsync { (await self.page("return document.querySelector('.panes').dataset.mode") as? String) == "preview" }
        // In the preview the same command has nothing to ask for.
        try await host.send(.runCommand(RunCommand(name: "editor.showInPreview")))
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertEqual(asked, [.preview])
    }
}
