import PDFKit
import XCTest
@testable import Margin

/// M24.33: pages of a PDF through the page renderer, with a header and footer, each kept as a PNG
/// that `make pdf-look` exports, so the pages can be looked at with no window on screen.
@MainActor
final class PDFLookTests: XCTestCase {
    func testTwoPagesCarryTheirHeaderAndFooter() async throws {
        let paragraphs = (1...40).map { "<p>Paragraph \($0) of the harbour plan, long enough to wrap across the page's text so that the pages fill.</p>" }.joined()
        let html = "<!doctype html><html><head><title>Plan</title><style>body { font: 15px -apple-system; margin: 0 } h1 { margin-top: 0 }</style></head><body><article class=\"preview\"><h1>Harbour plan</h1>\(paragraphs)</article></body></html>"
        let marks = PageMarks(header: "${title}", footer: "${pageNo} / ${pageCount}", values: ["title": "Harbour plan"])
        let pdf = try await PageRenderer.pdf(html, marks: marks)
        let document = try XCTUnwrap(PDFDocument(data: pdf))
        XCTAssertGreaterThanOrEqual(document.pageCount, 2)
        for index in 0..<document.pageCount {
            let page = try XCTUnwrap(document.page(at: index))
            XCTAssertTrue(page.string?.contains("\(index + 1) / \(document.pageCount)") == true, page.string ?? "no text")
            let attachment = XCTAttachment(image: page.thumbnail(of: CGSize(width: 1224, height: 1584), for: .mediaBox))
            attachment.name = "page-\(index + 1)"
            attachment.lifetime = .keepAlways
            add(attachment)
        }
    }
}
