import AppKit
import XCTest
@testable import Margin

/// M24.10: a file becomes what the page converts. The rich files are written here by macOS's own writers.
final class DocumentImporterTests: XCTestCase {
    private var folder = URL(fileURLWithPath: NSTemporaryDirectory())

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("margin-import-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: folder)
    }

    private func font(_ size: CGFloat, bold: Bool = false) -> NSFont {
        let font = NSFont(name: "Helvetica", size: size) ?? .systemFont(ofSize: size)
        return bold ? NSFontManager.shared.convert(font, toHaveTrait: .boldFontMask) : font
    }

    /// A heading, a line with bold, a link and red text, a list of two, and a table of two rows.
    private func sample() throws -> NSAttributedString {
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
        return whole
    }

    private let expected = "<h1>Trip plan</h1>\n<p>Plain <b>bold</b> and <a href=\"https://example.com/ferry\">the ferry</a> in red, a line long enough to be most of the text.</p>\n<ul>\n<li>Passports</li>\n<li>Tickets</li>\n</ul>\n<table>\n<tr><td>Day</td><td>Place</td></tr>\n<tr><td>1</td><td>Leith</td></tr>\n</table>\n"

    private func write(_ type: NSAttributedString.DocumentType, as name: String) throws -> URL {
        let text = try sample()
        let url = folder.appendingPathComponent(name)
        try text.data(from: NSRange(location: 0, length: text.length), documentAttributes: [.documentType: type]).write(to: url)
        return url
    }

    func testAnRTFFileKeepsItsHeadingListTableAndLinkAndCountsItsColor() throws {
        let document = try DocumentImporter.read(try write(.rtf, as: "Trip.rtf"))
        XCTAssertEqual(document.reader, .macOS)
        XCTAssertEqual(document.body, expected)
        XCTAssertEqual(document.losses, [ImportLoss(kind: .color, places: 1)])
        XCTAssertEqual(document.headings, 1)
        XCTAssertEqual(document.images, [])
    }

    func testAnOpenDocumentFileReadsTheSame() throws {
        let document = try DocumentImporter.read(try write(.openDocument, as: "Trip.odt"))
        XCTAssertEqual(document.body, expected)
        XCTAssertEqual(document.losses, [ImportLoss(kind: .color, places: 1)])
        XCTAssertEqual(document.headings, 1)
    }

    func testAnRTFDPackageGivesItsImage() throws {
        let png = try XCTUnwrap(Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
        let picture = FileWrapper(regularFileWithContents: png)
        picture.preferredFilename = "dot.png"
        let text = NSMutableAttributedString(string: "See ", attributes: [.font: font(12)])
        text.append(NSAttributedString(attachment: NSTextAttachment(fileWrapper: picture)))
        text.append(NSAttributedString(string: " here.\n", attributes: [.font: font(12)]))
        let url = folder.appendingPathComponent("Pictures.rtfd")
        try XCTUnwrap(text.rtfdFileWrapper(from: NSRange(location: 0, length: text.length), documentAttributes: [:])).write(to: url, options: .atomic, originalContentsURL: nil)
        let document = try DocumentImporter.read(url)
        XCTAssertEqual(document.body, "<p>See <img src=\"margin-import:0\" alt=\"\"> here.</p>\n")
        XCTAssertEqual(document.images, [ImportedImage(data: png, mime: "image/png")])
        XCTAssertEqual(document.losses, [])
    }

    func testAnHTMLFileIsItsOwnTextWhateverItsEncodingAndAPlainTextFileIsTheNote() throws {
        let page = folder.appendingPathComponent("Page.HTML")
        try Data("<h1>Caf\u{e9}</h1>".utf8).write(to: page)
        XCTAssertEqual(try DocumentImporter.read(page), ImportedDocument(reader: .html, body: "<h1>Caf\u{e9}</h1>"))
        let wide = folder.appendingPathComponent("wide.htm")
        try XCTUnwrap("<p>Caf\u{e9}</p>".data(using: .utf16)).write(to: wide)
        XCTAssertEqual(try DocumentImporter.read(wide), ImportedDocument(reader: .html, body: "<p>Caf\u{e9}</p>"))
        // Bytes that are not UTF-8: an e with an acute accent as Windows-1252 writes it, and a line end from Windows.
        let old = folder.appendingPathComponent("old.html")
        try Data([0x3C, 0x70, 0x3E, 0x43, 0x61, 0x66, 0xE9, 0x0D, 0x0A, 0x3C, 0x2F, 0x70, 0x3E]).write(to: old)
        XCTAssertEqual(try DocumentImporter.read(old), ImportedDocument(reader: .html, body: "<p>Caf\u{e9}\n</p>"))
        let text = folder.appendingPathComponent("notes.txt")
        try Data("# Not a heading here\n\nJust text.\n".utf8).write(to: text)
        XCTAssertEqual(try DocumentImporter.read(text), ImportedDocument(reader: .plainText, body: "# Not a heading here\n\nJust text.\n"))
    }

    func testAWordFileIsReadByMarginItselfAndOneThatIsNoWordZipIsLeftToMacOS() throws {
        let spaces = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\""
        let body = "<w:p><w:pPr><w:pStyle w:val=\"Heading1\"/></w:pPr><w:r><w:t>Trip plan</w:t></w:r></w:p><w:p><w:r><w:rPr><w:color w:val=\"FF0000\"/></w:rPr><w:t>Red</w:t></w:r></w:p>"
        let word = folder.appendingPathComponent("Trip.DOCX")
        try WordDocumentTests.zip([("word/document.xml", Data("<w:document \(spaces)><w:body>\(body)</w:body></w:document>".utf8))]).write(to: word)
        XCTAssertEqual(try DocumentImporter.read(word), ImportedDocument(reader: .word, body: "<h1>Trip plan</h1>\n<p>Red</p>\n", losses: [ImportLoss(kind: .color, places: 1)]))
        // RTF bytes under a Word file's name: Margin's reader refuses them, and macOS's reads them for what they are.
        let renamed = folder.appendingPathComponent("Old.docx")
        try FileManager.default.copyItem(at: try write(.rtf, as: "Trip.rtf"), to: renamed)
        let document = try DocumentImporter.read(renamed)
        XCTAssertEqual(document.reader, .macOS)
        XCTAssertEqual(document.body, expected)
    }

    func testAKindOfFileMarginDoesNotImportIsRefusedWithTheKindsItDoes() throws {
        let pages = folder.appendingPathComponent("Plan.pages")
        try Data("x".utf8).write(to: pages)
        XCTAssertThrowsError(try DocumentImporter.read(pages)) { error in
            XCTAssertEqual(error.localizedDescription, "Margin imports Markdown, HTML, plain text, RTF, RTFD, OpenDocument and Word files, and folders, zips, TextBundles and Evernote exports of notes.")
        }
        XCTAssertEqual(DocumentImporter.extensions, ["html", "htm", "txt", "text", "md", "markdown", "rtf", "rtfd", "odt", "doc", "docx"])
        XCTAssertEqual(DocumentImporter.collections, ["zip", "textbundle", "textpack", "enex"])
    }
}
