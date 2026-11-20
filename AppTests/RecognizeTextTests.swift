import AppKit
import PDFKit
import XCTest
@testable import Margin

/// M41.6: what Vision reads, as Markdown in reading order.
final class RecognizeTextTests: XCTestCase {
    private let top = CGRect(x: 0.07, y: 0.89, width: 0.27, height: 0.05)

    /// Vision lists a title, each list item and each table cell again as a paragraph, so those go,
    /// and the rest reads from the top of the page down.
    func testBlocksReadTopDownWithTheirRepeatsLeftOut() {
        let blocks: [RecognizedBlock] = [
            .table(rows: [["Post", "Height"], ["North", "3 m"], ["South | east", "4 m"], ["", ""]], CGRect(x: 0.07, y: 0.23, width: 0.47, height: 0.31)),
            .paragraph("Post", CGRect(x: 0.08, y: 0.47, width: 0.05, height: 0.03)),
            .list(ordered: false, items: ["Check the lamps", "Count the posts"], CGRect(x: 0.08, y: 0.61, width: 0.2, height: 0.13)),
            .paragraph("• Check the lamps", CGRect(x: 0.08, y: 0.71, width: 0.2, height: 0.03)),
            .paragraph("The pier runs forty metres\nfrom the wall.", CGRect(x: 0.07, y: 0.8, width: 0.59, height: 0.03)),
            .paragraph("Harbour notes", top),
            .title("Harbour notes", top),
        ]
        XCTAssertEqual(RecognizeText.markdown(blocks), "**Harbour notes**\n\nThe pier runs forty metres from the wall.\n\n- Check the lamps\n- Count the posts\n\n| Post | Height |\n| --- | --- |\n| North | 3 m |\n| South \\| east | 4 m |")
    }

    func testAnOrderedListIsNumberedAndARaggedTableIsSquared() {
        let blocks: [RecognizedBlock] = [
            .list(ordered: true, items: ["Moor the boat", "Tie the line"], CGRect(x: 0.1, y: 0.7, width: 0.3, height: 0.1)),
            .table(rows: [["Day", "Tide", "Wind"], ["Monday", "Low"]], CGRect(x: 0.1, y: 0.3, width: 0.5, height: 0.2)),
        ]
        XCTAssertEqual(RecognizeText.markdown(blocks), "1. Moor the boat\n2. Tie the line\n\n| Day | Tide | Wind |\n| --- | --- | --- |\n| Monday | Low |  |")
    }

    func testNothingReadIsEmpty() {
        XCTAssertEqual(RecognizeText.markdown([]), "")
    }

    // Real reads: a page of text drawn as a scan would show it, as a PNG and as a PDF's second page.

    private var folder: URL!

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("RecognizeTextTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: folder)
    }

    private func write(_ words: String, at point: NSPoint, size: CGFloat = 30, bold: Bool = false) {
        (words as NSString).draw(at: point, withAttributes: [.font: bold ? NSFont.boldSystemFont(ofSize: size) : NSFont.systemFont(ofSize: size), .foregroundColor: NSColor.black])
    }

    /// A title, a sentence, a list of three and a table of three rows, drawn on white with the table's rules.
    private func scan() throws -> CGImage {
        let context = try XCTUnwrap(CGContext(data: nil, width: 1200, height: 900, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(gray: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: 1200, height: 900))
        NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
        write("Harbour notes", at: NSPoint(x: 80, y: 800), size: 48, bold: true)
        write("The pier runs forty metres from the wall to the last post.", at: NSPoint(x: 80, y: 720))
        for (index, item) in ["• Check the lamps", "• Count the posts", "• Paint the rail"].enumerated() { write(item, at: NSPoint(x: 100, y: 640 - CGFloat(index) * 45)) }
        for (row, cells) in [["Post", "Height"], ["North", "3 m"], ["South", "4 m"]].enumerated() {
            for (column, cell) in cells.enumerated() { write(cell, at: NSPoint(x: 100 + CGFloat(column) * 300, y: 420 - CGFloat(row) * 70)) }
        }
        NSGraphicsContext.current = nil
        context.setStrokeColor(CGColor(gray: 0, alpha: 1))
        context.setLineWidth(2)
        for row in 0...3 {
            context.move(to: CGPoint(x: 80, y: 480 - CGFloat(row) * 70))
            context.addLine(to: CGPoint(x: 680, y: 480 - CGFloat(row) * 70))
        }
        for column in 0...2 {
            context.move(to: CGPoint(x: 80 + CGFloat(column) * 300, y: 270))
            context.addLine(to: CGPoint(x: 80 + CGFloat(column) * 300, y: 480))
        }
        context.strokePath()
        return try XCTUnwrap(context.makeImage())
    }

    private let scanned = "**Harbour notes**\n\nThe pier runs forty metres from the wall to the last post.\n\n- Check the lamps\n- Count the posts\n- Paint the rail\n\n| Post | Height |\n| --- | --- |\n| North | 3 m |\n| South | 4 m |"

    func testAnImageReadsAsMarkdownWithItsListAndTable() async throws {
        let file = folder.appendingPathComponent("Scan.png")
        let rep = NSBitmapImageRep(cgImage: try scan())
        try XCTUnwrap(rep.representation(using: .png, properties: [:])).write(to: file)
        let read = try await RecognizeText.read(file)
        XCTAssertEqual(read, scanned)
    }

    /// A page that holds its own text is read from PDFKit, and a scanned one with Vision.
    func testAPDFReadsItsTextPageFromPDFKitAndItsScannedPageWithVision() async throws {
        let file = folder.appendingPathComponent("Two pages.pdf")
        var box = CGRect(x: 0, y: 0, width: 600, height: 450)
        let pdf = try XCTUnwrap(CGContext(file as CFURL, mediaBox: &box, nil))
        pdf.beginPDFPage(nil)
        NSGraphicsContext.current = NSGraphicsContext(cgContext: pdf, flipped: false)
        write("Low water is at six.", at: NSPoint(x: 40, y: 380), size: 18)
        write("High water is at noon.", at: NSPoint(x: 40, y: 350), size: 18)
        NSGraphicsContext.current = nil
        pdf.endPDFPage()
        pdf.beginPDFPage(nil)
        pdf.draw(try scan(), in: box)
        pdf.endPDFPage()
        pdf.closePDF()
        let read = try await RecognizeText.read(file)
        XCTAssertEqual(read, "**Page 1**\n\nLow water is at six.\nHigh water is at noon.\n\n**Page 2**\n\n" + scanned)
    }
}
