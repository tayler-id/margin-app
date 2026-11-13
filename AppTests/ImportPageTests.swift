import AppKit
import WebKit
import XCTest
@testable import Margin

/// M24.10 from a file to a note, with the real page doing the conversion: the built editor page in
/// a web view that is never put in a window, the real model and the real store in a temp folder.
@MainActor
final class ImportPageTests: XCTestCase {
    private var root: URL!
    private var outside: URL!
    private var host: EditorHost!
    private var model: AppModel!

    private let png = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==") ?? Data()

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("ImportPageTests-\(UUID().uuidString)")
        outside = root.appendingPathExtension("outside")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Journal"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: outside, withIntermediateDirectories: true)
        try Data("# Here first\n".utf8).write(to: root.appendingPathComponent("Here first.md"))
        try Data("# Day\n".utf8).write(to: root.appendingPathComponent("Journal/Day.md"))
        let web = try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web"))
        host = EditorHost(webRoot: web)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ImportPageTests-\(UUID().uuidString)"))
        model = AppModel(editor: host, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.trashItem = NoteStoreTests.trash(into: root.appendingPathExtension("trash"))
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        let fixed = try XCTUnwrap(Calendar.current.date(from: DateComponents(year: 2026, month: 1, day: 5, hour: 9, minute: 7)))
        model.now = { fixed }
        host.onSave = { [model] save in await model?.save(save) ?? SaveResult(outcome: .failed) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
    }

    override func tearDown() async throws {
        for url in [root, outside, root.appendingPathExtension("snapshots"), root.appendingPathExtension("trash")] {
            if let url { try? FileManager.default.removeItem(at: url) }
        }
    }

    private func read(_ path: String) throws -> String { String(decoding: try Data(contentsOf: root.appendingPathComponent(path)), as: UTF8.self) }
    private func exists(_ path: String) -> Bool { FileManager.default.fileExists(atPath: root.appendingPathComponent(path).path) }

    private func font(_ size: CGFloat, bold: Bool = false) -> NSFont {
        let font = NSFont(name: "Helvetica", size: size) ?? .systemFont(ofSize: size)
        return bold ? NSFontManager.shared.convert(font, toHaveTrait: .boldFontMask) : font
    }

    func testAnRTFFileBecomesANoteThatOpensWithWhatWasNotKeptAndALinkToItsOriginal() async throws {
        let whole = NSMutableAttributedString()
        func add(_ string: String, _ attributes: [NSAttributedString.Key: Any] = [:]) {
            var given = attributes
            if given[.font] == nil { given[.font] = font(12) }
            whole.append(NSAttributedString(string: string, attributes: given))
        }
        let bullets = NSMutableParagraphStyle()
        bullets.textLists = [NSTextList(markerFormat: .disc, options: 0)]
        let table = NSTextTable()
        table.numberOfColumns = 2
        func cell(_ row: Int, _ column: Int) -> NSParagraphStyle {
            let style = NSMutableParagraphStyle()
            style.textBlocks = [NSTextTableBlock(table: table, startingRow: row, rowSpan: 1, startingColumn: column, columnSpan: 1)]
            return style
        }
        add("Trip plan\n", [.font: font(24, bold: true)])
        add("Plain ")
        add("bold", [.font: font(12, bold: true)])
        add(" and ")
        add("the ferry", [.link: try XCTUnwrap(URL(string: "https://example.com/ferry"))])
        add(" in ")
        add("red", [.foregroundColor: NSColor(srgbRed: 1, green: 0, blue: 0, alpha: 1)])
        add(", a line long enough to be most of the text.\n")
        add("Passports\n", [.paragraphStyle: bullets])
        add("Tickets\n", [.paragraphStyle: bullets])
        add("Day\n", [.paragraphStyle: cell(0, 0)])
        add("Place\n", [.paragraphStyle: cell(0, 1)])
        add("1\n", [.paragraphStyle: cell(1, 0)])
        add("Leith\n", [.paragraphStyle: cell(1, 1)])
        let source = outside.appendingPathComponent("Trip.rtf")
        let bytes = try whole.data(from: NSRange(location: 0, length: whole.length), documentAttributes: [.documentType: NSAttributedString.DocumentType.rtf])
        try bytes.write(to: source)

        let id = try await model.importDocument(source)

        XCTAssertEqual(id, NoteID(relativePath: "Trip.md"))
        XCTAssertEqual(try read("Trip.md"), """
        > [!note] Imported from Trip.rtf
        > Not kept: fonts, sizes and layout, text color in 1 place.
        > 1 heading was worked out from text size.
        > The original is [Trip.rtf](attachments/Trip.rtf).

        # Trip plan

        Plain **bold** and [the ferry](https://example.com/ferry) in red, a line long enough to be most of the text.

        - Passports
        - Tickets

        | Day | Place |
        | --- | --- |
        | 1 | Leith |

        """)
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("attachments/Trip.rtf")), bytes)
        XCTAssertEqual(model.openNote, id)
        XCTAssertTrue(model.notes.contains { $0.id == id })
        XCTAssertTrue(FileManager.default.fileExists(atPath: source.path))
    }

    func testAnRTFDPackagesImagesGoIntoTheAttachmentsFolderAndTheNoteInAFolderReachesThemFromThere() async throws {
        let text = NSMutableAttributedString(string: "See ", attributes: [.font: font(12)])
        for joiner in [" and ", " here.\n"] {
            let picture = FileWrapper(regularFileWithContents: png)
            picture.preferredFilename = "dot.png"
            text.append(NSAttributedString(attachment: NSTextAttachment(fileWrapper: picture)))
            text.append(NSAttributedString(string: joiner, attributes: [.font: font(12)]))
        }
        let source = outside.appendingPathComponent("Pictures.rtfd")
        try XCTUnwrap(text.rtfdFileWrapper(from: NSRange(location: 0, length: text.length), documentAttributes: [:])).write(to: source, options: .atomic, originalContentsURL: nil)
        await model.setScope("Journal")

        // An RTFD document is a folder on disk, and must still be read as a document and not as a folder of notes.
        let id = try? await model.importDocument(source)

        XCTAssertEqual(id, NoteID(relativePath: "Journal/Pictures.md"))
        XCTAssertEqual(try read("Journal/Pictures.md"), """
        > [!note] Imported from Pictures.rtfd
        > Not kept: fonts, sizes and layout.
        > The original is [Pictures.rtfd](../attachments/Pictures.rtfd).

        See ![](../attachments/2026-01-05%2009.07.00.png) and ![](../attachments/2026-01-05%2009.07.00%202.png) here.

        """)
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("attachments/2026-01-05 09.07.00.png")), png)
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("attachments/2026-01-05 09.07.00 2.png")), png)
        XCTAssertTrue(exists("attachments/Pictures.rtfd/TXT.rtf"))
    }

    func testAWordFileKeepsItsHeadingItsLinkItsFootnoteAndItsImage() async throws {
        let spaces = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\""
        func part(_ root: String, _ inner: String) -> Data { Data("<w:\(root) \(spaces)>\(inner)</w:\(root)>".utf8) }
        let picture = "<w:r><w:drawing><wp:inline><wp:docPr id=\"1\" name=\"P\" descr=\"A dot\"/><a:graphic><a:graphicData><a:blip r:embed=\"rId2\"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
        let body = "<w:p><w:pPr><w:pStyle w:val=\"Heading1\"/></w:pPr><w:r><w:t>Trip plan</w:t></w:r></w:p>"
            + "<w:p><w:r><w:t xml:space=\"preserve\">Take </w:t></w:r><w:hyperlink r:id=\"rId1\"><w:r><w:t>the ferry</w:t></w:r></w:hyperlink><w:r><w:footnoteReference w:id=\"2\"/></w:r><w:r><w:t xml:space=\"preserve\"> and see </w:t></w:r>\(picture)<w:r><w:t>.</w:t></w:r></w:p>"
        let relationships = "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"hyperlink\" Target=\"https://example.com/ferry\" TargetMode=\"External\"/><Relationship Id=\"rId2\" Type=\"image\" Target=\"media/image1.png\"/></Relationships>"
        let source = outside.appendingPathComponent("Trip.docx")
        let bytes = WordDocumentTests.zip([
            ("word/document.xml", part("document", "<w:body>\(body)</w:body>")),
            ("word/_rels/document.xml.rels", Data(relationships.utf8)),
            ("word/footnotes.xml", part("footnotes", "<w:footnote w:id=\"2\"><w:p><w:r><w:t>It leaves at nine.</w:t></w:r></w:p></w:footnote>")),
            ("word/comments.xml", part("comments", "<w:comment w:id=\"0\"><w:p><w:r><w:t>Sure?</w:t></w:r></w:p></w:comment>")),
            ("word/media/image1.png", png),
        ])
        try bytes.write(to: source)

        let id = try await model.importDocument(source)

        XCTAssertEqual(try read(id.relativePath), """
        > [!note] Imported from Trip.docx
        > Not kept: fonts, sizes and layout, 1 comment.
        > The original is [Trip.docx](attachments/Trip.docx).

        # Trip plan

        Take [the ferry](https://example.com/ferry)[^1] and see ![A dot](attachments/2026-01-05%2009.07.00.png).

        [^1]: It leaves at nine.

        """)
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("attachments/2026-01-05 09.07.00.png")), png)
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("attachments/Trip.docx")), bytes)
    }

    func testAnEvernoteExportBecomesAFolderOfNotesWithTheirTagsDatesImagesFilesAndAReport() async throws {
        // The MD5 of "hello" and of "world", which is how each note's content names its resources.
        let first = "<en-note><div>Take the <b>ferry</b>.</div><div><en-media hash=\"5d41402abc4b2a76b9719d911017c592\" type=\"image/png\"/></div><div><en-media hash=\"7d793037a0760186574b0282f2f435e7\" type=\"application/pdf\"/></div><div><en-todo/>Buy milk</div><div><u>under</u> <a href=\"evernote:///view/1/s1/abc/abc/\">Other</a></div></en-note>"
        let export = """
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">
        <en-export export-date="20261113T080000Z" application="Evernote" version="10.0">
        <note><title>Trip: plan</title><content><![CDATA[\(first)]]></content><created>20260105T090700Z</created><updated>20260106T101500Z</updated><tag>travel</tag><resource><data encoding="base64">aGVsbG8=</data><mime>image/png</mime><resource-attributes><file-name>dot.png</file-name></resource-attributes></resource><resource><data encoding="base64">d29ybGQ=</data><mime>application/pdf</mime><resource-attributes><file-name>plan.pdf</file-name></resource-attributes></resource></note>
        <note><title>Plain</title><content><![CDATA[<en-note><div>Just words.</div><div>And more.</div></en-note>]]></content></note>
        </en-export>
        """
        let source = outside.appendingPathComponent("Notes.enex")
        try Data(export.utf8).write(to: source)

        let opened = try? await model.importDocument(source)

        XCTAssertEqual(opened, NoteID(relativePath: "Notes/Imported from Notes.md"))
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent("Notes").path).sorted(), ["Imported from Notes.md", "Plain.md", "Trip- plan.md"])
        XCTAssertEqual(try read("Notes/Trip- plan.md"), """
        ---
        tags: ["travel"]
        ---

        Take the **ferry**.

        ![](../attachments/dot.png)

        [plan.pdf](../attachments/plan.pdf)

        - [ ] Buy milk

        under [Other](evernote:///view/1/s1/abc/abc/)

        """)
        XCTAssertEqual(try read("Notes/Plain.md"), "Just words.\n\nAnd more.\n")
        XCTAssertEqual(try read("attachments/dot.png"), "hello")
        XCTAssertEqual(try read("attachments/plan.pdf"), "world")
        XCTAssertEqual(try read("Notes/Imported from Notes.md"), """
        # Imported from Notes

        - 2 notes came in, with 1 image and 1 file in the attachments folder.
        - Not kept: fonts, sizes and layout, underline in 1 place.
        - 1 link to another Evernote note stays as it was written. The export names no note it could go to.

        """)
        let changed = try FileManager.default.attributesOfItem(atPath: root.appendingPathComponent("Notes/Trip- plan.md").path)[.modificationDate] as? Date
        XCTAssertEqual(changed, ISO8601DateFormatter().date(from: "2026-01-06T10:15:00Z"))
        XCTAssertEqual(model.openNote, opened)
        XCTAssertTrue(model.notes.contains { $0.id.relativePath == "Notes/Plain.md" })
    }

    func testAnHTMLFilesReportAddsWhatThePageCounted() async throws {
        let source = outside.appendingPathComponent("Page.html")
        try Data("<html><body><h2>Notes</h2><p><u>Bring</u> the <b>map</b>.</p><p><img src=\"pic.png\" alt=\"A pic\"></p></body></html>".utf8).write(to: source)
        let id = try await model.importDocument(source)
        XCTAssertEqual(try read(id.relativePath), """
        > [!note] Imported from Page.html
        > Not kept: fonts, sizes and layout, underline in 1 place, 1 image left where the file had it.
        > The original is [Page.html](attachments/Page.html).

        ## Notes

        Bring the **map**.

        ![A pic](pic.png)

        """)
        XCTAssertTrue(exists("attachments/Page.html"))
    }

    func testAPlainTextFileIsTheNoteWithNoCalloutAndNoCopy() async throws {
        let source = outside.appendingPathComponent("List: one.txt")
        try Data("milk\neggs\n".utf8).write(to: source)
        let id = try await model.importDocument(source)
        XCTAssertEqual(id, NoteID(relativePath: "List- one.md"))
        XCTAssertEqual(try read("List- one.md"), "milk\neggs\n")
        XCTAssertFalse(exists("attachments"))
        XCTAssertEqual(model.openNote, id)
    }

    func testAFileMarginDoesNotImportIsRefusedAndNothingIsWritten() async throws {
        let source = outside.appendingPathComponent("Plan.pages")
        try Data("x".utf8).write(to: source)
        let before = model.openNote
        do {
            try await model.importDocument(source)
            XCTFail("a Pages file was imported")
        } catch {
            XCTAssertEqual(error.localizedDescription, "Margin imports Markdown, HTML, plain text, RTF, RTFD, OpenDocument and Word files, and folders, zips, TextBundles and Evernote exports of notes.")
        }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).sorted(), ["Here first.md", "Journal"])
        XCTAssertEqual(model.openNote, before)
    }
}
