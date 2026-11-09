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

    /// M14.16: Export as Plain Text writes the page's text with its answers, and the chosen file's extension picks the format.
    func testPlainTextExportWritesTheNoteWithItsAnswers() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("Export-\(UUID().uuidString).txt")
        defer { try? FileManager.default.removeItem(at: url) }
        let text = "```calc\nrent = $1,850\nrent * 2 | $3,700.00\n```\n"
        try Exporter.writeText(text, to: url)
        XCTAssertEqual(try String(contentsOf: url, encoding: .utf8), text)
        XCTAssertEqual(ExportFormat.allCases.map(\.title), ["HTML", "PDF", "Plain Text"])
        XCTAssertEqual(ExportFormat.of(url), .plainText)
        XCTAssertEqual(ExportFormat.of(URL(fileURLWithPath: "/tmp/Note.PDF")), .pdf)
        XCTAssertEqual(ExportFormat.of(URL(fileURLWithPath: "/tmp/Note.html")), .html)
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
}
