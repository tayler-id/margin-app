import XCTest
@testable import Margin

/// M24.321: Export Section… writes the section the page read, in Export…'s formats.
@MainActor
final class ExportSectionTests: XCTestCase {
    private var root: URL!
    private var out: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let storage = MemorySettings()
    private let request = ExportSection(
        id: NoteID(relativePath: "Plan.md"),
        text: "# Light\n\nBright ![](img/p.png).\n",
        bundle: MarkdownBundle(title: "Light", text: "# Light\n\nBright ![](attachments/p.png).\n", images: [BundleImage(path: "img/p.png", name: "p.png")])
    )

    override func setUp() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("ExportSectionTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("Notes")
        out = base.appendingPathComponent("Out")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("img"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        try Data("# Plan\n\n## Light\n\nBright ![](img/p.png).\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        try Data([0x89, 0x50, 0x4E, 0x47]).write(to: root.appendingPathComponent("img/p.png"))
        editor = FakeEditor()
        editor.renderNoteReply = { request in
            RenderedHTML(title: "Plan", html: "<!doctype html><html><head><title>Plan</title></head><body><h1>Light</h1><p>Bright <img src=\"margin-file:///img/p.png\">.</p></body></html>", text: "Light\n\nBright \(request.text.count).")
        }
        model = AppModel(editor: editor, settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
        model.trashItem = { _ in throw CocoaError(.fileWriteNoPermission) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root.deletingLastPathComponent())
    }

    private var drawn: [String] { editor.sent.compactMap { if case .renderNote(let asked) = $0 { asked.text } else { nil } } }

    func testHTMLIsTheSectionDrawnByThePageWithItsHeadingAsTitleAndItsPictureInside() async throws {
        let url = out.appendingPathComponent("Light.html")
        try await model.exportSection(request, as: .html, to: url)
        let html = try String(contentsOf: url, encoding: .utf8)
        XCTAssertEqual(drawn, ["# Light\n\nBright ![](img/p.png).\n"])
        XCTAssertTrue(html.contains("<title>Light</title>"), html)
        XCTAssertFalse(html.contains("<title>Plan</title>"))
        XCTAssertTrue(html.contains("src=\"data:image/png;base64,iVBORw==\""), html)
    }

    func testAHeadingWithMarkupCharactersIsEscapedInTheTitle() async throws {
        var asked = request
        asked.bundle.title = "Q&A <draft>"
        let url = out.appendingPathComponent("QA.html")
        try await model.exportSection(asked, as: .html, to: url)
        let html = try String(contentsOf: url, encoding: .utf8)
        XCTAssertTrue(html.contains("<title>Q&amp;A &lt;draft&gt;</title>"), html)
    }

    func testRemoteImagesOffAddsThePolicyThatLoadsOnlyDataImages() async throws {
        AppSettings(defaults: storage).remoteImages = false
        let url = out.appendingPathComponent("Light.html")
        try await model.exportSection(request, as: .html, to: url)
        XCTAssertTrue(try String(contentsOf: url, encoding: .utf8).contains(#"content="img-src data:""#))
    }

    func testPlainTextPDFAndMarkdownEachWriteTheirFile() async throws {
        try await model.exportSection(request, as: .plainText, to: out.appendingPathComponent("Light.txt"))
        XCTAssertEqual(try String(contentsOf: out.appendingPathComponent("Light.txt"), encoding: .utf8), "Light\n\nBright 32.")
        try await model.exportSection(request, as: .pdf, to: out.appendingPathComponent("Light.pdf"))
        XCTAssertEqual(try Data(contentsOf: out.appendingPathComponent("Light.pdf")).prefix(4), Data("%PDF".utf8))
        let folder = out.appendingPathComponent("Light")
        try await model.exportSection(request, as: .markdown, to: folder)
        XCTAssertEqual(try String(contentsOf: folder.appendingPathComponent("Light.md"), encoding: .utf8), "# Light\n\nBright ![](attachments/p.png).\n")
        XCTAssertEqual(try Data(contentsOf: folder.appendingPathComponent("attachments/p.png")), Data([0x89, 0x50, 0x4E, 0x47]))
    }
}
