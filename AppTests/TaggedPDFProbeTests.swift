import AppKit
import CoreGraphics
import XCTest
@testable import Margin

/// M24.591: what Core Graphics' tag API writes on macOS 26, read back from the file, which decides
/// what M24.594 draws and what M24.596's pass must add.
final class TaggedPDFProbeTests: XCTestCase {
    private var file: URL!

    override func setUpWithError() throws {
        file = FileManager.default.temporaryDirectory.appendingPathComponent("TaggedPDFProbe-\(UUID().uuidString).pdf")
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: file)
    }

    private func tag(_ context: CGContext, _ type: CGPDFTagType, _ properties: [CGPDFTagProperty: String] = [:], _ draw: () -> Void) {
        CGPDFContextBeginTag(context, type, Dictionary(uniqueKeysWithValues: properties.map { ($0.key.rawValue, $0.value) }) as CFDictionary)
        draw()
        CGPDFContextEndTag(context)
    }

    private func write(_ context: CGContext, _ words: String, y: CGFloat) {
        NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
        (words as NSString).draw(at: NSPoint(x: 20, y: y), withAttributes: [.font: NSFont(name: "Helvetica", size: 12) ?? NSFont.systemFont(ofSize: 12)])
        NSGraphicsContext.current = nil
    }

    /// Two pages: a heading, a table, a figure, a link and a paragraph left open across the page
    /// break, under a Document tag with a language, and a footer on each page drawn with no tag.
    private func probe() throws {
        var box = CGRect(x: 0, y: 0, width: 400, height: 300)
        let context = try XCTUnwrap(CGContext(file as CFURL, mediaBox: &box, [kCGPDFContextTitle: "Harbour notes"] as CFDictionary))
        context.beginPDFPage(nil)
        CGPDFContextBeginTag(context, .document, [CGPDFTagProperty.languageText.rawValue: "en-GB"] as CFDictionary)
        tag(context, .header1) { write(context, "Harbour notes", y: 260) }
        tag(context, .table) {
            tag(context, .tableRow) {
                tag(context, .tableHeaderCell) { write(context, "Post", y: 220) }
                tag(context, .tableDataCell) { write(context, "North", y: 200) }
            }
        }
        tag(context, .figure, [.alternativeText: "A map of the pier"]) {
            context.setFillColor(CGColor(gray: 0.5, alpha: 1))
            context.fill(CGRect(x: 20, y: 120, width: 60, height: 40))
        }
        tag(context, .link) {
            write(context, "Tide tables", y: 90)
            context.setURL(URL(string: "https://example.com/tides")! as CFURL, for: CGRect(x: 20, y: 90, width: 80, height: 14))
        }
        CGPDFContextBeginTag(context, .paragraph, [:] as CFDictionary)
        write(context, "The pier runs forty", y: 60)
        write(context, "Footer one", y: 10)
        context.endPDFPage()
        context.beginPDFPage(nil)
        write(context, "metres from the wall.", y: 260)
        CGPDFContextEndTag(context)
        write(context, "Footer two", y: 10)
        CGPDFContextEndTag(context)
        context.endPDFPage()
        context.closePDF()
    }

    private typealias E = PDFStructure.Element

    /// What macOS 26 writes for the probe: a root Document of its own above the one Margin pushed,
    /// each element on page 1, nothing on page 2, no /StructParents and a bare link annotation.
    /// The paragraph left open across the break takes the page-1 footer into it, leaves two marked
    /// sequences open on page 1, and page 2's words go unmarked.
    func testWhatCoreGraphicsWritesOnMacOS26() throws {
        try probe()
        let read = try XCTUnwrap(PDFStructure.read(file))
        XCTAssertEqual(read.version, "1.3")
        XCTAssertEqual(read.catalogKeys, ["MarkInfo", "Pages", "StructTreeRoot", "Type"])
        XCTAssertTrue(read.marked)
        XCTAssertEqual(read.root, E(type: "Document", page: nil, mcids: [], children: [
            E(type: "Document", lang: "en-GB", page: nil, mcids: [], children: [
                E(type: "H1", page: 1, mcids: [2], children: []),
                E(type: "Table", page: nil, mcids: [], children: [
                    E(type: "TR", page: nil, mcids: [], children: [E(type: "TH", page: 1, mcids: [5], children: []), E(type: "TD", page: 1, mcids: [6], children: [])]),
                ]),
                E(type: "Figure", alt: "A map of the pier", page: 1, mcids: [7], children: []),
                E(type: "Link", page: 1, mcids: [8], children: []),
                E(type: "P", page: 1, mcids: [9], children: []),
            ]),
        ]))
        XCTAssertEqual(read.structParents, [nil, nil])
        XCTAssertEqual(read.annotationKeys, [[["A", "Border", "Rect", "Subtype", "Type"]], []])
        XCTAssertEqual(read.text, [[2: "Harbour notes", 5: "Post", 6: "North", 8: "Tide tables", 9: "The pier runs fortyFooter one"], [:]])
        XCTAssertEqual(read.unmarked, ["", "metres from the wall.Footer two"])
        XCTAssertEqual(read.unclosed, [2, 0])
    }

    /// The way M24.594 draws: each tag closed on the page it opened on, no Document of Margin's own,
    /// a paragraph split at the break as one on each page, and the footers drawn under no tag,
    /// which leaves them unmarked for M24.596 to mark as artifacts.
    func testTagsClosedOnTheirOwnPageBalanceEachPage() throws {
        var box = CGRect(x: 0, y: 0, width: 400, height: 300)
        let context = try XCTUnwrap(CGContext(file as CFURL, mediaBox: &box, nil))
        context.beginPDFPage(nil)
        tag(context, .header1) { write(context, "Harbour notes", y: 260) }
        tag(context, .paragraph) { write(context, "The pier runs forty", y: 60) }
        write(context, "Footer one", y: 10)
        context.endPDFPage()
        context.beginPDFPage(nil)
        tag(context, .paragraph) { write(context, "metres from the wall.", y: 260) }
        write(context, "Footer two", y: 10)
        context.endPDFPage()
        context.closePDF()
        let read = try XCTUnwrap(PDFStructure.read(file))
        XCTAssertEqual(read.root, E(type: "Document", page: nil, mcids: [], children: [
            E(type: "H1", page: 1, mcids: [1], children: []),
            E(type: "P", page: 1, mcids: [2], children: []),
            E(type: "P", page: 2, mcids: [3], children: []),
        ]))
        XCTAssertEqual(read.text, [[1: "Harbour notes", 2: "The pier runs forty"], [3: "metres from the wall."]])
        XCTAssertEqual(read.unmarked, ["Footer one", "Footer two"])
        XCTAssertEqual(read.unclosed, [0, 0])
    }
}
