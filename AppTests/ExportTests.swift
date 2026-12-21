import AppKit
import PDFKit
import XCTest
@testable import Margin

/// ⌥⌘C, Export and ⌘P, from the HTML document the page renders.
@MainActor
final class ExportTests: XCTestCase {
    private var root: URL!
    private let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("ExportTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("attachments"), withIntermediateDirectories: true)
        try png.write(to: root.appendingPathComponent("attachments/a b.png"))
    }

    private func document(_ body: String) -> String {
        "<!doctype html><html lang=\"en\" data-export><head><meta charset=\"utf-8\"><title>Groceries</title></head><body><article class=\"preview\">\(body)</article></body></html>"
    }

    func testImagesFromTheNotesFolderBecomeDataURLsAndNothingElseIsRead() throws {
        // A real file beside the notes folder, which a path climbing out of it would reach.
        let secret = "ExportTests-secret-\(UUID().uuidString).png"
        let outside = root.deletingLastPathComponent().appendingPathComponent(secret)
        try png.write(to: outside)
        defer { try? FileManager.default.removeItem(at: outside) }
        let html = #"<img src="margin-file:///attachments/a%20b.png"><img src="https://example.com/x.png"><img src="margin-file:///missing.png">"# + #"<img src="margin-file:///..%2F"# + secret + #"">"#
        XCTAssertEqual(HTMLDocument.inlineImages(html, root: root), #"<img src="data:image/png;base64,iVBORw0KGgo="><img src="https://example.com/x.png"><img src="margin-file:///missing.png">"# + #"<img src="margin-file:///..%2F"# + secret + #"">"#)
    }

    func testTheModelAsksThePageForTheNoteAndInlinesItsImages() async throws {
        let editor = FakeEditor()
        editor.renderReply = RenderedHTML(title: "Groceries", html: document(#"<p>oat milk</p><img src="margin-file:///attachments/a%20b.png">"#), text: "oat milk 2 * 3 | 6\n")
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ExportTests-\(UUID().uuidString)"))
        let model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        try Data("# Groceries\n".utf8).write(to: root.appendingPathComponent("Groceries.md"))
        try await model.choose(root, remember: false)
        let rendered = try await model.renderedHTML()
        XCTAssertEqual(rendered.title, "Groceries")
        XCTAssertEqual(rendered.text, "oat milk 2 * 3 | 6\n", "the plain text with answers passes through for Export as Plain Text")
        XCTAssertTrue(rendered.html.contains(#"<img src="data:image/png;base64,iVBORw0KGgo=">"#), rendered.html)
        XCTAssertTrue(editor.sent.contains(.renderHTML))
    }

    /// M24.14: Export Diagram… asks the page for the diagram at the caret.
    func testTheModelAsksThePageForTheDiagramAtTheCaret() async throws {
        let editor = FakeEditor()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ExportTests-\(UUID().uuidString)"))
        let model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        // With no note open there is nothing to ask the page about.
        var refusal = "none"
        do { _ = try await model.renderedDiagram() } catch { refusal = error.localizedDescription }
        XCTAssertEqual(refusal, "Open a note to copy, share, export or print it.")
        XCTAssertFalse(editor.sent.contains(.renderDiagram))
        try Data("# Launch\n".utf8).write(to: root.appendingPathComponent("Launch.md"))
        try await model.choose(root, remember: false)
        // The page answers null when the note has no diagram to give, and has told the user why.
        let none = try await model.renderedDiagram()
        XCTAssertNil(none)
        XCTAssertEqual(editor.sent.filter { $0 == .renderDiagram }.count, 1)
        editor.diagramReply = RenderedDiagram(name: "Launch diagram", svg: "<svg/>", width: 120.5, height: 80)
        let diagram = try await model.renderedDiagram()
        XCTAssertEqual(diagram, RenderedDiagram(name: "Launch diagram", svg: "<svg/>", width: 120.5, height: 80))
    }

    /// M14.16: Export as Plain Text writes the page's text with its answers. The panel's menu lists each format.
    func testPlainTextExportWritesTheNoteWithItsAnswers() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("Export-\(UUID().uuidString).txt")
        defer { try? FileManager.default.removeItem(at: url) }
        let text = "```calc\nrent = $1,850\nrent * 2 | $3,700.00\n```\n"
        try Exporter.writeText(text, to: url)
        XCTAssertEqual(try String(contentsOf: url, encoding: .utf8), text)
        XCTAssertEqual(ExportFormat.allCases.map(\.title), ["HTML", "PDF", "Tagged PDF", "Plain Text", "Markdown"])
        XCTAssertEqual(ExportFormat.allCases.map { $0.fileName(for: "Note") }, ["Note.html", "Note.pdf", "Note.pdf", "Note.txt", "Note"], "Markdown names a folder")
        XCTAssertEqual(ExportFormat.allCases.map(\.type), [.html, .pdf, .pdf, .plainText, nil])
    }

    /// M15.3: Export as Markdown writes `<title>/<title>.md` with each image the note shows copied
    /// into `<title>/attachments/`. Every image link in the export resolves, nothing outside the
    /// notes folder is read, and the note itself is unchanged.
    func testMarkdownExportBundlesTheImagesAndLeavesTheNoteAlone() async throws {
        let files = FileManager.default
        try files.createDirectory(at: root.appendingPathComponent("Journal"), withIntermediateDirectories: true)
        try files.createDirectory(at: root.appendingPathComponent("photos"), withIntermediateDirectories: true)
        let beach = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x01])
        try beach.write(to: root.appendingPathComponent("photos/beach.png"))
        let secret = "ExportTests-secret-\(UUID().uuidString).png"
        try png.write(to: root.deletingLastPathComponent().appendingPathComponent(secret))
        defer { try? files.removeItem(at: root.deletingLastPathComponent().appendingPathComponent(secret)) }
        let note = Data("# Trip\n\n![a](../attachments/a%20b.png)\n![[photos/beach.png|300]]\n".utf8)
        try note.write(to: root.appendingPathComponent("Journal/Trip.md"))
        let editor = FakeEditor()
        editor.bundleReply = MarkdownBundle(title: "Trip", text: "# Trip\n\n![a](attachments/a%20b.png)\n![[attachments/beach.png|300]]\n", images: [
            BundleImage(path: "attachments/a b.png", name: "a b.png"), BundleImage(path: "photos/beach.png", name: "beach.png"),
            BundleImage(path: "../\(secret)", name: "secret.png"), BundleImage(path: "missing.png", name: "missing.png"), BundleImage(path: "photos/beach.png", name: "../escape.png"),
        ])
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ExportTests-\(UUID().uuidString)"))
        let model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        try await model.choose(root, remember: false)
        await model.open(NoteID(relativePath: "Journal/Trip.md"))
        let asked = try? await model.markdownBundle()
        XCTAssertTrue(editor.sent.contains(.markdownBundle), "the page is asked for the bundle")
        let bundle = try XCTUnwrap(asked)
        let out = files.temporaryDirectory.appendingPathComponent("Export-\(UUID().uuidString)").appendingPathComponent("Trip")
        defer { try? files.removeItem(at: out.deletingLastPathComponent()) }
        XCTAssertNoThrow(try Exporter.writeMarkdownBundle(bundle, from: root, to: out), "a missing image is left out, not an error")

        let written = try String(contentsOf: out.appendingPathComponent("Trip.md"), encoding: .utf8)
        XCTAssertEqual(written, bundle.text)
        let links = written.matches(of: /!\[[^\]]*\]\(([^)]+)\)|!\[\[([^|\]]+)/).map { String($0.output.1 ?? $0.output.2 ?? "") }
        XCTAssertEqual(links, ["attachments/a%20b.png", "attachments/beach.png"])
        for link in links {
            let file = out.appendingPathComponent(try XCTUnwrap(link.removingPercentEncoding))
            XCTAssertTrue(files.fileExists(atPath: file.path), "\(link) resolves")
        }
        XCTAssertEqual(try Data(contentsOf: out.appendingPathComponent("attachments/beach.png")), beach)
        XCTAssertEqual(try files.contentsOfDirectory(atPath: out.appendingPathComponent("attachments").path).sorted(), ["a b.png", "beach.png"], "nothing from outside the notes folder, no missing file, no name that leaves attachments")
        XCTAssertFalse(files.fileExists(atPath: out.appendingPathComponent("escape.png").path))
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Journal/Trip.md")), note, "the note is unchanged")

        // Exporting again over the same folder, which the save panel's Replace confirmed, moves the first to the Trash.
        try Data("stale".utf8).write(to: out.appendingPathComponent("attachments/old.png"))
        try Data("# Old\n".utf8).write(to: out.appendingPathComponent("Old.md"))
        let trashed = out.deletingLastPathComponent().appendingPathComponent("Trash")
        XCTAssertNoThrow(try Exporter.writeMarkdownBundle(bundle, from: root, to: out, trash: NoteStoreTests.trash(into: trashed)), "a second export replaces the first")
        XCTAssertEqual(try String(contentsOf: out.appendingPathComponent("Trip.md"), encoding: .utf8), bundle.text)
        XCTAssertEqual(try files.contentsOfDirectory(atPath: out.path).sorted(), ["Trip.md", "attachments"])
        XCTAssertEqual(try files.contentsOfDirectory(atPath: out.appendingPathComponent("attachments").path).sorted(), ["a b.png", "beach.png"])
        XCTAssertEqual(try files.contentsOfDirectory(atPath: trashed.path).count, 1, "the first export is in the Trash")

        // A note with no images is its file alone.
        let plain = out.deletingLastPathComponent().appendingPathComponent("Plain")
        try Exporter.writeMarkdownBundle(MarkdownBundle(title: "Plain", text: "# Plain\n", images: []), from: root, to: plain)
        XCTAssertEqual(try files.contentsOfDirectory(atPath: plain.path), ["Plain.md"])
    }

    func testExportWritesTheHTMLAsItIs() throws {
        let url = root.appendingPathComponent("Groceries.html")
        let html = document("<h1>Groceries</h1><p>oat milk</p>")
        try Exporter.writeHTML(html, to: url)
        XCTAssertEqual(try String(contentsOf: url, encoding: .utf8), html)
    }

    func testExportWritesAPaginatedPDFWhoseTextIsTheNote() async throws {
        let url = root.appendingPathComponent("Groceries.pdf")
        let rows = (1...120).map { "<p>Row \($0) of the shopping list</p>" }.joined()
        try await Exporter.writePDF(document("<h1>Groceries</h1><p>oat milk</p>\(rows)"), to: url)
        let pdf = try XCTUnwrap(PDFDocument(url: url))
        XCTAssertGreaterThan(pdf.pageCount, 1, "a long note runs onto more pages")
        let text = try XCTUnwrap(pdf.string)
        XCTAssertTrue(text.contains("Groceries"))
        XCTAssertTrue(text.contains("oat milk"))
        XCTAssertTrue(text.contains("Row 120 of the shopping list"))
    }

    func testPagesBreakAtTheLastBlockThatFitsAndCutATallBlockAtThePageFoot() {
        let cuts = PDFPages.slices(height: 2000, breaks: [300, 650, 700, 1300, 1990], pageHeight: 720).map { [$0.top, $0.height] }
        XCTAssertEqual(cuts, [[0, 700], [700, 600], [1300, 700]])
        XCTAssertEqual(PDFPages.slices(height: 1600, breaks: [100], pageHeight: 720).map { [$0.top, $0.height] }, [[0, 720], [720, 720], [1440, 160]], "a block taller than a page is cut at the foot")
        XCTAssertEqual(PDFPages.slices(height: 500, breaks: [], pageHeight: 720).map { [$0.top, $0.height] }, [[0, 500]])
        XCTAssertTrue(PDFPages.slices(height: 0, breaks: [], pageHeight: 720).isEmpty)
    }

    /// 192.0.2.1 is reserved for documentation and never answers, so fetching it would hang.
    private let deadImage = #"<img src="https://192.0.2.1/photo.png" alt="photo">"#

    /// M24.48: the print copy a note with conditional sections sends is made ready as the HTML is.
    func testThePrintCopyBlocksRemoteImagesAsTheHTMLDoes() async throws {
        let editor = FakeEditor()
        editor.renderReply = RenderedHTML(title: "Groceries", html: document("<p>screen</p>"), print: document("<p>paper</p>\(deadImage)"))
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ExportTests-\(UUID().uuidString)"))
        let settings = AppSettings(defaults: defaults)
        settings.remoteImages = false
        let model = AppModel(editor: editor, settings: settings)
        model.startDownload = { _ in }
        try Data("# Groceries\n".utf8).write(to: root.appendingPathComponent("Groceries.md"))
        try await model.choose(root, remember: false)
        let rendered = try await model.renderedHTML()
        let print = try XCTUnwrap(rendered.print)
        XCTAssertTrue(print.contains(#"<meta http-equiv="Content-Security-Policy" content="img-src data:">"#), print)
    }

    func testWithRemoteImagesOffEveryExportBlocksThemAndThePDFDoesNotWait() async throws {
        let editor = FakeEditor()
        editor.renderReply = RenderedHTML(title: "Groceries", html: document("<p>oat milk</p>\(deadImage)"))
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ExportTests-\(UUID().uuidString)"))
        let settings = AppSettings(defaults: defaults)
        XCTAssertTrue(settings.remoteImages, "remote images are on until the user turns them off")
        settings.remoteImages = false
        let model = AppModel(editor: editor, settings: settings)
        model.startDownload = { _ in }
        try Data("# Groceries\n".utf8).write(to: root.appendingPathComponent("Groceries.md"))
        try await model.choose(root, remember: false)
        let rendered = try await model.renderedHTML()
        XCTAssertTrue(rendered.html.contains(#"<meta http-equiv="Content-Security-Policy" content="img-src data:">"#), rendered.html)
        let start = ContinuousClock.now
        try await Exporter.writePDF(rendered.html, to: root.appendingPathComponent("Blocked.pdf"))
        XCTAssertLessThan(ContinuousClock.now - start, .seconds(5), "the PDF waited on a remote image")
        settings.remoteImages = true
        let allowed = try await model.renderedHTML().html
        XCTAssertFalse(allowed.contains("Content-Security-Policy"))
    }

    func testAHugeNoteBecomesManySmallPagesWithItsLastLine() async throws {
        let url = root.appendingPathComponent("Huge.pdf")
        let rows = (1...3000).map { "<p>Row \($0) of the long list</p>" }.joined()
        try await Exporter.writePDF(document(rows), to: url)
        let pdf = try XCTUnwrap(PDFDocument(url: url))
        XCTAssertGreaterThan(pdf.pageCount, 40)
        XCTAssertTrue(try XCTUnwrap(pdf.page(at: pdf.pageCount - 1)?.string).contains("Row 3000 of the long list"))
        let size = try XCTUnwrap(try FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int)
        XCTAssertLessThan(size, 3_000_000, "each page holds its own slice, not the whole note")
    }

    func testInliningReadsSingleQuotedSourcesAndSkipsAnImageOver20MB() throws {
        try Data(count: 21_000_000).write(to: root.appendingPathComponent("attachments/huge.png"))
        let html = "<img src='margin-file:///attachments/a%20b.png'><img src=\"margin-file:///attachments/huge.png\">"
        XCTAssertEqual(HTMLDocument.inlineImages(html, root: root), "<img src=\"data:image/png;base64,iVBORw0KGgo=\"><img src=\"margin-file:///attachments/huge.png\">")
    }

    func testCopyAsHTMLPutsHTMLRichTextAndPlainTextOnThePasteboard() throws {
        let board = NSPasteboard(name: NSPasteboard.Name("ExportTests-\(UUID().uuidString)"))
        defer { board.releaseGlobally() }
        let html = document("<h1>Groceries</h1><p>oat <strong>milk</strong></p>")
        Clipboard.copyHTML(html, to: board)
        XCTAssertEqual(board.string(forType: .html), html)
        XCTAssertNotNil(board.data(forType: .rtf))
        let plain = try XCTUnwrap(board.string(forType: .string))
        XCTAssertTrue(plain.contains("Groceries"))
        XCTAssertTrue(plain.contains("oat milk"))
        XCTAssertFalse(plain.contains("<"))
    }

    /// M15.4: Copy as Markdown puts the note's source on the pasteboard as text and as Markdown,
    /// and Copy as Plain Text puts the plain text alone, so a rich editor pastes no formatting.
    func testCopyAsMarkdownAndCopyAsPlainTextPutEachTypeOnThePasteboard() {
        let board = NSPasteboard(name: NSPasteboard.Name("ExportTests-\(UUID().uuidString)"))
        defer { board.releaseGlobally() }
        let markdown = NSPasteboard.PasteboardType("net.daringfireball.markdown")
        Clipboard.copyMarkdown("# Groceries\n\n- **oat** milk\n", to: board)
        XCTAssertEqual(board.string(forType: .string), "# Groceries\n\n- **oat** milk\n")
        XCTAssertEqual(board.string(forType: markdown), "# Groceries\n\n- **oat** milk\n")
        XCTAssertNil(board.data(forType: .rtf))
        Clipboard.copyPlainText("Groceries\n\n- oat milk", to: board)
        XCTAssertEqual(board.string(forType: .string), "Groceries\n\n- oat milk")
        XCTAssertNil(board.string(forType: markdown), "the Markdown from before is gone")
        XCTAssertNil(board.string(forType: .html))
    }

    /// M15.F1: Export as Markdown never writes into the notes folder, a folder inside it or a folder
    /// that holds it, so the note and its images stay as they are.
    func testMarkdownExportRefusesTheNotesFolderAndFoldersInOrAboveIt() throws {
        let files = FileManager.default
        // A notes folder of its own inside an outer one, so the folder that holds it is the test's alone.
        let outer = files.temporaryDirectory.appendingPathComponent("ExportTests-outer-\(UUID().uuidString)")
        let notes = outer.appendingPathComponent("Notes")
        defer { try? files.removeItem(at: outer) }
        try files.createDirectory(at: notes.appendingPathComponent("attachments"), withIntermediateDirectories: true)
        try png.write(to: notes.appendingPathComponent("attachments/a b.png"))
        let note = Data("# Trip\n\n![a](attachments/a%20b.png)\n".utf8)
        try note.write(to: notes.appendingPathComponent("Trip.md"))
        let bundle = MarkdownBundle(title: "Trip", text: "# Trip changed\n", images: [BundleImage(path: "attachments/a b.png", name: "a b.png")])
        let trashed = files.temporaryDirectory.appendingPathComponent("ExportTests-trash-\(UUID().uuidString)")
        defer { try? files.removeItem(at: trashed) }
        for folder in [notes, notes.appendingPathComponent("Exports/Trip"), outer] {
            XCTAssertThrowsError(try Exporter.writeMarkdownBundle(bundle, from: notes, to: folder, trash: NoteStoreTests.trash(into: trashed)), folder.path) { error in
                XCTAssertEqual(error.localizedDescription, "Choose a folder outside the notes folder.")
            }
            XCTAssertEqual(try? Data(contentsOf: notes.appendingPathComponent("attachments/a b.png")), png, "the image is still there")
            XCTAssertEqual(try? Data(contentsOf: notes.appendingPathComponent("Trip.md")), note, "the note is unchanged")
        }
        XCTAssertFalse(files.fileExists(atPath: notes.appendingPathComponent("Exports").path))
        XCTAssertFalse(files.fileExists(atPath: trashed.path), "nothing went to the Trash")
    }
}
