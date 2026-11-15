import PDFKit
import XCTest
@testable import Margin

/// M24.33: the header and footer drawn on each PDF page, read back with PDFKit.
@MainActor
final class PDFMarksTests: XCTestCase {
    /// One empty page as wide and tall as the page's text area, as WebKit gives a slice.
    private func blank() throws -> Data {
        let data = NSMutableData()
        var box = CGRect(origin: .zero, size: PDFPages.content)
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
