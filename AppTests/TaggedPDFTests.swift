import CoreGraphics
import PDFKit
import XCTest
@testable import Margin

/// M24.594: the laid-out tagged document drawn into a PDF, each element inside its tag and closed on
/// its own page, read back from the file with `PDFStructure`.
final class TaggedPDFTests: XCTestCase {
    private typealias E = PDFStructure.Element
    private let body = BlockStyle(font: "Helvetica", size: 15, weight: 400, italic: false, color: "#000000", lineHeight: 23.25, before: 0, after: 12.75, align: "left")
    private let heading = BlockStyle(font: "Helvetica", size: 24, weight: 600, italic: false, color: "#000000", lineHeight: 30, before: 0, after: 12, align: "left")
    private var file: URL!

    override func setUpWithError() throws {
        file = FileManager.default.temporaryDirectory.appendingPathComponent("TaggedPDF-\(UUID().uuidString).pdf")
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: file)
    }

    private func p(_ text: String, lang: String? = nil) -> TaggedBlock { .text(role: "P", runs: [TaggedRun(text: text)], style: body, lang: lang) }

    private func picture(_ width: Int, _ height: Int) -> CGImage {
        let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        context.setFillColor(CGColor(red: 0.2, green: 0.4, blue: 0.6, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        return context.makeImage()!
    }

    private func read(_ blocks: [TaggedBlock], marks: PageMarks = .none, images: [String: CGImage] = [:]) throws -> PDFStructure {
        let data = try XCTUnwrap(TaggedPDF.data(TaggedDocument(title: "Harbour notes", lang: "en-GB", blocks: blocks), marks: marks, image: { images[$0] }))
        try data.write(to: file)
        return try XCTUnwrap(PDFStructure.read(file))
    }

    /// Every kind of block on one page: each element's type in order, a Figure's Alt, a paragraph in
    /// another language with its Lang, the text inside each element, and the title in the info. A
    /// caption follows its Figure, since Core Graphics leaves content beside a child tag in no element.
    func testEachElementIsDrawnInsideItsTagWithItsAltAndLang() throws {
        let read = try read([
            .text(role: "H1", runs: [TaggedRun(text: "Harbour notes")], style: heading, lang: nil),
            p("Le quai est long.", lang: "fr"),
            .list(ordered: true, items: [TaggedListItem(label: "1.", blocks: [p("Lamps")])], style: body),
            .table(caption: nil, rows: [
                [TaggedCell(header: true, runs: [TaggedRun(text: "Post")]), TaggedCell(header: true, runs: [TaggedRun(text: "Height")])],
                [TaggedCell(header: false, runs: [TaggedRun(text: "North")]), TaggedCell(header: false, runs: [TaggedRun(text: "4 m")])],
            ], style: body),
            .figure(src: "lamp", alt: "A lamp on the pier", caption: nil, style: body),
            .figure(src: "map", alt: "A map", caption: [TaggedRun(text: "The north pier")], style: body),
            .rule,
            p("Low water at six."),
        ], images: ["lamp": picture(40, 20), "map": picture(80, 40)])
        XCTAssertEqual(read.title, "Harbour notes")
        XCTAssertTrue(read.marked)
        XCTAssertEqual(read.root, E(type: "Document", page: nil, mcids: [], children: [
            E(type: "H1", page: 1, mcids: [1], children: []),
            E(type: "P", lang: "fr", page: 1, mcids: [2], children: []),
            E(type: "L", page: nil, mcids: [], children: [
                E(type: "LI", page: nil, mcids: [], children: [
                    E(type: "Lbl", page: 1, mcids: [5], children: []),
                    E(type: "LBody", page: nil, mcids: [], children: [E(type: "P", page: 1, mcids: [7], children: [])]),
                ]),
            ]),
            E(type: "Table", page: nil, mcids: [], children: [
                E(type: "TR", page: nil, mcids: [], children: [E(type: "TH", page: 1, mcids: [10], children: []), E(type: "TH", page: 1, mcids: [11], children: [])]),
                E(type: "TR", page: nil, mcids: [], children: [E(type: "TD", page: 1, mcids: [13], children: []), E(type: "TD", page: 1, mcids: [14], children: [])]),
            ]),
            E(type: "Figure", alt: "A lamp on the pier", page: 1, mcids: [15], children: []),
            E(type: "Figure", alt: "A map", page: 1, mcids: [16], children: []),
            E(type: "Caption", page: 1, mcids: [17], children: []),
            E(type: "P", page: 1, mcids: [18], children: []),
        ]))
        XCTAssertEqual(read.text, [[1: "Harbour notes", 2: "Le quai est long.", 5: "1.", 7: "Lamps", 10: "Post", 11: "Height", 13: "North", 14: "4 m", 17: "The north pier", 18: "Low water at six."]])
        XCTAssertEqual(read.images, [[15: 1, 16: 1]])
        XCTAssertEqual(read.fills, [[-1: 1]], "the rule is filled under no tag")
        XCTAssertEqual(read.unmarked, [""])
        XCTAssertEqual(read.unclosed, [0])
    }

    /// A paragraph over a page break is a P on each page, each closed on its page, and the header and
    /// footer are drawn on each page under no tag.
    func testAParagraphOverABreakIsAnElementOnEachPageAndTheMarksStayUntagged() throws {
        let words = (1...700).map { "word\($0)" }.joined(separator: " ")
        let marks = PageMarks(header: "Harbour", footer: "${pageNo} of ${pageCount}", values: [:])
        let read = try read([p(words)], marks: marks)
        XCTAssertEqual(read.root, E(type: "Document", page: nil, mcids: [], children: [
            E(type: "P", page: 1, mcids: [1], children: []),
            E(type: "P", page: 2, mcids: [2], children: []),
        ]))
        XCTAssertEqual(read.text.map { $0.keys.sorted() }, [[1], [2]])
        let drawn = read.text.flatMap(\.values).joined(separator: " ").split(whereSeparator: \.isWhitespace)
        XCTAssertEqual(drawn.count, 700)
        XCTAssertEqual(drawn.first, "word1")
        XCTAssertEqual(drawn.last, "word700")
        XCTAssertEqual(read.unmarked.map(\.isEmpty), [false, false])
        XCTAssertEqual(read.unclosed, [0, 0])
        let bare = try self.read([p(words)])
        XCTAssertEqual(bare.unmarked, ["", ""])
    }

    /// The cover is its own first page with nothing tagged on it, and the note starts on page 2.
    func testTheCoverIsAnUntaggedFirstPage() throws {
        var marks = PageMarks(header: "", footer: "", values: [:])
        marks.cover = Cover(title: "Harbour notes", author: "Tayler", date: "2026-11-21")
        let read = try read([.text(role: "H1", runs: [TaggedRun(text: "Tides")], style: heading, lang: nil)], marks: marks)
        XCTAssertEqual(read.root, E(type: "Document", page: nil, mcids: [], children: [E(type: "H1", page: 2, mcids: [1], children: [])]))
        XCTAssertEqual(read.text, [[:], [1: "Tides"]])
        XCTAssertEqual(read.unmarked.map(\.isEmpty), [false, true])
        XCTAssertEqual(read.unclosed, [0, 0])
    }

    /// A link is a Link inside its paragraph with the link's annotation on the page, words in another
    /// language are a Span with their Lang, and the paragraph's other words are Spans beside them.
    func testALinkIsALinkElementAndAnotherLanguageIsASpan() throws {
        let read = try read([
            .text(role: "P", runs: [TaggedRun(text: "Tide tables at "), TaggedRun(text: "the tide desk", link: "https://example.com/tides"), TaggedRun(text: ".")], style: body, lang: nil),
            .text(role: "P", runs: [TaggedRun(text: "Say "), TaggedRun(text: "bonjour", lang: "fr"), TaggedRun(text: " to the keeper.")], style: body, lang: nil),
        ])
        XCTAssertEqual(read.root, E(type: "Document", page: nil, mcids: [], children: [
            E(type: "P", page: nil, mcids: [], children: [
                E(type: "Span", page: 1, mcids: [2], children: []), E(type: "Link", page: 1, mcids: [3], children: []), E(type: "Span", page: 1, mcids: [4], children: []),
            ]),
            E(type: "P", page: nil, mcids: [], children: [
                E(type: "Span", page: 1, mcids: [6], children: []), E(type: "Span", lang: "fr", page: 1, mcids: [7], children: []), E(type: "Span", page: 1, mcids: [8], children: []),
            ]),
        ]))
        XCTAssertEqual(read.text, [[2: "Tide tables at ", 3: "the tide desk", 4: ".", 6: "Say ", 7: "bonjour", 8: " to the keeper."]])
        XCTAssertEqual(read.annotationKeys, [[["A", "Border", "Rect", "Subtype", "Type"]]])
        XCTAssertEqual(read.fills, [[3: 1]], "the link's underline is drawn inside the Link")
        XCTAssertEqual(read.unclosed, [0])
    }

    /// M24.595: Core Text's run drawing leaves out a strikethrough, so it is drawn inside its paragraph.
    func testAStrikethroughIsDrawnInsideItsBlock() throws {
        let read = try read([.text(role: "P", runs: [TaggedRun(text: "Keep "), TaggedRun(text: "the old lamp", strike: true), TaggedRun(text: " lit.")], style: body, lang: nil)])
        XCTAssertEqual(read.text, [[1: "Keep the old lamp lit."]])
        XCTAssertEqual(read.fills, [[1: 1]])
    }

    /// A block or words in the note's own language get no Lang of their own and no Span.
    func testWordsInTheNotesOwnLanguageGetNoLang() throws {
        let read = try read([.text(role: "P", runs: [TaggedRun(text: "Low water "), TaggedRun(text: "at six", lang: "en-GB")], style: body, lang: "en-GB")])
        XCTAssertEqual(read.root, E(type: "Document", page: nil, mcids: [], children: [E(type: "P", page: 1, mcids: [1], children: [])]))
        XCTAssertEqual(read.text, [[1: "Low water at six"]])
    }

    /// Core Text draws "fi" as one glyph, and the page's text still reads as the words were written.
    func testALigatureReadsBackAsItsLetters() throws {
        _ = try read([p("Ask at the office.")])
        XCTAssertEqual(PDFDocument(url: file)?.page(at: 0)?.string?.trimmingCharacters(in: .whitespacesAndNewlines), "Ask at the office.")
    }

    /// An image that did not load keeps its Figure and Alt, since Core Graphics marks a tag's sequence
    /// when it begins, and a note with no blocks is one blank page, which Core Graphics adds itself.
    func testAMissingImageKeepsItsFigureAndAnEmptyNoteIsOnePage() throws {
        let read = try read([.figure(src: "gone", alt: "A map that is gone", caption: nil, style: body)])
        XCTAssertEqual(read.root, E(type: "Document", page: nil, mcids: [], children: [E(type: "Figure", alt: "A map that is gone", page: 1, mcids: [1], children: [])]))
        let empty = try XCTUnwrap(TaggedPDF.data(TaggedDocument(title: "", lang: "en-GB", blocks: [])))
        let document = try XCTUnwrap(CGPDFDocument(CGDataProvider(data: empty as CFData)!))
        XCTAssertEqual(document.numberOfPages, 1)
    }
}
