import XCTest
@testable import Margin

/// M24.281: the notes folder as HTML pages, with links between notes pointing at their pages.
final class FolderExportPageTests: XCTestCase {
    func testAPathFromOnePageToAnotherClimbsOnlyAsFarAsItMust() {
        XCTAssertEqual(FolderExport.relative(from: "Sub/c.html", to: "a.html"), "../a.html")
        XCTAssertEqual(FolderExport.relative(from: "a.html", to: "Sub/c.html"), "Sub/c.html")
        XCTAssertEqual(FolderExport.relative(from: "Sub/x/y.html", to: "Sub/z w.html"), "../z%20w.html")
        XCTAssertEqual(FolderExport.relative(from: "Sub/c.html", to: "Sub/c.html"), "c.html")
    }

    /// A heading's part lands on the id the flavor's heading anchors give it, GitHub's slug.
    func testLinksToNotesPointAtTheirPagesAndPicturesAtTheirFiles() {
        let html = """
        <p><a class="wikilink" href="#" data-target="B">B</a> <a class="wikilink" href="#" data-target="Plan &amp; Do#Light">Plan</a> \
        <a class="wikilink" href="#" data-target="Gone">Gone</a> <a class="wikilink" href="#" data-target="#Here">Here</a> \
        <a class="wikilink" href="#" data-target="B#Café Notes &amp; Plans!">notes</a> \
        <a href="../a.md#top">a</a> <a href="https://example.com/x.md">web</a> <a href="files/doc.pdf">doc</a> \
        <img src="margin-file:///img/p%20q.png" alt=""></p>
        """
        let pages = ["B": "B.md", "Plan & Do": "Work/Plan & Do.md"]
        let rewritten = FolderExport.pageLinks(html, at: "Sub/c.html") { pages[$0] }
        XCTAssertEqual(rewritten, """
        <p><a class="wikilink" href="../B.html" data-target="B">B</a> <a class="wikilink" href="../Work/Plan%20&amp;%20Do.html#light" data-target="Plan &amp; Do#Light">Plan</a> \
        <a class="wikilink" href="#" data-target="Gone">Gone</a> <a class="wikilink" href="#here" data-target="#Here">Here</a> \
        <a class="wikilink" href="../B.html#caf%C3%A9-notes--plans" data-target="B#Café Notes &amp; Plans!">notes</a> \
        <a href="../a.html#top">a</a> <a href="https://example.com/x.md">web</a> <a href="files/doc.pdf">doc</a> \
        <img src="../img/p%20q.png" alt=""></p>
        """)
    }

    func testTheIndexListsEachNoteUnderItsFolder() {
        let index = FolderExport.index([(path: "Work/Plan.html", title: "Plan"), (path: "a.html", title: "A & B"), (path: "Home/Diary.html", title: "Diary")], title: "Notes")
        XCTAssertEqual(index, "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Notes</title></head><body><h1>Notes</h1>"
            + "<ul><li><a href=\"a.html\">A &amp; B</a></li></ul>"
            + "<h2>Home</h2><ul><li><a href=\"Home/Diary.html\">Diary</a></li></ul>"
            + "<h2>Work</h2><ul><li><a href=\"Work/Plan.html\">Plan</a></li></ul>"
            + "</body></html>")
    }
}

@MainActor
final class FolderExportHTMLTests: XCTestCase {
    private var base: URL!
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("FolderExportHTMLTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("Notes", isDirectory: true)
        let files: [String: String] = [
            "Notes/a.md": "# A\n\n[[B]] ![](img/p.png)\n",
            "Notes/B.md": "# B\n",
            "Notes/Sub/c.md": "[a](../a.md)\n",
            "Notes/Views.base": "views:\n  - type: table\n",
            "Notes/img/p.png": "PNG",
            "Notes/unused.png": "UNUSED",
        ]
        for (path, text) in files {
            let url = base.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: url)
        }
        let plist = try PropertyListSerialization.data(fromPropertyList: ["NSURLNameKey": "Later.md", "NSURLFileSizeKey": 10], format: .binary, options: 0)
        try plist.write(to: root.appendingPathComponent(".Later.md.icloud"))
        editor = FakeEditor()
        // The page draws each link and picture as the preview does; this stand-in writes the ones these notes hold.
        editor.renderNoteReply = { request in
            let body: String
            switch request.id.relativePath {
            case "a.md": body = "<h1>A</h1><p><a class=\"wikilink\" href=\"#\" data-target=\"B\">B</a> <img src=\"margin-file:///img/p.png\" alt=\"\"></p>"
            case "Sub/c.md": body = "<p><a href=\"../a.md\">a</a></p>"
            default: body = "<p>\(request.text)</p>"
            }
            return RenderedHTML(title: request.id.relativePath, html: "<html><body>\(body)</body></html>", text: request.text)
        }
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
        model.trashItem = { _ in throw CocoaError(.fileWriteNoPermission) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func read(_ path: String) throws -> String { try String(contentsOf: base.appendingPathComponent("Export").appendingPathComponent(path), encoding: .utf8) }

    func testEachNoteBecomesAPageWithItsLinksAndPicturesKept() async throws {
        let outcome = try await model.exportFolder(to: base.appendingPathComponent("Export"), format: .html)
        XCTAssertEqual(outcome, FolderExport.Outcome(notes: 3, files: 1, leftOut: 1), "Later.md is still in iCloud")
        XCTAssertEqual(try read("a.html"), "<html><body><h1>A</h1><p><a class=\"wikilink\" href=\"B.html\" data-target=\"B\">B</a> <img src=\"img/p.png\" alt=\"\"></p></body></html>")
        XCTAssertEqual(try read("Sub/c.html"), "<html><body><p><a href=\"../a.html\">a</a></p></body></html>")
        XCTAssertEqual(try read("img/p.png"), "PNG")
        XCTAssertTrue(try read("index.html").contains("<ul><li><a href=\"a.html\">a</a></li><li><a href=\"B.html\">B</a></li></ul><h2>Sub</h2><ul><li><a href=\"Sub/c.html\">c</a></li></ul>"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: base.appendingPathComponent("Export/Views.html").path), "a base is a view, not a page")
        XCTAssertFalse(FileManager.default.fileExists(atPath: base.appendingPathComponent("Export/unused.png").path))
        let asked = editor.sent.compactMap { if case .renderNote(let request) = $0 { request.id.relativePath } else { nil } }
        XCTAssertEqual(asked, ["B.md", "Sub/c.md", "a.md"])
    }

    /// M24.32: the listed notes alone, and a wikilink to a note left out keeps href="#".
    func testOnlyTheListedNotesBecomePagesAndALinkToOneLeftOutLeadsNowhere() async throws {
        let outcome = try await model.exportFolder(to: base.appendingPathComponent("Export"), format: .html, only: [NoteID(relativePath: "a.md"), NoteID(relativePath: "Sub/c.md")])
        XCTAssertEqual(outcome, FolderExport.Outcome(notes: 2, files: 1, leftOut: 0))
        XCTAssertEqual(try read("a.html"), "<html><body><h1>A</h1><p><a class=\"wikilink\" href=\"#\" data-target=\"B\">B</a> <img src=\"img/p.png\" alt=\"\"></p></body></html>")
        XCTAssertFalse(FileManager.default.fileExists(atPath: base.appendingPathComponent("Export/B.html").path))
        XCTAssertTrue(try read("index.html").contains("<ul><li><a href=\"a.html\">a</a></li></ul><h2>Sub</h2><ul><li><a href=\"Sub/c.html\">c</a></li></ul>"))
    }
}
