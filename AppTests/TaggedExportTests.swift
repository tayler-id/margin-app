import ImageIO
import PDFKit
import UniformTypeIdentifiers
import XCTest
@testable import Margin

/// M24.595: Export… and Export Section… as Tagged PDF. The page reads the note into a block list
/// with the template's styles, and native draws it with tags, the images from the notes folder, and
/// the header, footer and margin the PDF export uses.
@MainActor
final class TaggedExportTests: XCTestCase {
    private var root: URL!
    private var out: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let storage = MemorySettings()
    private let plan = NoteID(relativePath: "Plan.md")
    private let note = "---\ntitle: Harbour plan\nfooter: \"${title}, page ${pageNo} of ${pageCount}\"\n---\n# Plan\n\n![A lamp](img/lamp.png)\n"
    private let style = BlockStyle(font: "Helvetica", size: 15, weight: 400, italic: false, color: "#000000", lineHeight: 23.25, before: 0, after: 12.75, align: "left")
    private typealias E = PDFStructure.Element

    override func setUp() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("TaggedExportTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("Notes")
        out = base.appendingPathComponent("Out")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("img"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        try Data(note.utf8).write(to: root.appendingPathComponent("Plan.md"))
        try png(40, 20, to: root.appendingPathComponent("img/lamp.png"))
        try png(40, 20, to: root.appendingPathComponent("img/far.png"))
        try png(40, 20, to: base.appendingPathComponent("outside.png"))
        editor = FakeEditor()
        let style = style
        editor.taggedReply = { _ in
            TaggedDocument(title: "Plan", lang: "en", blocks: [
                .text(role: "H1", runs: [TaggedRun(text: "Plan")], style: style, lang: nil),
                .figure(src: "margin-file:///img/lamp.png", alt: "A lamp", caption: nil, style: style),
                .figure(src: "margin-file:///img/far.png", alt: "A lamp still in iCloud", caption: nil, style: style),
                .figure(src: "https://example.com/lamp.png", alt: "A lamp on the web", caption: nil, style: style),
                .figure(src: "margin-file:///../outside.png", alt: "A lamp outside the notes", caption: nil, style: style),
            ])
        }
        // Only Export…'s other formats ask the page to draw HTML, so this reply shows a Tagged PDF that went that way.
        editor.renderNoteReply = { _ in RenderedHTML(title: "Plan", html: "<!doctype html><html><head><title>Plan</title></head><body><h1>Light</h1></body></html>", text: "Light") }
        model = AppModel(editor: editor, settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.isDataless = { $0.lastPathComponent == "far.png" }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
        model.today = { Date(timeIntervalSince1970: 1_794_657_600) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root.deletingLastPathComponent())
    }

    private func png(_ width: Int, _ height: Int, to url: URL) throws {
        let context = try XCTUnwrap(CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(red: 0.9, green: 0.6, blue: 0.1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        let destination = try XCTUnwrap(CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(destination, try XCTUnwrap(context.makeImage()), nil)
        XCTAssertTrue(CGImageDestinationFinalize(destination))
    }

    private var asked: [TaggedDocumentRequest] { editor.sent.compactMap { if case .taggedDocument(let request) = $0 { request } else { nil } } }

    private func read(_ data: Data) throws -> PDFStructure {
        let file = out.appendingPathComponent("read-\(UUID().uuidString).pdf")
        try data.write(to: file)
        return try XCTUnwrap(PDFStructure.read(file))
    }

    /// The note as Tagged PDF: a structure tree and MarkInfo, with M24.596's keys, the page asked with the note's text and
    /// the template's CSS, only the image that is in the notes folder and here drawn, each Figure
    /// with its Alt, the footer the note's properties give, and the template's margin.
    func testTheNoteIsATaggedPDFWithItsImagesFooterAndTemplate() async throws {
        AppSettings(defaults: storage).pdfTemplate = "Serif"
        await model.open(plan)
        editor.sent = []
        let data = try await model.noteTaggedPDF(title: "Plan")
        XCTAssertEqual(asked, [TaggedDocumentRequest(id: plan, text: note, css: ExportTemplates.serif)])
        let read = try read(data)
        XCTAssertEqual(read.catalogKeys, ["Lang", "MarkInfo", "Metadata", "Pages", "StructTreeRoot", "Type", "Version", "ViewerPreferences"])
        XCTAssertTrue(read.marked)
        XCTAssertEqual(read.title, "Plan")
        XCTAssertEqual(read.root, E(type: "Document", page: nil, mcids: [], children: [
            E(type: "H1", page: 1, mcids: [0], children: []),
            E(type: "Figure", alt: "A lamp", page: 1, mcids: [1], children: []),
            E(type: "Figure", alt: "A lamp still in iCloud", page: 1, mcids: [2], children: []),
            E(type: "Figure", alt: "A lamp on the web", page: 1, mcids: [3], children: []),
            E(type: "Figure", alt: "A lamp outside the notes", page: 1, mcids: [4], children: []),
        ]))
        XCTAssertEqual(read.images, [[1: 1]])
        XCTAssertEqual(read.unmarked, [""], "the footer is an artifact after M24.596")
        XCTAssertEqual(read.artifacts.map(\.isEmpty), [false])
        let page = try XCTUnwrap(PDFDocument(data: data)?.page(at: 0))
        let text = try XCTUnwrap(page.string)
        XCTAssertTrue(text.contains("Harbour plan, page 1 of 1"), text)
        XCTAssertEqual(try XCTUnwrap(page.selection(for: (text as NSString).range(of: "Plan"))).bounds(for: page).minX, 54, accuracy: 2)
    }

    /// Export Section… as Tagged PDF: the page reads the section's own text, and its heading titles the PDF.
    func testASectionIsATaggedPDFTitledByItsHeading() async throws {
        let request = ExportSection(id: plan, text: "# Light\n\nBright.\n", bundle: MarkdownBundle(title: "Light", text: "# Light\n\nBright.\n", images: []))
        let url = out.appendingPathComponent("Light.pdf")
        try await model.exportSection(request, as: .taggedPDF, to: url)
        XCTAssertEqual(asked.map(\.text), ["# Light\n\nBright.\n"])
        let read = try XCTUnwrap(PDFStructure.read(url))
        XCTAssertEqual(read.catalogKeys, ["Lang", "MarkInfo", "Metadata", "Pages", "StructTreeRoot", "Type", "Version", "ViewerPreferences"])
        XCTAssertEqual(read.title, "Light")
        XCTAssertEqual(read.root?.children.first?.type, "H1")
    }
}
