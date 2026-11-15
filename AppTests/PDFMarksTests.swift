import PDFKit
import XCTest
@testable import Margin

/// M24.33: the header and footer drawn on each PDF page, read back with PDFKit.
@MainActor
final class PDFMarksTests: XCTestCase {
    /// One empty page as wide and tall as the page's text area, as WebKit gives a slice.
    private func blank(margin: CGFloat = PDFPages.margin) throws -> Data {
        let data = NSMutableData()
        var box = CGRect(origin: .zero, size: CGSize(width: PDFPages.page.width - 2 * margin, height: PDFPages.page.height - 2 * margin))
        let consumer = try XCTUnwrap(CGDataConsumer(data: data as CFMutableData))
        let context = try XCTUnwrap(CGContext(consumer: consumer, mediaBox: &box, nil))
        context.beginPDFPage(nil)
        context.endPDFPage()
        context.closePDF()
        return data as Data
    }

    private func bounds(of words: String, on page: PDFPage) throws -> CGRect {
        let text = try XCTUnwrap(page.string, "the page holds no text")
        let range = (text as NSString).range(of: words)
        XCTAssertNotEqual(range.location, NSNotFound, "\(words) is not in \(text)")
        return try XCTUnwrap(page.selection(for: range)).bounds(for: page)
    }

    func testEachPageCarriesTheHeaderInItsTopMarginAndTheFooterInItsBottomOne() throws {
        let marks = PageMarks(header: "${title}", footer: "${pageNo} / ${pageCount}", values: ["title": "Harbour"])
        let document = try XCTUnwrap(PDFDocument(data: try XCTUnwrap(PDFPages.compose([try blank(), try blank()], marks: marks))))
        XCTAssertEqual(document.pageCount, 2)
        let first = try XCTUnwrap(document.page(at: 0))
        let second = try XCTUnwrap(document.page(at: 1))
        let header = try bounds(of: "Harbour", on: first)
        let footer = try bounds(of: "1 / 2", on: first)
        XCTAssertNoThrow(try bounds(of: "2 / 2", on: second))
        XCTAssertGreaterThan(header.minY, PDFPages.page.height - PDFPages.margin, "the header sits in the top margin")
        XCTAssertLessThan(footer.maxY, PDFPages.margin, "the footer sits in the bottom margin")
        XCTAssertGreaterThan(footer.minY, 0)
        XCTAssertEqual(header.midX, PDFPages.page.width / 2, accuracy: 2)
        XCTAssertEqual(footer.midX, PDFPages.page.width / 2, accuracy: 2)
    }

    /// WebKit's slice of a page holds the line above its top too, which drew in the top margin over the header.
    func testNothingASliceHoldsAboveItsOwnTopReachesTheMargin() throws {
        let data = NSMutableData()
        var box = CGRect(origin: .zero, size: PDFPages.content)
        let consumer = try XCTUnwrap(CGDataConsumer(data: data as CFMutableData))
        let context = try XCTUnwrap(CGContext(consumer: consumer, mediaBox: &box, nil))
        context.beginPDFPage(nil)
        context.setFillColor(gray: 0, alpha: 1)
        context.fill(CGRect(x: 0, y: box.height + 2, width: box.width, height: 20))
        context.endPDFPage()
        context.closePDF()
        let page = try XCTUnwrap(PDFDocument(data: try XCTUnwrap(PDFPages.compose([data as Data])))?.page(at: 0))
        let image = page.thumbnail(of: PDFPages.page, for: .mediaBox)
        let bitmap = try XCTUnwrap(image.tiffRepresentation.flatMap(NSBitmapImageRep.init(data:)))
        let scale = CGFloat(bitmap.pixelsWide) / PDFPages.page.width
        // 26 points from the top, at the left edge of the text, where the slice's black band would land.
        let color = try XCTUnwrap(bitmap.colorAt(x: Int(60 * scale), y: Int(26 * scale))?.usingColorSpace(.deviceGray))
        XCTAssertEqual(color.whiteComponent, 1, accuracy: 0.05, "the top margin is white")
    }

    private func lines(_ page: PDFPage?) -> [String] {
        (page?.string ?? "").components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    }

    /// M24.331: the cover comes first, holds no header or footer, and the count leaves it out.
    func testACoverPageComesFirstWithoutHeaderOrFooterAndTheCountLeavesItOut() throws {
        var marks = PageMarks(header: "${title}", footer: "${pageNo} / ${pageCount}", values: ["title": "Harbour"])
        marks.cover = Cover(title: "Harbour plan", author: "Ana", date: "2026-11-14")
        let document = try XCTUnwrap(PDFDocument(data: try XCTUnwrap(PDFPages.compose([try blank(), try blank()], marks: marks))))
        XCTAssertEqual(document.pageCount, 3)
        let cover = try XCTUnwrap(document.page(at: 0))
        XCTAssertEqual(lines(cover), ["Harbour plan", "Ana", "2026-11-14"])
        XCTAssertEqual(lines(document.page(at: 1)), ["Harbour", "1 / 2"])
        XCTAssertEqual(lines(document.page(at: 2)), ["Harbour", "2 / 2"])
        let title = try bounds(of: "Harbour plan", on: cover)
        let author = try bounds(of: "Ana", on: cover)
        let date = try bounds(of: "2026-11-14", on: cover)
        XCTAssertEqual(title.midX, PDFPages.page.width / 2, accuracy: 2)
        XCTAssertEqual(author.midX, PDFPages.page.width / 2, accuracy: 2)
        XCTAssertEqual(date.midX, PDFPages.page.width / 2, accuracy: 2)
        XCTAssertGreaterThan(title.minY, PDFPages.page.height / 2, "the title sits in the page's upper half")
        XCTAssertGreaterThan(title.minY, author.maxY)
        XCTAssertGreaterThan(author.minY, date.maxY)
    }

    func testACoverWithoutAnAuthorHoldsTheTitleAndDateAndALongTitleWraps() throws {
        let long = String(repeating: "Harbour plan ", count: 12) + "end"
        var marks = PageMarks.none
        marks.cover = Cover(title: long, author: "", date: "2026-11-14")
        let cover = try XCTUnwrap(PDFDocument(data: try XCTUnwrap(PDFPages.compose([try blank()], marks: marks)))?.page(at: 0))
        let text = lines(cover)
        XCTAssertEqual(text.last, "2026-11-14")
        XCTAssertEqual(text.dropLast().joined(separator: " "), long, "the whole title, over more than one line")
        XCTAssertGreaterThan(text.count, 2)
        for line in text.dropLast() {
            XCTAssertLessThanOrEqual(try bounds(of: line, on: cover).width, PDFPages.content.width + 1)
        }
    }

    /// M24.332: a template's margin moves the header, the footer and the cut with it.
    func testAWiderMarginMovesTheHeaderFooterAndCut() throws {
        var marks = PageMarks(header: String(repeating: "Harbour ", count: 60), footer: "${pageNo}", values: [:])
        marks.margin = 72
        let page = try XCTUnwrap(PDFDocument(data: try XCTUnwrap(PDFPages.compose([try blank(margin: 72)], marks: marks)))?.page(at: 0))
        let header = try bounds(of: "Harbour Harbour", on: page)
        let footer = try bounds(of: "1", on: page)
        XCTAssertGreaterThan(header.minY, PDFPages.page.height - 72)
        XCTAssertLessThan(header.maxY, PDFPages.page.height - 36, "the header's baseline is 14 points above the text, 58 from the top")
        XCTAssertLessThan(footer.maxY, 72)
        XCTAssertGreaterThan(footer.minY, 36, "the footer's baseline is 20 points below the text, 52 from the foot")
        XCTAssertLessThanOrEqual(header.width, PDFPages.page.width - 144 + 1)
        XCTAssertGreaterThanOrEqual(header.minX, 72 - 1)
    }

    func testNoMarksDrawNoText() throws {
        let document = try XCTUnwrap(PDFDocument(data: try XCTUnwrap(PDFPages.compose([try blank()], marks: .none))))
        XCTAssertEqual(document.page(at: 0)?.string ?? "", "")
    }

    /// PDFKit reads the cut words back but not the ellipsis glyph, so the line's last glyph is checked on its own.
    func testAHeaderWiderThanThePagesTextIsCutWithAnEllipsis() throws {
        let long = String(repeating: "Harbour ", count: 60) + "end"
        let page = try XCTUnwrap(PDFDocument(data: try XCTUnwrap(PDFPages.compose([try blank()], marks: PageMarks(header: long, footer: "", values: [:]))))?.page(at: 0))
        let text = try XCTUnwrap(page.string)
        XCTAssertFalse(text.contains("end"), text)
        let drawn = try bounds(of: text, on: page)
        XCTAssertLessThanOrEqual(drawn.width, PDFPages.content.width + 1)
        XCTAssertGreaterThanOrEqual(drawn.minX, PDFPages.margin - 1)
        let last = try XCTUnwrap((CTLineGetGlyphRuns(PageMarks.line(long)) as? [CTRun])?.last)
        let font = try XCTUnwrap((CTRunGetAttributes(last) as NSDictionary)[kCTFontAttributeName] as! CTFont?)
        var glyph = CGGlyph()
        var ellipsis: UniChar = 0x2026
        XCTAssertTrue(CTFontGetGlyphsForCharacters(font, &ellipsis, &glyph, 1))
        var drawnLast = CGGlyph()
        CTRunGetGlyphs(last, CFRange(location: CTRunGetGlyphCount(last) - 1, length: 1), &drawnLast)
        XCTAssertEqual(drawnLast, glyph, "the line ends in the ellipsis")
    }
}
