import AppKit
import XCTest
@testable import Margin

/// M24.10: rich text from macOS's document reader becomes plain HTML, and what Markdown cannot hold is counted.
final class RichTextHTMLTests: XCTestCase {
    private typealias Attributes = [NSAttributedString.Key: Any]

    private let body = NSFont(name: "Helvetica", size: 12) ?? .systemFont(ofSize: 12)

    private func font(_ size: CGFloat = 12, bold: Bool = false, italic: Bool = false, mono: Bool = false) -> NSFont {
        var font = mono ? (NSFont(name: "Menlo", size: size) ?? .monospacedSystemFont(ofSize: size, weight: .regular)) : (NSFont(name: "Helvetica", size: size) ?? .systemFont(ofSize: size))
        if bold { font = NSFontManager.shared.convert(font, toHaveTrait: .boldFontMask) }
        if italic { font = NSFontManager.shared.convert(font, toHaveTrait: .italicFontMask) }
        return font
    }

    /// Text made of runs. A run with no font takes the 12 point body font.
    private func text(_ runs: [(String, Attributes)]) -> NSAttributedString {
        let whole = NSMutableAttributedString()
        for (string, attributes) in runs {
            var given = attributes
            if given[.font] == nil { given[.font] = body }
            whole.append(NSAttributedString(string: string, attributes: given))
        }
        return whole
    }

    private func html(_ runs: [(String, Attributes)]) -> String { RichTextHTML.convert(text(runs)).html }

    private func list(_ formats: [NSTextList.MarkerFormat]) -> NSParagraphStyle {
        let style = NSMutableParagraphStyle()
        style.textLists = formats.map { NSTextList(markerFormat: $0, options: 0) }
        return style
    }

    func testParagraphsBecomeParagraphsAndEmptyOnesAreLeftOut() {
        XCTAssertEqual(html([("One\n\nTwo\n", [:])]), "<p>One</p>\n<p>Two</p>\n")
        XCTAssertEqual(html([("No line end", [:])]), "<p>No line end</p>\n")
        XCTAssertEqual(html([("", [:])]), "")
    }

    func testBoldItalicStruckLinkedAndFixedWidthRunsAreMarked() throws {
        let link = try XCTUnwrap(URL(string: "https://example.com/x?a=1&b=2"))
        let runs: [(String, Attributes)] = [
            ("a ", [:]), ("b", [.font: font(bold: true)]), (" ", [:]), ("c", [.font: font(italic: true)]), (" ", [:]),
            ("d", [.strikethroughStyle: NSUnderlineStyle.single.rawValue]), (" ", [:]), ("e", [.link: link]), (" ", [:]),
            ("f", [.font: font(mono: true)]), (" ", [:]), ("g", [.font: font(bold: true, italic: true)]), ("\n", [:]),
        ]
        XCTAssertEqual(html(runs), "<p>a <b>b</b> <i>c</i> <s>d</s> <a href=\"https://example.com/x?a=1&amp;b=2\">e</a> <code>f</code> <b><i>g</i></b></p>\n")
        XCTAssertEqual(html([("see ", [:]), ("this", [.link: "https://example.com/\"q\""]), ("\n", [:])]), "<p>see <a href=\"https://example.com/&quot;q&quot;\">this</a></p>\n")
    }

    func testTextIsEscapedAndALineSeparatorIsABreak() {
        XCTAssertEqual(html([("1 < 2 & 3 > 2\n", [:])]), "<p>1 &lt; 2 &amp; 3 &gt; 2</p>\n")
        XCTAssertEqual(html([("one\u{2028}two\n", [:])]), "<p>one<br>two</p>\n")
    }

    func testALineLargerThanTheBodyIsAHeadingRankedBySize() {
        let converted = RichTextHTML.convert(text([
            ("Title\n", [.font: font(24, bold: true)]),
            ("Body text that is by far most of the note.\n", [:]),
            ("Part\n", [.font: font(18, bold: true)]),
            ("More body text.\n", [:]),
            ("Other part\n", [.font: font(18)]),
            ("A little larger\n", [.font: font(13)]),
            ("Big ", [.font: font(24)]), ("and small\n", [:]),
        ]))
        XCTAssertEqual(converted.html, "<h1>Title</h1>\n<p>Body text that is by far most of the note.</p>\n<h2>Part</h2>\n<p>More body text.</p>\n<h2>Other part</h2>\n<p>A little larger</p>\n<p>Big and small</p>\n")
        XCTAssertEqual(converted.headings, 3)
    }

    func testABoldRunInAHeadingIsNotMarkedAgainAndAnItalicOneIs() {
        XCTAssertEqual(html([("Big ", [.font: font(24, bold: true)]), ("idea\n", [.font: font(24, bold: true, italic: true)]), ("Body body body body body.\n", [:])]), "<h1>Big <i>idea</i></h1>\n<p>Body body body body body.</p>\n")
    }

    func testListsNestByTheirTextListsAndANumberedOneIsOrdered() {
        let runs: [(String, Attributes)] = [
            ("Passports\n", [.paragraphStyle: list([.disc])]),
            ("\t\u{2022}\tTickets\n", [.paragraphStyle: list([.disc])]),
            ("Return\n", [.paragraphStyle: list([.disc, .circle])]),
            ("Bags\n", [.paragraphStyle: list([.disc])]),
            ("First\n", [.paragraphStyle: list([.decimal])]),
            ("\t2\tSecond\n", [.paragraphStyle: list([.decimal])]),
            ("After\n", [:]),
        ]
        XCTAssertEqual(html(runs), "<ul>\n<li>Passports</li>\n<li>Tickets\n<ul>\n<li>Return</li>\n</ul>\n</li>\n<li>Bags</li>\n</ul>\n<ol>\n<li>First</li>\n<li>Second</li>\n</ol>\n<p>After</p>\n")
    }

    func testAParagraphThatOnlyLooksLikeAListItemIsOneToo() {
        // What macOS's reader gives for a list in a Word file it wrote: no text list, and the mark as text between tabs.
        XCTAssertEqual(html([("\t\u{2022}\tPassports\n\t\u{25e6}\tReturn\n\t1\tFirst\n\t2.\tSecond\nAfter\n", [:])]), "<ul>\n<li>Passports</li>\n<li>Return</li>\n</ul>\n<ol>\n<li>First</li>\n<li>Second</li>\n</ol>\n<p>After</p>\n")
        // A line that starts with a tab and no mark is a paragraph. Its tab is white space to HTML.
        XCTAssertEqual(html([("\tTabbed in\n", [:])]), "<p>\tTabbed in</p>\n")
    }

    private func cell(_ table: NSTextTable, row: Int, column: Int, rowSpan: Int = 1, columnSpan: Int = 1) -> NSParagraphStyle {
        let style = NSMutableParagraphStyle()
        style.textBlocks = [NSTextTableBlock(table: table, startingRow: row, rowSpan: rowSpan, startingColumn: column, columnSpan: columnSpan)]
        return style
    }

    func testTableCellsBecomeRowsAndTwoParagraphsInACellAreJoinedByABreak() {
        let table = NSTextTable()
        table.numberOfColumns = 2
        let runs: [(String, Attributes)] = [
            ("Before\n", [:]),
            ("Day\n", [.paragraphStyle: cell(table, row: 0, column: 0)]), ("Place\n", [.paragraphStyle: cell(table, row: 0, column: 1)]),
            ("1\n", [.paragraphStyle: cell(table, row: 1, column: 0)]), ("Leith\n", [.paragraphStyle: cell(table, row: 1, column: 1)]),
            ("Harbour\n", [.paragraphStyle: cell(table, row: 1, column: 1)]),
            ("After\n", [:]),
        ]
        let converted = RichTextHTML.convert(text(runs))
        XCTAssertEqual(converted.html, "<p>Before</p>\n<table>\n<tr><td>Day</td><td>Place</td></tr>\n<tr><td>1</td><td>Leith<br>Harbour</td></tr>\n</table>\n<p>After</p>\n")
        XCTAssertEqual(converted.losses, [])
    }

    func testAMergedCellIsCountedAndTheCellsItCoveredAreEmpty() {
        let table = NSTextTable()
        table.numberOfColumns = 2
        let runs: [(String, Attributes)] = [
            ("Wide\n", [.paragraphStyle: cell(table, row: 0, column: 0, columnSpan: 2)]),
            ("a\n", [.paragraphStyle: cell(table, row: 1, column: 0)]), ("b\n", [.paragraphStyle: cell(table, row: 1, column: 1)]),
        ]
        let converted = RichTextHTML.convert(text(runs))
        XCTAssertEqual(converted.html, "<table>\n<tr><td>Wide</td><td></td></tr>\n<tr><td>a</td><td>b</td></tr>\n</table>\n")
        XCTAssertEqual(converted.losses, [ImportLoss(kind: .mergedCells, places: 1)])
    }

    func testLinesAllInAFixedWidthFontAreOneCodeBlock() {
        let mono: Attributes = [.font: font(mono: true)]
        XCTAssertEqual(html([("Run it:\n", [:]), ("let a = 1 < 2\n", mono), ("  let b = 2\n", mono), ("Done\n", [:])]), "<p>Run it:</p>\n<pre>let a = 1 &lt; 2\n  let b = 2</pre>\n<p>Done</p>\n")
    }

    func testWhatMarkdownCannotHoldIsCountedByPlaceInAFixedOrder() throws {
        let centered = NSMutableParagraphStyle()
        centered.alignment = .center
        let link = try XCTUnwrap(URL(string: "https://example.com"))
        let runs: [(String, Attributes)] = [
            ("Middle\n", [.paragraphStyle: centered]),
            ("under", [.underlineStyle: NSUnderlineStyle.single.rawValue]), (" and ", [:]),
            ("linked", [.underlineStyle: NSUnderlineStyle.single.rawValue, .link: link, .foregroundColor: NSColor(srgbRed: 0, green: 0.2, blue: 0.9, alpha: 1)]), (" and ", [:]),
            ("red ", [.foregroundColor: NSColor(srgbRed: 1, green: 0, blue: 0, alpha: 1)]), ("bold red", [.foregroundColor: NSColor(srgbRed: 1, green: 0, blue: 0, alpha: 1), .font: font(bold: true)]), (" and ", [:]),
            ("black", [.foregroundColor: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 1)]), (" and ", [:]),
            ("marked", [.backgroundColor: NSColor(srgbRed: 1, green: 1, blue: 0, alpha: 1)]), (" and ", [:]),
            ("on white", [.backgroundColor: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 1)]), (" and ", [:]), ("on nothing", [.backgroundColor: NSColor.clear]), (" and x", [:]),
            ("2", [.superscript: 1]), (" and H", [:]), ("2", [.superscript: -1]), ("O\n", [:]),
        ]
        let converted = RichTextHTML.convert(text(runs))
        XCTAssertEqual(converted.html, "<p>Middle</p>\n<p>under and <a href=\"https://example.com\">linked</a> and red <b>bold red</b> and black and marked and on white and on nothing and x2 and H2O</p>\n")
        XCTAssertEqual(converted.losses, [
            ImportLoss(kind: .color, places: 1), ImportLoss(kind: .highlight, places: 1), ImportLoss(kind: .underline, places: 1),
            ImportLoss(kind: .raised, places: 2), ImportLoss(kind: .alignment, places: 1),
        ])
    }

    func testAnImageIsKeptWithItsBytesAndAnythingElseAttachedIsCounted() throws {
        let png = try XCTUnwrap(Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
        let picture = FileWrapper(regularFileWithContents: png)
        picture.preferredFilename = "dot.png"
        let other = FileWrapper(regularFileWithContents: Data("PK".utf8))
        other.preferredFilename = "sheet.xlsx"
        let whole = NSMutableAttributedString(attributedString: text([("See ", [:])]))
        whole.append(NSAttributedString(attachment: NSTextAttachment(fileWrapper: picture)))
        whole.append(text([(" and ", [:])]))
        whole.append(NSAttributedString(attachment: NSTextAttachment(fileWrapper: other)))
        whole.append(text([(".\n", [:])]))
        let converted = RichTextHTML.convert(whole)
        XCTAssertEqual(converted.html, "<p>See <img src=\"margin-import:0\" alt=\"\"> and .</p>\n")
        XCTAssertEqual(converted.images, [ImportedImage(data: png, mime: "image/png")])
        XCTAssertEqual(converted.losses, [ImportLoss(kind: .embedded, places: 1)])
    }

    func testImagesAreNumberedThroughTheWholeDocumentAndAJPEGKeepsItsKind() throws {
        let whole = NSMutableAttributedString()
        for (name, bytes) in [("a.png", "one"), ("b.JPG", "two"), ("c.gif", "three")] {
            let picture = FileWrapper(regularFileWithContents: Data(bytes.utf8))
            picture.preferredFilename = name
            whole.append(NSAttributedString(attachment: NSTextAttachment(fileWrapper: picture)))
            whole.append(text([("\n", [:])]))
        }
        let converted = RichTextHTML.convert(whole)
        XCTAssertEqual(converted.html, "<p><img src=\"margin-import:0\" alt=\"\"></p>\n<p><img src=\"margin-import:1\" alt=\"\"></p>\n<p><img src=\"margin-import:2\" alt=\"\"></p>\n")
        XCTAssertEqual(converted.images, [
            ImportedImage(data: Data("one".utf8), mime: "image/png"), ImportedImage(data: Data("two".utf8), mime: "image/jpeg"), ImportedImage(data: Data("three".utf8), mime: "image/gif"),
        ])
    }
}
