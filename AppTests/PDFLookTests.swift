import PDFKit
import XCTest
@testable import Margin

/// M24.33 and M24.331: pages of a PDF through the page renderer, with a cover, a header and a
/// footer, each kept as a PNG that `make pdf-look` exports, so the pages can be looked at with no
/// window on screen.
@MainActor
final class PDFLookTests: XCTestCase {
    func testACoverAndThePagesAfterItCarryTheirHeaderAndFooter() async throws {
        let paragraphs = (1...40).map { "<p>Paragraph \($0) of the harbour plan, long enough to wrap across the page's text so that the pages fill.</p>" }.joined()
        let html = "<!doctype html><html><head><title>Plan</title><style>body { font: 15px -apple-system; margin: 0 } h1 { margin-top: 0 }</style></head><body><article class=\"preview\"><h1>Harbour plan</h1>\(paragraphs)</article></body></html>"
        var marks = PageMarks(header: "${title}", footer: "${pageNo} / ${pageCount}", values: ["title": "Harbour plan"])
        marks.cover = Cover(title: "Harbour plan", author: "Ana Lima", date: "2026-11-14")
        let pdf = try await PageRenderer.pdf(html, marks: marks)
        let document = try XCTUnwrap(PDFDocument(data: pdf))
        XCTAssertGreaterThanOrEqual(document.pageCount, 3)
        for index in 0..<document.pageCount {
            let page = try XCTUnwrap(document.page(at: index))
            let words = index == 0 ? "Ana Lima" : "\(index) / \(document.pageCount - 1)"
            XCTAssertTrue(page.string?.contains(words) == true, page.string ?? "no text")
            let attachment = XCTAttachment(image: page.thumbnail(of: CGSize(width: 1224, height: 1584), for: .mediaBox))
            attachment.name = "page-\(index + 1)"
            attachment.lifetime = .keepAlways
            add(attachment)
        }
    }

    /// M24.332: a page in the Serif template, with its 54-point margins.
    func testASerifPage() async throws {
        let paragraphs = (1...6).map { "<p>Paragraph \($0) of the harbour plan, long enough to wrap across the page's text so that the lines show their height.</p>" }.joined()
        let html = "<!doctype html><html><head><title>Plan</title><style>body { font: 15px -apple-system; margin: 0 } h1 { margin-top: 0 }</style></head><body><article class=\"preview\"><h1>Harbour plan</h1>\(paragraphs)</article></body></html>"
        var marks = PageMarks(header: "${title}", footer: "${pageNo} / ${pageCount}", values: ["title": "Harbour plan"])
        marks.css = ExportTemplates.serif
        marks.margin = ExportTemplates.margin(of: marks.css)
        let pdf = try await PageRenderer.pdf(HTMLDocument.templated(html, css: marks.css), marks: marks)
        let page = try XCTUnwrap(PDFDocument(data: pdf)?.page(at: 0))
        let text = try XCTUnwrap(page.string)
        XCTAssertEqual(try XCTUnwrap(page.selection(for: (text as NSString).range(of: "Paragraph 1"))).bounds(for: page).minX, 54, accuracy: 3)
        let attachment = XCTAttachment(image: page.thumbnail(of: CGSize(width: 1224, height: 1584), for: .mediaBox))
        attachment.name = "serif-page-1"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
