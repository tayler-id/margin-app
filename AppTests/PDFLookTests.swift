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

    /// M24.595: a Tagged PDF's pages, with a cover, a header and a footer, headings, a list, a table,
    /// a figure with its caption, a link, a quote and code, in the export page's styles.
    func testATaggedPDFsPages() throws {
        func style(_ size: Double, weight: Int = 400, line: Double, before: Double = 0, after: Double = 15, font: String = "-apple-system", color: String = "#000000") -> BlockStyle {
            BlockStyle(font: font, size: size, weight: weight, italic: false, color: color, lineHeight: line, before: before, after: after, align: "left")
        }
        let body = style(15, line: 23.25)
        func p(_ text: String) -> TaggedBlock { .text(role: "P", runs: [TaggedRun(text: text)], style: body, lang: nil) }
        let filler = (1...14).map { p("Paragraph \($0) of the harbour plan, long enough to wrap across the page's text so that the pages fill and the second page shows its header and footer.") }
        let cell = { (header: Bool, text: String) in TaggedCell(header: header, runs: [TaggedRun(text: text, bold: header ? true : nil)]) }
        let document = TaggedDocument(title: "Harbour plan", lang: "en", blocks: [
            .text(role: "H1", runs: [TaggedRun(text: "Harbour plan")], style: style(30, weight: 700, line: 37.5, after: 20), lang: nil),
            .text(role: "P", runs: [TaggedRun(text: "The tide tables are at "), TaggedRun(text: "the harbour office", link: "https://example.com/tides"), TaggedRun(text: ", and the keeper says "), TaggedRun(text: "bonjour", italic: true, lang: "fr"), TaggedRun(text: " to every boat.")], style: body, lang: nil),
            .text(role: "H2", runs: [TaggedRun(text: "Posts")], style: style(22.5, weight: 600, line: 30, before: 24, after: 12), lang: nil),
            .list(ordered: false, items: [TaggedListItem(label: "•", blocks: [p("Check the lamps at dusk.")]), TaggedListItem(label: "•", blocks: [p("Count the posts on the north pier.")])], style: body),
            .table(caption: [TaggedRun(text: "Post heights")], rows: [[cell(true, "Post"), cell(true, "Height")], [cell(false, "North"), cell(false, "4 m")], [cell(false, "South"), cell(false, "3.5 m")]], style: body),
            .figure(src: "map", alt: "A map of the north pier", caption: [TaggedRun(text: "The north pier at low water")], style: body),
            .quote(blocks: [p("Low water at six, high water at noon.")], style: style(15, line: 23.25, color: "#444444")),
            .code(text: "lamps = 12\nposts = lamps * 2", language: "python", style: style(13, line: 19.5)),
        ] + filler)
        var marks = PageMarks(header: "${title}", footer: "${pageNo} / ${pageCount}", values: ["title": "Harbour plan"])
        marks.cover = Cover(title: "Harbour plan", author: "Ana Lima", date: "2026-11-21")
        let map = try XCTUnwrap(CGContext(data: nil, width: 480, height: 240, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        map.setFillColor(CGColor(red: 0.85, green: 0.9, blue: 0.95, alpha: 1))
        map.fill(CGRect(x: 0, y: 0, width: 480, height: 240))
        map.setFillColor(CGColor(red: 0.45, green: 0.5, blue: 0.55, alpha: 1))
        map.fill(CGRect(x: 200, y: 0, width: 40, height: 180))
        let image = try XCTUnwrap(map.makeImage())
        let pdf = try XCTUnwrap(TaggedPDF.export(document, marks: marks, image: { $0 == "map" ? image : nil }))
        let pages = try XCTUnwrap(PDFDocument(data: pdf))
        XCTAssertGreaterThanOrEqual(pages.pageCount, 3)
        for index in 0..<pages.pageCount {
            let page = try XCTUnwrap(pages.page(at: index))
            let words = index == 0 ? "Ana Lima" : "\(index) / \(pages.pageCount - 1)"
            XCTAssertTrue(page.string?.contains(words) == true, page.string ?? "no text")
            let attachment = XCTAttachment(image: page.thumbnail(of: CGSize(width: 1224, height: 1584), for: .mediaBox))
            attachment.name = "tagged-page-\(index + 1)"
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
