import CoreGraphics
import PDFKit
import XCTest
@testable import Margin

/// M24.596: the incremental update that adds what Core Graphics on macOS 26 leaves out of a tagged
/// PDF, read back key by key from the file.
final class PDFFixUpTests: XCTestCase {
    private typealias E = PDFStructure.Element
    private let body = BlockStyle(font: "Helvetica", size: 15, weight: 400, italic: false, color: "#000000", lineHeight: 23.25, before: 0, after: 12.75, align: "left")
    private let heading = BlockStyle(font: "Helvetica", size: 24, weight: 600, italic: false, color: "#000000", lineHeight: 30, before: 0, after: 12, align: "left")
    private var file: URL!

    override func setUpWithError() throws {
        file = FileManager.default.temporaryDirectory.appendingPathComponent("PDFFixUp-\(UUID().uuidString).pdf")
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: file)
    }

    private func picture() -> CGImage {
        let context = CGContext(data: nil, width: 40, height: 20, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        context.setFillColor(CGColor(red: 0.2, green: 0.4, blue: 0.6, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: 40, height: 20))
        return context.makeImage()!
    }

    /// A heading, a paragraph with a link, a table, a figure, a rule and a French paragraph that runs
    /// onto page 2, with a header and a footer.
    private var document: TaggedDocument {
        let words = (1...600).map { "mot\($0)" }.joined(separator: " ")
        let cell = { (header: Bool, text: String) in TaggedCell(header: header, runs: [TaggedRun(text: text)]) }
        return TaggedDocument(title: "Harbour notes", lang: "en-GB", blocks: [
            .text(role: "H1", runs: [TaggedRun(text: "Harbour notes")], style: heading, lang: nil),
            .text(role: "P", runs: [TaggedRun(text: "Tide tables at "), TaggedRun(text: "the tide desk", link: "https://example.com/tides"), TaggedRun(text: ".")], style: body, lang: nil),
            .table(caption: nil, rows: [[cell(true, "Post"), cell(true, "Height")], [cell(false, "North"), cell(false, "4 m")]], style: body),
            .figure(src: "lamp", alt: "A lamp", caption: nil, style: body),
            .rule,
            .text(role: "P", runs: [TaggedRun(text: words)], style: body, lang: "fr"),
        ])
    }

    private let marks = PageMarks(header: "Harbour", footer: "${pageNo} of ${pageCount}", values: [:])

    private func drawn() throws -> TaggedPDF.Drawing {
        let image = picture()
        return try XCTUnwrap(TaggedPDF.drawing(document, marks: marks, image: { $0 == "lamp" ? image : nil }))
    }

    private func read(_ data: Data) throws -> PDFStructure {
        try data.write(to: file)
        return try XCTUnwrap(PDFStructure.read(file))
    }

    /// The catalog says version 1.7 and the note's language and shows the title, each page names its
    /// entry in the parent tree and orders its tabs by structure, and the tree is whole.
    func testTheCatalogPagesAndParentTreeAreWhole() throws {
        let drawing = try drawn()
        let read = try read(try PDFFixUp.fixed(drawing.data, lang: "en-GB", links: drawing.links))
        XCTAssertEqual(read.catalogKeys, ["Lang", "MarkInfo", "Metadata", "Pages", "StructTreeRoot", "Type", "Version", "ViewerPreferences"])
        XCTAssertEqual(read.catalogVersion, "1.7")
        XCTAssertEqual(read.lang, "en-GB")
        XCTAssertEqual(read.displayDocTitle, true)
        XCTAssertTrue(read.marked)
        XCTAssertEqual(read.title, "Harbour notes")
        XCTAssertEqual(read.structParents, [0, 1])
        XCTAssertEqual(read.tabs, ["S", "S"])
        XCTAssertEqual(read.parentTree, [0: ["H1", "Span", "Link", "Span", "TH", "TH", "TD", "TD", "Figure", "P"], 1: ["P"], 2: ["Link"]])
        XCTAssertEqual(read.treeKeys, ["K", "ParentTree", "ParentTreeNextKey", "Type"], "the ID tree Core Graphics names and never writes is gone")
        XCTAssertEqual(read.nextKey, 3)
    }

    /// The update's cross-reference section finds each object it wrote, and through /Prev each object
    /// Core Graphics wrote, read with the pass's own reader, which unlike Core Graphics repairs nothing.
    func testTheUpdatesCrossReferenceFindsEveryObject() throws {
        let drawing = try drawn()
        let original = try PDFFile(drawing.data)
        let fixed = try PDFFile(try PDFFixUp.fixed(drawing.data, lang: "en-GB", links: drawing.links))
        XCTAssertTrue(Set(original.offsets.keys).isSubset(of: Set(fixed.offsets.keys)))
        XCTAssertGreaterThan(fixed.offsets.count, original.offsets.count)
        for number in fixed.offsets.keys.sorted() { XCTAssertNoThrow(try fixed.object(number), "object \(number)") }
        XCTAssertEqual(fixed.trailer["Prev"]?.intValue, original.startxref)
    }

    /// Each page's marked content counts from 0 under its element's own tag, a header cell has its
    /// column scope, the link holds its annotation, and the annotation names its words and its key.
    func testElementsMarkedContentHeaderCellsAndLinks() throws {
        let drawing = try drawn()
        let read = try read(try PDFFixUp.fixed(drawing.data, lang: "en-GB", links: drawing.links))
        XCTAssertEqual(read.root, E(type: "Document", page: nil, mcids: [], children: [
            E(type: "H1", page: 1, mcids: [0], children: []),
            E(type: "P", page: nil, mcids: [], children: [
                E(type: "Span", page: 1, mcids: [1], children: []),
                E(type: "Link", page: 1, mcids: [2], children: [], objects: 1),
                E(type: "Span", page: 1, mcids: [3], children: []),
            ]),
            E(type: "Table", page: nil, mcids: [], children: [
                E(type: "TR", page: nil, mcids: [], children: [E(type: "TH", page: 1, mcids: [4], children: [], scope: "Column"), E(type: "TH", page: 1, mcids: [5], children: [], scope: "Column")]),
                E(type: "TR", page: nil, mcids: [], children: [E(type: "TD", page: 1, mcids: [6], children: []), E(type: "TD", page: 1, mcids: [7], children: [])]),
            ]),
            E(type: "Figure", alt: "A lamp", page: 1, mcids: [8], children: []),
            E(type: "P", lang: "fr", page: 1, mcids: [9], children: []),
            E(type: "P", lang: "fr", page: 2, mcids: [0], children: []),
        ]))
        XCTAssertEqual(read.annotations, [[PDFStructure.Annotation(structParent: 2, contents: "the tide desk")], []])
        XCTAssertEqual(read.text.map { $0.keys.sorted() }, [[0, 1, 2, 3, 4, 5, 6, 7, 9], [0]])
        XCTAssertEqual(read.text.first?[2], "the tide desk")
        XCTAssertEqual(read.images, [[8: 1], [:]])
    }

    /// The header, the footer and the rule are artifacts, nothing is drawn outside a sequence, every
    /// sequence closes on its page, and the containers' empty sequences are gone.
    func testHeadersFootersAndRulesAreArtifacts() throws {
        let drawing = try drawn()
        let read = try read(try PDFFixUp.fixed(drawing.data, lang: "en-GB", links: drawing.links))
        XCTAssertEqual(read.sequences, [["H1:0", "Span:1", "Link:2", "Span:3", "TH:4", "TH:5", "TD:6", "TD:7", "Figure:8", "Artifact", "P:9", "Artifact"], ["P:0", "Artifact"]])
        XCTAssertEqual(read.unmarked, ["", ""])
        XCTAssertEqual(read.artifacts.map(\.isEmpty), [false, false])
        XCTAssertEqual(read.fills, [[2: 1, -1: 1], [:]], "the link's underline in the Link, the rule in an artifact")
        XCTAssertEqual(read.unclosed, [0, 0])
    }

    /// PDFKit reads each page's words as it did before the pass.
    func testEachPageReadsTheSameText() throws {
        let drawing = try drawn()
        let before = try XCTUnwrap(PDFDocument(data: drawing.data))
        let after = try XCTUnwrap(PDFDocument(data: try PDFFixUp.fixed(drawing.data, lang: "en-GB", links: drawing.links)))
        XCTAssertEqual(after.pageCount, 2)
        XCTAssertEqual((0..<after.pageCount).map { after.page(at: $0)?.string }, (0..<before.pageCount).map { before.page(at: $0)?.string })
        XCTAssertTrue(after.page(at: 1)?.string?.contains("mot600") == true)
    }

    /// A file the pass cannot read is refused, and Export… then keeps the drawing as it was.
    func testAFileThePassCannotReadIsRefused() throws {
        XCTAssertThrowsError(try PDFFixUp.fixed(Data("%PDF-1.3\nnot a document\n%%EOF\n".utf8), lang: "en", links: []))
        let image = picture()
        let exported = try XCTUnwrap(TaggedPDF.export(document, marks: marks, image: { $0 == "lamp" ? image : nil }))
        XCTAssertEqual(try read(exported).catalogVersion, "1.7")
    }
}
