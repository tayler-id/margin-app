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

    func testASectionsPDFIsTitledByItsHeading() async throws {
        let url = root.deletingLastPathComponent().appendingPathComponent("Light.pdf")
        let request = ExportSection(id: plan, text: "# Light\n", bundle: MarkdownBundle(title: "Light", text: "# Light\n", images: []))
        try await model.exportSection(request, as: .pdf, to: url)
        XCTAssertTrue(try firstPage(try Data(contentsOf: url)).contains("Light, page 1 of 1"))
    }
}
