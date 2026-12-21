import PDFKit
import XCTest
@testable import Margin

/// M24.33: Export… as PDF, ⌘P and Export Section… as PDF carry the header and footer.
@MainActor
final class NotePDFTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let storage = MemorySettings()
    private let plan = NoteID(relativePath: "Plan.md")

    override func setUp() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("NotePDFTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("Notes")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("---\ntitle: Harbour plan\nfooter: \"${title}, page ${pageNo} of ${pageCount}\"\n---\n# Plan\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        try Data("# Loose\n".utf8).write(to: root.appendingPathComponent("Loose.md"))
        editor = FakeEditor()
        editor.renderReply = RenderedHTML(title: "Plan", html: "<!doctype html><html><head><title>Plan</title></head><body><article class=\"preview\"><h1>Plan</h1></article></body></html>", text: "Plan")
        editor.renderNoteReply = { _ in RenderedHTML(title: "Plan", html: "<!doctype html><html><head><title>Plan</title></head><body><article class=\"preview\"><h1>Light</h1></article></body></html>", text: "Light") }
        model = AppModel(editor: editor, settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
        model.today = { Date(timeIntervalSince1970: 1_794_657_600) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root.deletingLastPathComponent())
    }

    private func firstPage(_ data: Data) throws -> String {
        try XCTUnwrap(PDFDocument(data: data)?.page(at: 0)?.string)
    }

    /// M24.48: the page's print copy, which keeps a note's PDF-only sections, is what the PDF
    /// holds, and Export… as HTML keeps the HTML the page sent.
    func testThePrintCopyIsWhatThePDFHoldsAndTheHTMLKeepsItsOwn() async throws {
        await model.open(plan)
        let page = { (body: String) in "<!doctype html><html><head><title>Plan</title></head><body><article class=\"preview\">\(body)</article></body></html>" }
        editor.renderReply = RenderedHTML(title: "Plan", html: page("<p>Screen only.</p>"), text: "Plan", print: page("<p>Paper only.</p>"))
        let text = try firstPage(try await model.notePDF())
        XCTAssertTrue(text.contains("Paper only."), text)
        XCTAssertFalse(text.contains("Screen only."), text)
        let html = try await model.noteHTML()
        XCTAssertTrue(html.contains("Screen only."))
        XCTAssertFalse(html.contains("Paper only."))
    }

    /// M38.4: a note with HTML blocks sends a file of its own, with live frames, which Export… as HTML
    /// writes, and the PDF and rich text keep the document without them.
    func testExportAsHTMLWritesTheFileWithLiveFramesAndThePDFKeepsTheMarkup() async throws {
        await model.open(plan)
        let page = { (body: String) in "<!doctype html><html><head><title>Plan</title></head><body><article class=\"preview\">\(body)</article></body></html>" }
        editor.renderReply = RenderedHTML(title: "Plan", html: page("<p>Markup only.</p>"), text: "Plan", file: page("<iframe class=\"html-frame\"></iframe><p>Live frame.</p>"))
        let html = try await model.noteHTML()
        XCTAssertTrue(html.contains("Live frame."), html)
        XCTAssertFalse(html.contains("Markup only."), html)
        let text = try firstPage(try await model.notePDF())
        XCTAssertTrue(text.contains("Markup only."), text)
        XCTAssertFalse(text.contains("Live frame."), text)
    }

    func testTheOpenNotesFooterPropertyFillsInFromItsProperties() async throws {
        await model.open(plan)
        let pdf = try await model.notePDF()
        XCTAssertTrue(try firstPage(pdf).contains("Harbour plan, page 1 of 1"))
    }

    func testTheSettingsHeaderTakesTheNotesTitleAndTheDayWhenTheNoteHasNone() async throws {
        AppSettings(defaults: storage).pdfHeader = "${title} on ${today}."
        await model.open(NoteID(relativePath: "Loose.md"))
        editor.renderReply = RenderedHTML(title: "Loose", html: "<!doctype html><html><head><title>Loose</title></head><body><article class=\"preview\"><h1>Loose</h1></article></body></html>", text: "Loose")
        let pdf = try await model.notePDF()
        XCTAssertTrue(try firstPage(pdf).contains("Loose on 2026-11-14."))
    }

    func testWhatTheUserJustTypedInTheFrontMatterCounts() async throws {
        await model.open(plan)
        editor.flushReply = FlushResult(id: plan, epoch: model.epoch, version: 1, text: "---\nfooter: \"Fresh ${pageNo}\"\n---\n# Plan\n")
        let pdf = try await model.notePDF()
        XCTAssertTrue(try firstPage(pdf).contains("Fresh 1"))
    }

    /// M24.331: a cover property puts the cover first, and the footer counts from the page after it.
    func testACoverPropertyPutsTheCoverFirst() async throws {
        try Data("---\ntitle: Harbour plan\nauthor: Ana\ncover: true\nfooter: \"${pageNo} of ${pageCount}\"\n---\n# Plan\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        await model.open(plan)
        let pdf = try await model.notePDF()
        let document = try XCTUnwrap(PDFDocument(data: pdf))
        XCTAssertEqual(document.pageCount, 2)
        XCTAssertTrue(document.page(at: 0)?.string?.contains("Ana") == true, document.page(at: 0)?.string ?? "no text")
        XCTAssertTrue(document.page(at: 1)?.string?.contains("1 of 1") == true, document.page(at: 1)?.string ?? "no text")
    }

    func testTheSettingPutsACoverOnANoteWithoutTheProperty() async throws {
        AppSettings(defaults: storage).pdfCover = true
        await model.open(NoteID(relativePath: "Loose.md"))
        editor.renderReply = RenderedHTML(title: "Loose", html: "<!doctype html><html><head><title>Loose</title></head><body><article class=\"preview\"><h1>Loose</h1></article></body></html>", text: "Loose")
        let pdf = try await model.notePDF()
        let document = try XCTUnwrap(PDFDocument(data: pdf))
        XCTAssertEqual(document.pageCount, 2)
        XCTAssertEqual(document.page(at: 0)?.string?.components(separatedBy: .newlines).filter { !$0.isEmpty }, ["Loose", "2026-11-14"])
    }

    /// M24.332: a template property styles the HTML and sets the PDF's margins.
    func testATemplatePropertyStylesTheHTMLAndSetsThePDFsMargins() async throws {
        let templates = root.appendingPathComponent(".margin/export")
        try FileManager.default.createDirectory(at: templates, withIntermediateDirectories: true)
        try Data("@page { margin: 72pt }\nh1 { margin-left: 40px }\n".utf8).write(to: templates.appendingPathComponent("Letter.css"))
        try Data("---\ntemplate: Letter\n---\n# Plan\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        await model.open(plan)
        let html = try await model.noteHTML()
        XCTAssertTrue(html.contains("<style data-template>@page { margin: 72pt }\nh1 { margin-left: 40px }\n</style>"), html)
        XCTAssertTrue(html.contains("Content-Security-Policy"))
        let pdf = try await model.notePDF()
        let page = try XCTUnwrap(PDFDocument(data: pdf)?.page(at: 0))
        let text = try XCTUnwrap(page.string)
        let heading = try XCTUnwrap(page.selection(for: (text as NSString).range(of: "Plan"))).bounds(for: page)
        XCTAssertEqual(heading.minX, 72 + 8 + 40, accuracy: 4, "the template's 40 pixels after the body's 8, inside a 72-point margin")
        let words = String(repeating: "Harbour plan ", count: 40)
        editor.renderReply = RenderedHTML(title: "Plan", html: "<!doctype html><html><head><title>Plan</title></head><body><article class=\"preview\"><p>\(words)</p></article></body></html>", text: words)
        let wrapped = try await model.notePDF()
        let lines = try XCTUnwrap(PDFDocument(data: wrapped)?.page(at: 0)).selection(for: CGRect(x: 0, y: 0, width: 612, height: 792))?.selectionsByLine() ?? []
        XCTAssertGreaterThan(lines.count, 3, "the paragraph wraps")
        for line in lines {
            let page = try XCTUnwrap(line.pages.first)
            XCTAssertLessThanOrEqual(line.bounds(for: page).maxX, 612 - 72 + 1, "each line ends inside the template's margin")
        }
    }

    func testTheSettingsTemplateAppliesToANoteWithoutTheProperty() async throws {
        AppSettings(defaults: storage).pdfTemplate = "Serif"
        await model.open(NoteID(relativePath: "Loose.md"))
        let html = try await model.noteHTML()
        XCTAssertTrue(html.contains("<style data-template>\(ExportTemplates.serif)</style>"), html)
        let pdf = try await model.notePDF()
        let page = try XCTUnwrap(PDFDocument(data: pdf)?.page(at: 0))
        let text = try XCTUnwrap(page.string)
        XCTAssertEqual(try XCTUnwrap(page.selection(for: (text as NSString).range(of: "Plan"))).bounds(for: page).minX, 54 + 8, accuracy: 4)
    }

    func testANameNoTemplateHasReadsAsStandard() async throws {
        AppSettings(defaults: storage).pdfTemplate = "Serif"
        try Data("---\ntemplate: Nope\n---\n# Plan\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        await model.open(plan)
        let html = try await model.noteHTML()
        XCTAssertEqual(html, editor.renderReply?.html)
    }

    func testASectionsHTMLCarriesTheTemplate() async throws {
        AppSettings(defaults: storage).pdfTemplate = "Serif"
        let url = root.deletingLastPathComponent().appendingPathComponent("Light.html")
        try await model.exportSection(ExportSection(id: plan, text: "# Light\n", bundle: MarkdownBundle(title: "Light", text: "# Light\n", images: [])), as: .html, to: url)
        XCTAssertTrue(try String(contentsOf: url, encoding: .utf8).contains("<style data-template>\(ExportTemplates.serif)</style>"))
    }

    func testASectionsPDFIsTitledByItsHeading() async throws {
        let url = root.deletingLastPathComponent().appendingPathComponent("Light.pdf")
        let request = ExportSection(id: plan, text: "# Light\n", bundle: MarkdownBundle(title: "Light", text: "# Light\n", images: []))
        try await model.exportSection(request, as: .pdf, to: url)
        XCTAssertTrue(try firstPage(try Data(contentsOf: url)).contains("Light, page 1 of 1"))
    }
}
