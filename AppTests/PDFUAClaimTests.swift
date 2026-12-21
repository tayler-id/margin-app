import XCTest
@testable import Margin

/// M24.597: the XMP in a Tagged PDF's catalog, which PDF/UA-1 asks for. It names the title, and it
/// says the file is PDF/UA-1 only when the note's own content breaks none of the rules a note can
/// break: an image or a formula with no alt text, and headings that start below level 1 or skip one.
final class PDFUAClaimTests: XCTestCase {
    private let body = BlockStyle(font: "Helvetica", size: 15, weight: 400, italic: false, color: "#000000", lineHeight: 23.25, before: 0, after: 12.75, align: "left")
    private var file: URL!

    override func setUpWithError() throws {
        file = FileManager.default.temporaryDirectory.appendingPathComponent("PDFUAClaim-\(UUID().uuidString).pdf")
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: file)
    }

    private func h(_ level: Int, _ text: String = "Heading") -> TaggedBlock { .text(role: "H\(level)", runs: [TaggedRun(text: text)], style: body, lang: nil) }
    private func p(_ text: String) -> TaggedBlock { .text(role: "P", runs: [TaggedRun(text: text)], style: body, lang: nil) }
    private func figure(_ alt: String) -> TaggedBlock { .figure(src: "none", alt: alt, caption: nil, style: body) }

    private func exported(_ document: TaggedDocument) throws -> PDFStructure {
        try XCTUnwrap(TaggedPDF.export(document)).write(to: file)
        return try XCTUnwrap(PDFStructure.read(file))
    }

    private func packet(_ inside: String) -> String {
        """
        <?xpacket begin="\u{FEFF}" id="W5M0MpCehiHzreSzNTczkc9d"?>
        <x:xmpmeta xmlns:x="adobe:ns:meta/">
         <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
          <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/">
        \(inside)
          </rdf:Description>
         </rdf:RDF>
        </x:xmpmeta>
        <?xpacket end="w"?>
        """
    }

    func testTheCatalogHoldsXMPThatNamesTheTitleAndPDFUA1() throws {
        let document = TaggedDocument(title: "Tides & <posts>", lang: "en", blocks: [h(1), p("Low water at six."), h(2), figure("A lamp"), .formula(alt: "x^2", style: body), h(3), h(2), h(1)])
        XCTAssertEqual(document.uaGaps, [])
        let read = try exported(document)
        XCTAssertEqual(read.catalogKeys, ["Lang", "MarkInfo", "Metadata", "Pages", "StructTreeRoot", "Type", "Version", "ViewerPreferences"])
        XCTAssertEqual(read.metadataKeys, ["Length", "Subtype", "Type"], "not compressed, so a tool that scans the file finds the XMP")
        XCTAssertEqual(read.metadataType, "Metadata/XML")
        XCTAssertEqual(read.metadata, packet("""
               <dc:title><rdf:Alt><rdf:li xml:lang="x-default">Tides &amp; &lt;posts&gt;</rdf:li></rdf:Alt></dc:title>
               <pdfuaid:part>1</pdfuaid:part>
            """))
        XCTAssertEqual(read.title, "Tides & <posts>")
    }

    func testANoteWhoseOwnContentBreaksARuleKeepsItsTitleAndIsNotCalledPDFUA() throws {
        let document = TaggedDocument(title: "Lamps", lang: "en", blocks: [h(1), figure(" ")])
        XCTAssertEqual(document.uaGaps, ["1 image has no alt text"])
        let read = try exported(document)
        XCTAssertEqual(read.metadata, packet("""
               <dc:title><rdf:Alt><rdf:li xml:lang="x-default">Lamps</rdf:li></rdf:Alt></dc:title>
            """))
    }

    func testEachGapANotesContentCanLeaveIsNamed() {
        func gaps(_ blocks: [TaggedBlock], title: String = "Lamps") -> [String] { TaggedDocument(title: title, lang: "en", blocks: blocks).uaGaps }
        XCTAssertEqual(gaps([p("No headings at all.")]), [])
        XCTAssertEqual(gaps([h(1), figure(""), figure("A lamp"), figure("\n")]), ["2 images have no alt text"])
        XCTAssertEqual(gaps([.formula(alt: "", style: body)]), ["1 formula has no alt text"])
        XCTAssertEqual(gaps([h(2), h(3)]), ["the first heading is level 2, not 1"])
        XCTAssertEqual(gaps([h(1), h(3), h(5)]), ["a heading skips from level 1 to 3"])
        XCTAssertEqual(gaps([h(1), h(2), h(3), h(1), h(2)]), [], "going back up any number of levels is no skip")
        XCTAssertEqual(gaps([h(1)], title: " "), ["the title is empty"])
        XCTAssertEqual(gaps([h(3), figure(""), .formula(alt: " ", style: body)], title: ""), ["the title is empty", "1 image has no alt text", "1 formula has no alt text", "the first heading is level 3, not 1"])
    }

    func testGapsAreFoundInsideQuotesAndListItemsInTheOrderTheyAreRead() {
        let document = TaggedDocument(title: "Lamps", lang: "en", blocks: [
            h(1),
            .quote(blocks: [h(2), figure("")], style: body),
            .list(ordered: false, items: [TaggedListItem(label: "•", blocks: [p("Lamps"), .list(ordered: true, items: [TaggedListItem(label: "1.", blocks: [h(4)])], style: body)])], style: body),
        ])
        XCTAssertEqual(document.uaGaps, ["1 image has no alt text", "a heading skips from level 2 to 4"])
    }
}
