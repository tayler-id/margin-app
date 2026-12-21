import XCTest
@testable import Margin

/// M24.593: the tagged PDF's block list laid out on Letter pages at the template's margin.
final class TaggedLayoutTests: XCTestCase {
    private let body = BlockStyle(font: "Helvetica", size: 15, weight: 400, italic: false, color: "#000000", lineHeight: 23.25, before: 0, after: 12.75, align: "left")
    private let heading = BlockStyle(font: "Helvetica", size: 24, weight: 600, italic: false, color: "#000000", lineHeight: 30, before: 0, after: 12, align: "left")

    private func p(_ text: String) -> TaggedBlock { .text(role: "P", runs: [TaggedRun(text: text)], style: body, lang: nil) }
    private func h2(_ text: String) -> TaggedBlock { .text(role: "H2", runs: [TaggedRun(text: text)], style: heading, lang: nil) }
    private func lay(_ blocks: [TaggedBlock], images: [String: CGSize] = [:]) -> [[PlacedElement]] {
        TaggedLayout.pages(TaggedDocument(title: "Harbour", lang: "en-GB", blocks: blocks), imageSize: { images[$0] })
    }

    /// The roles and texts of a page's elements, children inside parentheses.
    private func outline(_ elements: [PlacedElement]) -> [String] {
        elements.map { element in
            let inner = element.children.isEmpty ? "" : "(\(outline(element.children).joined(separator: " ")))"
            return element.text.isEmpty ? "\(element.role)\(inner)" : "\(element.role):\(element.text.prefix(12))\(inner)"
        }
    }

    func testAShortNoteIsOnePageInOrderInsideTheMargin() throws {
        let pages = lay([.text(role: "H1", runs: [TaggedRun(text: "Harbour notes")], style: heading, lang: nil), p("The pier runs forty metres."), p("Low water at six.")])
        XCTAssertEqual(pages.map(outline), [["H1:Harbour note", "P:The pier run", "P:Low water at"]])
        let first = try XCTUnwrap(pages.first?.first)
        XCTAssertEqual(first.frame.minX, 36)
        XCTAssertEqual(first.frame.minY, 36)
        XCTAssertEqual(first.frame.width, 540)
    }

    /// A paragraph past the page's end goes on as a second element on the next page, with the rest of its text.
    func testALongParagraphSplitsIntoOneElementOnEachPage() throws {
        let words = (1...700).map { "word\($0)" }.joined(separator: " ")
        let pages = lay([p(words)])
        XCTAssertEqual(pages.count, 2)
        XCTAssertEqual(pages.map { $0.map(\.role) }, [["P"], ["P"]])
        let joined = pages.flatMap { $0 }.map(\.text).joined(separator: " ")
        XCTAssertEqual(joined.split(separator: " ").count, 700)
        XCTAssertEqual(pages.dropFirst().first?.first?.frame.minY, 36)
    }

    /// A heading never ends a page: one that would leave no room for the line after it starts the next.
    func testAHeadingMovesToTheNextPageWithTheBlockAfterIt() throws {
        let filler = (1...25).map { p("Line \($0) of the harbour log.") }
        let pages = lay(filler + [h2("Tides"), p("Low water at six.")])
        XCTAssertEqual(pages.count, 2)
        // The heading itself fits under the 25 lines, and only the line after it does not.
        XCTAssertEqual(pages.first?.count, 25)
        XCTAssertEqual(pages.map { $0.last?.role }, ["P", "P"])
        XCTAssertEqual(outline(pages.dropFirst().first ?? []), ["H2:Tides", "P:Low water at"])
    }

    /// Rows never split, so a long table is one Table on each page, each with whole rows.
    func testATableSplitsBetweenRowsAsATableOnEachPage() throws {
        let rows = [[TaggedCell(header: true, runs: [TaggedRun(text: "Post")]), TaggedCell(header: true, runs: [TaggedRun(text: "Height")])]]
            + (1...40).map { [TaggedCell(header: false, runs: [TaggedRun(text: "Post \($0)")]), TaggedCell(header: false, runs: [TaggedRun(text: "\($0) m")])] }
        let pages = lay([.table(caption: [TaggedRun(text: "Posts")], rows: rows, style: body)])
        XCTAssertEqual(pages.count, 2)
        XCTAssertEqual(pages.map { $0.map(\.role) }, [["Table"], ["Table"]])
        let first = try XCTUnwrap(pages.first?.first)
        XCTAssertEqual(first.children.first?.role, "Caption")
        XCTAssertEqual(outline(Array(first.children.dropFirst().prefix(2))), ["TR(TH:Post TH:Height)", "TR(TD:Post 1 TD:1 m)"])
        let counted = pages.flatMap { $0 }.flatMap(\.children).filter { $0.role == "TR" }
        XCTAssertEqual(counted.count, 41)
        XCTAssertEqual(counted.filter { $0.children.count == 2 }.count, 41)
    }

    /// An image comes in at its CSS size, three quarters of a point a pixel, and a wide one shrinks to the text's width keeping its shape.
    func testAnImageScalesToTheTextWidthKeepingItsShape() throws {
        let pages = lay([.figure(src: "margin-file://Trip/lamp.png", alt: "A lamp", caption: nil, style: body), .figure(src: "margin-file://Trip/map.png", alt: "A map", caption: [TaggedRun(text: "The north pier")], style: body)], images: ["margin-file://Trip/lamp.png": CGSize(width: 200, height: 100), "margin-file://Trip/map.png": CGSize(width: 2000, height: 1000)])
        let figures = try XCTUnwrap(pages.first)
        XCTAssertEqual(figures.map(\.role), ["Figure", "Figure"])
        let lamp = try XCTUnwrap(figures.first)
        let map = try XCTUnwrap(figures.dropFirst().first)
        XCTAssertEqual(lamp.frame.size, CGSize(width: 150, height: 75))
        XCTAssertEqual(lamp.alt, "A lamp")
        XCTAssertEqual(map.frame.width, 540)
        XCTAssertEqual(map.children.first?.frame.size, CGSize(width: 540, height: 270))
        XCTAssertEqual(outline(map.children), ["Image", "Caption:The north pi"])
    }

    /// M24.595: a link's words are underlined, and the words around them are not.
    func testALinkIsUnderlined() throws {
        let text = TaggedLayout.attributed([TaggedRun(text: "Tides at "), TaggedRun(text: "the office", link: "https://example.com/tides"), TaggedRun(text: ".")], body)
        var underlined: [String] = []
        text.enumerateAttribute(.underlineStyle, in: NSRange(location: 0, length: text.length)) { value, range, _ in
            if (value as? Int) == NSUnderlineStyle.single.rawValue { underlined.append((text.string as NSString).substring(with: range)) }
        }
        XCTAssertEqual(underlined, ["the office"])
    }

    /// M24.595: an image that did not load takes no room, so the block after it starts where it would have.
    func testAMissingImageTakesNoRoom() throws {
        let pages = lay([.figure(src: "margin-file://Trip/gone.png", alt: "A lamp that is gone", caption: nil, style: body), p("After the lamp.")])
        XCTAssertEqual(pages.map(outline), [["Figure", "P:After the la"]])
        XCTAssertEqual(pages.first?.first?.frame.size, .zero)
        XCTAssertEqual(pages.first?.last?.frame.minY, 36)
    }

    func testAListItemHasItsLabelAndItsBody() throws {
        let pages = lay([.list(ordered: false, items: [TaggedListItem(label: "•", blocks: [p("Lamps")]), TaggedListItem(label: "☑", blocks: [p("Posts")])], style: body)])
        XCTAssertEqual(pages.map(outline), [["L(LI(Lbl:• LBody(P:Lamps)) LI(Lbl:☑ LBody(P:Posts)))"]])
    }
}
