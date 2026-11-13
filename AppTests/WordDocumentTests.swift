import XCTest
import zlib
@testable import Margin

/// M24.101: a Word file read by Margin itself. Each test builds the file from its parts, as a zip
/// with nothing deflated, so what the reader is given is in the test.
final class WordDocumentTests: XCTestCase {
    private static let spaces = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" xmlns:m=\"http://schemas.openxmlformats.org/officeDocument/2006/math\" xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\""

    /// A zip of `parts` with each one stored, in the order given.
    static func zip(_ parts: [(String, Data)]) -> Data {
        func le(_ value: Int, _ width: Int) -> [UInt8] { (0..<width).map { UInt8((value >> (8 * $0)) & 0xFF) } }
        var out = [UInt8]()
        var directory = [UInt8]()
        for (name, data) in parts {
            let bytes = [UInt8](data)
            let checksum = Int(bytes.withUnsafeBufferPointer { crc32(0, $0.baseAddress, UInt32($0.count)) })
            let common = le(20, 2) + le(0, 2) + le(0, 2) + le(0, 4) + le(checksum, 4) + le(bytes.count, 4) + le(bytes.count, 4) + le(name.utf8.count, 2) + le(0, 2)
            directory += [0x50, 0x4B, 0x01, 0x02] + le(20, 2) + common + le(0, 2) + le(0, 2) + le(0, 2) + le(0, 4) + le(out.count, 4) + Array(name.utf8)
            out += [0x50, 0x4B, 0x03, 0x04] + common + Array(name.utf8) + bytes
        }
        let start = out.count
        out += directory + [0x50, 0x4B, 0x05, 0x06] + le(0, 2) + le(0, 2) + le(parts.count, 2) + le(parts.count, 2) + le(directory.count, 4) + le(start, 4) + le(0, 2)
        return Data(out)
    }

    private func part(_ root: String, _ inner: String) -> Data { Data("<?xml version=\"1.0\" encoding=\"UTF-8\"?><w:\(root) \(Self.spaces)>\(inner)</w:\(root)>".utf8) }

    /// A Word file whose document holds `body`, with other parts by name: their XML goes inside the part's own root element.
    private func word(_ body: String, styles: String? = nil, numbering: String? = nil, links: [String: String] = [:], targets: [String: String] = [:], footnotes: String? = nil, comments: String? = nil, more: [(String, Data)] = []) -> Data {
        var parts: [(String, Data)] = [("word/document.xml", part("document", "<w:body>\(body)</w:body>"))]
        if let styles { parts.append(("word/styles.xml", part("styles", styles))) }
        if let numbering { parts.append(("word/numbering.xml", part("numbering", numbering))) }
        if let footnotes { parts.append(("word/footnotes.xml", part("footnotes", footnotes))) }
        if let comments { parts.append(("word/comments.xml", part("comments", comments))) }
        if !links.isEmpty || !targets.isEmpty {
            let outside = links.sorted { $0.key < $1.key }.map { "<Relationship Id=\"\($0.key)\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink\" Target=\"\($0.value)\" TargetMode=\"External\"/>" }
            let inside = targets.sorted { $0.key < $1.key }.map { "<Relationship Id=\"\($0.key)\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"\($0.value)\"/>" }
            parts.append(("word/_rels/document.xml.rels", Data("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\((outside + inside).joined())</Relationships>".utf8)))
        }
        return Self.zip(parts + more)
    }

    private func p(_ inner: String, _ properties: String = "") -> String { "<w:p>\(properties.isEmpty ? "" : "<w:pPr>\(properties)</w:pPr>")\(inner)</w:p>" }
    private func r(_ text: String, _ properties: String = "") -> String { "<w:r>\(properties.isEmpty ? "" : "<w:rPr>\(properties)</w:rPr>")<w:t xml:space=\"preserve\">\(text)</w:t></w:r>" }

    private func html(_ body: String) throws -> String { try WordDocument.read(word(body)).html }

    func testRunsAreMarkedBoldItalicStruckAndCodeAndTextIsEscaped() throws {
        let body = p(r("Plain ") + r("bold", "<w:b/>") + r(", ") + r("italic", "<w:i/>") + r(", ") + r("struck", "<w:strike/>") + r(", ") + r("code", "<w:rFonts w:ascii=\"Courier New\"/>") + r(" and ") + r("neither", "<w:b w:val=\"0\"/><w:i w:val=\"false\"/>") + r(" &amp; 1 &lt; 2."))
        XCTAssertEqual(try html(body), "<p>Plain <b>bold</b>, <i>italic</i>, <s>struck</s>, <code>code</code> and neither &amp; 1 &lt; 2.</p>\n")
        XCTAssertEqual(try html(p(r("both", "<w:b/><w:i/>")) + p("") + p(r("after"))), "<p><b><i>both</i></b></p>\n<p>after</p>\n")
    }

    func testATabALineBreakAndAPageBreakInARun() throws {
        XCTAssertEqual(try html(p("<w:r><w:t>one</w:t><w:tab/><w:t>two</w:t><w:br/><w:t>three</w:t><w:br w:type=\"page\"/><w:t>four</w:t><w:noBreakHyphen/><w:t>five</w:t></w:r>")), "<p>one\ttwo<br>threefour-five</p>\n")
    }

    func testAHeadingIsAParagraphWhoseStyleIsAHeadingByNameByOutlineLevelOrByWhatItIsBasedOn() throws {
        let styles = """
        <w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/></w:style>
        <w:style w:type="paragraph" w:styleId="H2"><w:name w:val="Heading 2"/></w:style>
        <w:style w:type="paragraph" w:styleId="Kop"><w:name w:val="Kop"/><w:basedOn w:val="H2"/></w:style>
        <w:style w:type="paragraph" w:styleId="Big"><w:name w:val="Big"/><w:pPr><w:outlineLvl w:val="2"/></w:pPr></w:style>
        <w:style w:type="paragraph" w:styleId="T"><w:name w:val="Title"/></w:style>
        <w:style w:type="paragraph" w:styleId="Deep"><w:name w:val="heading 9"/></w:style>
        <w:style w:type="paragraph" w:styleId="Body"><w:name w:val="Body Text"/></w:style>
        """
        let body = ["T", "H1", "H2", "Kop", "Big", "Deep", "Body"].map { p(r($0, $0 == "H1" ? "<w:b/>" : ""), "<w:pStyle w:val=\"\($0)\"/>") }.joined() + p(r("direct"), "<w:outlineLvl w:val=\"0\"/>")
        let read = try WordDocument.read(word(body, styles: styles))
        XCTAssertEqual(read.html, "<h1>T</h1>\n<h1>H1</h1>\n<h2>H2</h2>\n<h2>Kop</h2>\n<h3>Big</h3>\n<h6>Deep</h6>\n<p>Body</p>\n<h1>direct</h1>\n")
        XCTAssertEqual(read.headings, 0)
        // With no styles part, Word's own names for its heading styles are read.
        XCTAssertEqual(try html(p(r("a"), "<w:pStyle w:val=\"Heading3\"/>") + p(r("b"), "<w:pStyle w:val=\"Title\"/>") + p(r("c"), "<w:pStyle w:val=\"Odd\"/>")), "<h3>a</h3>\n<h1>b</h1>\n<p>c</p>\n")
    }

    /// A Word file as macOS's own writer makes one: no styles and no numbering, a heading as larger text, and a list's mark typed between tabs.
    func testWithNoHeadingStyleAHeadingIsWorkedOutFromTextSizeAndATypedListMarkIsRead() throws {
        func sized(_ text: String, _ half: Int, bold: Bool = false) -> String { r(text, "<w:sz w:val=\"\(half)\"/>\(bold ? "<w:b/>" : "")") }
        func marked(_ mark: String, _ text: String) -> String { p("<w:r><w:rPr><w:sz w:val=\"24\"/></w:rPr><w:t xml:space=\"preserve\"></w:t><w:tab/><w:t xml:space=\"preserve\">\(mark)</w:t><w:tab/><w:t xml:space=\"preserve\"></w:t></w:r>" + sized(text, 24)) }
        let body = p(sized("Trip plan", 48, bold: true)) + p(sized("Body text that is by far most of the note, ", 24) + sized("with bold", 24, bold: true) + sized(".", 24)) + p(sized("Packing", 36, bold: true))
            + marked("\u{2022}", "Passports") + marked("\u{25e6}", "Return") + marked("1", "First") + marked("2.", "Second")
            + p(sized("A little larger", 26)) + p(sized("Big ", 48) + sized("and small", 24)) + p(sized("More body text.", 24))
        let read = try WordDocument.read(word(body))
        XCTAssertEqual(read.html, "<h1>Trip plan</h1>\n<p>Body text that is by far most of the note, <b>with bold</b>.</p>\n<h2>Packing</h2>\n<ul>\n<li>Passports</li>\n<li>Return</li>\n</ul>\n<ol>\n<li>First</li>\n<li>Second</li>\n</ol>\n<p>A little larger</p>\n<p>Big and small</p>\n<p>More body text.</p>\n")
        XCTAssertEqual(read.headings, 2)
    }

    func testATextSizeComesFromTheRunThenItsParagraphsStyleThenTheFilesDefault() throws {
        let styles = """
        <w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
        <w:style w:type="paragraph" w:styleId="Big"><w:name w:val="Big"/><w:rPr><w:sz w:val="40"/></w:rPr></w:style>
        <w:style w:type="paragraph" w:styleId="Bigger"><w:name w:val="Bigger"/><w:basedOn w:val="Big"/></w:style>
        <w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/><w:rPr><w:sz w:val="32"/></w:rPr></w:style>
        """
        let body = p(r("By its style"), "<w:pStyle w:val=\"Big\"/>") + p(r("By what its style rests on"), "<w:pStyle w:val=\"Bigger\"/>") + p(r("By its style's name"), "<w:pStyle w:val=\"H1\"/>")
            + p(r("Body text at the file's default size, and most of the note by far.")) + p(r("By its own run", "<w:sz w:val=\"30\"/>")) + p(r("Small print", "<w:sz w:val=\"16\"/>")) + p(r("Only a little larger", "<w:sz w:val=\"24\"/>"))
        let read = try WordDocument.read(word(body, styles: styles))
        // 40 half-points is the largest size worked out and 30 the next. The styled heading keeps the level its style names.
        XCTAssertEqual(read.html, "<h1>By its style</h1>\n<h1>By what its style rests on</h1>\n<h1>By its style's name</h1>\n<p>Body text at the file's default size, and most of the note by far.</p>\n<h2>By its own run</h2>\n<p>Small print</p>\n<p>Only a little larger</p>\n")
        // 24 is under 1.15 times the file's default of 22, and would be over it were the default taken as Word's own 20.
        XCTAssertEqual(read.headings, 3)
        // A file set all in one size has no heading to work out.
        XCTAssertEqual(try WordDocument.read(word(p(r("One")) + p(r("Two")))).headings, 0)
    }

    func testAListItemsDepthAndKindComeFromItsNumbering() throws {
        let numbering = """
        <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
        <w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>
        <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
        <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
        """
        func item(_ text: String, _ level: Int, _ list: Int) -> String { p(r(text), "<w:numPr><w:ilvl w:val=\"\(level)\"/><w:numId w:val=\"\(list)\"/></w:numPr>") }
        let body = item("Passports", 0, 1) + item("Tickets", 0, 1) + item("Return", 1, 1) + item("Bags", 0, 1) + item("First", 0, 2) + item("Second", 0, 2) + item("None", 0, 0) + p(r("After"))
        XCTAssertEqual(try WordDocument.read(word(body, numbering: numbering)).html, "<ul>\n<li>Passports</li>\n<li>Tickets\n<ul>\n<li>Return</li>\n</ul>\n</li>\n<li>Bags</li>\n</ul>\n<ol>\n<li>First</li>\n<li>Second</li>\n</ol>\n<p>None</p>\n<p>After</p>\n")
    }

    func testALinksTargetComesFromItsRelationshipOrItsField() throws {
        let linked = "<w:rStyle w:val=\"Hyperlink\"/><w:u w:val=\"single\"/><w:color w:val=\"0563C1\"/>"
        let body = p("<w:hyperlink r:id=\"rId5\">\(r("The ferry", linked))</w:hyperlink>" + r(" and ") + "<w:hyperlink w:anchor=\"part2\">\(r("part two", linked))</w:hyperlink>" + r(" in red", "<w:color w:val=\"FF0000\"/>"))
            + p("<w:fldSimple w:instr=\" HYPERLINK &quot;https://example.com/simple&quot; \">\(r("simple"))</w:fldSimple>")
            + p("<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText xml:space=\"preserve\"> HYPERLINK \"https://example.com/a?b=1&amp;c=2\" </w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r>\(r("complex", linked))<w:r><w:fldChar w:fldCharType=\"end\"/></w:r>\(r(" after", "<w:u w:val=\"single\"/>"))")
            + p("<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r>\(r("7"))<w:r><w:fldChar w:fldCharType=\"end\"/></w:r>")
        let read = try WordDocument.read(word(body, links: ["rId5": "https://example.com/ferry"]))
        XCTAssertEqual(read.html, "<p><a href=\"https://example.com/ferry\">The ferry</a> and part two in red</p>\n<p><a href=\"https://example.com/simple\">simple</a></p>\n<p><a href=\"https://example.com/a?b=1&amp;c=2\">complex</a> after</p>\n<p>7</p>\n")
        // A link's own underline and color are what a link is, and are not counted. What follows a link is counted as anywhere.
        XCTAssertEqual(read.losses, [ImportLoss(kind: .color, places: 1), ImportLoss(kind: .underline, places: 1)])
    }

    func testATableBecomesRowsAndAMergedCellIsCounted() throws {
        func cell(_ inner: String, _ properties: String = "") -> String { "<w:tc>\(properties.isEmpty ? "" : "<w:tcPr>\(properties)</w:tcPr>")\(inner)</w:tc>" }
        let table = "<w:tbl><w:tr>\(cell(p(r("Day"))))\(cell(p(r("Place"))))</w:tr><w:tr>\(cell(p(r("1"))))\(cell(p(r("Leith")) + p(r("Harbour"))))</w:tr></w:tbl>"
        let plain = try WordDocument.read(word(p(r("Before")) + table + p(r("After"))))
        XCTAssertEqual(plain.html, "<p>Before</p>\n<table>\n<tr><td>Day</td><td>Place</td></tr>\n<tr><td>1</td><td>Leith<br>Harbour</td></tr>\n</table>\n<p>After</p>\n")
        XCTAssertEqual(plain.losses, [])
        let merged = "<w:tbl><w:tr>\(cell(p(r("Wide")), "<w:gridSpan w:val=\"2\"/>"))</w:tr><w:tr>\(cell(p(r("Tall")), "<w:vMerge w:val=\"restart\"/>"))\(cell(p(r("b"))))</w:tr><w:tr>\(cell(p(""), "<w:vMerge/>"))\(cell(p(r("d"))))</w:tr></w:tbl>"
        let read = try WordDocument.read(word(merged))
        XCTAssertEqual(read.html, "<table>\n<tr><td>Wide</td></tr>\n<tr><td>Tall</td><td>b</td></tr>\n<tr><td></td><td>d</td></tr>\n</table>\n")
        XCTAssertEqual(read.losses, [ImportLoss(kind: .mergedCells, places: 2)])
    }

    func testAFootnoteIsMarkedWhereItIsCalledAndItsTextComesAtTheEndNumberedInTheOrderCalled() throws {
        let footnotes = """
        <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
        <w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r>\(r(" The second, in "))\(r("italic", "<w:i/>"))\(r(", "))<w:hyperlink r:id="rId1">\(r("here"))</w:hyperlink>\(r("."))</w:p></w:footnote>
        <w:footnote w:id="3"><w:p>\(r("The first."))</w:p><w:p>\(r("Its second paragraph."))</w:p></w:footnote>
        <w:footnote w:id="9"><w:p>\(r("Never called."))</w:p></w:footnote>
        """
        let body = p(r("One") + "<w:r><w:footnoteReference w:id=\"3\"/></w:r>" + r(" and two") + "<w:r><w:footnoteReference w:id=\"2\"/></w:r>" + r(", one again") + "<w:r><w:footnoteReference w:id=\"3\"/></w:r>" + r(" and none") + "<w:r><w:footnoteReference w:id=\"7\"/></w:r>" + r("."))
        // The notes' part has its own relationships, and the document's rId1 points somewhere else.
        let noteLinks = Data("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Target=\"https://example.com/note\" TargetMode=\"External\"/></Relationships>".utf8)
        let read = try WordDocument.read(word(body, links: ["rId1": "https://example.com/wrong"], footnotes: footnotes, more: [("word/_rels/footnotes.xml.rels", noteLinks)]))
        XCTAssertEqual(read.html, "<p>Onemargin-note:1: and twomargin-note:2:, one againmargin-note:1: and none.</p>\n<p>margin-note-text:1: The first. Its second paragraph.</p>\n<p>margin-note-text:2: The second, in <i>italic</i>, <a href=\"https://example.com/note\">here</a>.</p>\n")
        XCTAssertEqual(WordDocument.footnoted("Onemargin-note:1: and twomargin-note:2:.\n\nmargin-note-text:1: The first.\n\nmargin-note-text:2: The second, in *italic*."), "One[^1] and two[^2].\n\n[^1]: The first.\n\n[^2]: The second, in *italic*.")
        XCTAssertEqual(WordDocument.footnoted("No notes here: 1: 2."), "No notes here: 1: 2.")
    }

    private let png = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==") ?? Data()

    private func picture(_ id: String, alt: String = "") -> String {
        "<w:r><w:drawing><wp:inline><wp:docPr id=\"1\" name=\"Picture 1\"\(alt.isEmpty ? "" : " descr=\"\(alt)\"")/><a:graphic><a:graphicData><pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:blipFill><a:blip r:embed=\"\(id)\"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
    }

    func testAnImageComesFromTheFilesMediaAndWhatIsNoImageMarginKeepsIsCounted() throws {
        let shape = "<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><wps:wsp xmlns:wps=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
        let old = "<w:r><w:pict><v:shape xmlns:v=\"urn:schemas-microsoft-com:vml\"><v:imagedata r:id=\"rId11\"/></v:shape></w:pict></w:r>"
        let body = p(r("See ") + picture("rId7", alt: "A &quot;dot&quot;") + r(" and ") + picture("rId8") + r(" and ") + picture("rId9") + r(" and ") + picture("rId10") + shape + r(" and ") + old + r("."))
            + p("<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>" + r("is an equation"))
        let read = try WordDocument.read(word(body, targets: ["rId7": "media/image1.png", "rId8": "media/image2.JPEG", "rId9": "media/drawing.emf", "rId10": "media/gone.png", "rId11": "/word/media/image1.png"], more: [("word/media/image1.png", png), ("word/media/image2.JPEG", Data("jpeg".utf8)), ("word/media/drawing.emf", Data("emf".utf8))]))
        XCTAssertEqual(read.html, "<p>See <img src=\"margin-import:0\" alt=\"A &quot;dot&quot;\"> and <img src=\"margin-import:1\" alt=\"\"> and  and  and <img src=\"margin-import:2\" alt=\"\">.</p>\n<p>is an equation</p>\n")
        XCTAssertEqual(read.images, [ImportedImage(data: png, mime: "image/png"), ImportedImage(data: Data("jpeg".utf8), mime: "image/jpeg"), ImportedImage(data: png, mime: "image/png")])
        // The EMF drawing, the image whose part is missing, the shape and the equation.
        XCTAssertEqual(read.losses, [ImportLoss(kind: .embedded, places: 4)])
    }

    func testWhatMarkdownCannotHoldIsCountedAndTrackedChangesKeepWhatWasPutInAndDropWhatWasTakenOut() throws {
        let body = p(r("Middle"), "<w:jc w:val=\"center\"/>") + p(r("Left"), "<w:jc w:val=\"left\"/>")
            + p(r("under", "<w:u w:val=\"single\"/>") + r(" not", "<w:u w:val=\"none\"/>") + r(" red", "<w:color w:val=\"FF0000\"/>") + r(" still red", "<w:color w:val=\"FF0000\"/><w:b w:val=\"0\"/>") + r(" then") + r(" auto", "<w:color w:val=\"auto\"/>") + r(" black", "<w:color w:val=\"000000\"/>")
                + r(" marked", "<w:highlight w:val=\"yellow\"/>") + r(" and") + r(" shaded", "<w:shd w:val=\"clear\" w:fill=\"FFFF00\"/>") + r(" then") + r(" white", "<w:shd w:val=\"clear\" w:fill=\"FFFFFF\"/>") + r(" x") + r("2", "<w:vertAlign w:val=\"superscript\"/>") + r(" H") + r("2", "<w:vertAlign w:val=\"subscript\"/>") + r("O"))
            + p(r("Kept ") + "<w:ins w:id=\"1\" w:author=\"A\">\(r("put in"))</w:ins>" + "<w:del w:id=\"2\" w:author=\"A\"><w:r><w:delText>taken out</w:delText></w:r></w:del>" + "<w:moveFrom w:id=\"3\">\(r(" moved away"))</w:moveFrom>" + "<w:moveTo w:id=\"4\">\(r(" moved here"))</w:moveTo>" + r(" end") + "<w:r><w:commentReference w:id=\"0\"/></w:r>")
        let comments = "<w:comment w:id=\"0\"><w:p>\(r("Why?"))</w:p></w:comment><w:comment w:id=\"1\"><w:p>\(r("And this?"))</w:p></w:comment>"
        let more: [(String, Data)] = [("word/header1.xml", part("hdr", p(r("Draft")))), ("word/footer1.xml", part("ftr", p(""))), ("word/footer2.xml", part("ftr", p(r("Page")))) ]
        let read = try WordDocument.read(word(body, comments: comments, more: more))
        XCTAssertEqual(read.html, "<p>Middle</p>\n<p>Left</p>\n<p>under not red still red then auto black marked and shaded then white x2 H2O</p>\n<p>Kept put in moved here end</p>\n")
        // Word splits one red phrase into runs as it likes, so a place is where a property starts.
        XCTAssertEqual(read.losses, [
            ImportLoss(kind: .color, places: 1), ImportLoss(kind: .highlight, places: 2), ImportLoss(kind: .underline, places: 1), ImportLoss(kind: .raised, places: 2), ImportLoss(kind: .alignment, places: 1),
            ImportLoss(kind: .comments, places: 2), ImportLoss(kind: .trackedChanges, places: 4), ImportLoss(kind: .headersFooters, places: 2),
        ])
    }

    func testContentControlsSmartTagsAndAlternateContentAreReadThrough() throws {
        let body = "<w:sdt><w:sdtContent>\(p(r("In a control")))</w:sdtContent></w:sdt>"
            + p("<w:smartTag>\(r("tagged"))</w:smartTag>" + "<w:sdt><w:sdtContent>\(r(" inline"))</w:sdtContent></w:sdt>" + "<mc:AlternateContent><mc:Choice Requires=\"wps\">\(r(" chosen"))</mc:Choice><mc:Fallback>\(r(" fallback"))</mc:Fallback></mc:AlternateContent>")
        XCTAssertEqual(try html(body), "<p>In a control</p>\n<p>tagged inline chosen</p>\n")
    }

    func testLinesAllInAFixedWidthFontAreOneCodeBlock() throws {
        let mono = "<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\"/>"
        XCTAssertEqual(try html(p(r("Run it:")) + p(r("let a = 1 &lt; 2", mono)) + p(r("  let b = 2", mono)) + p(r("Done"))), "<p>Run it:</p>\n<pre>let a = 1 &lt; 2\n  let b = 2</pre>\n<p>Done</p>\n")
    }

    func testWhatIsNoWordFileIsRefused() {
        let noDocument = Self.zip([("word/styles.xml", part("styles", ""))])
        let noBody = Self.zip([("word/document.xml", Data("<w:document \(Self.spaces)><w:p/></w:document>".utf8))])
        let notXML = Self.zip([("word/document.xml", Data("PK not xml".utf8))])
        for data in [noDocument, noBody, notXML] {
            XCTAssertThrowsError(try WordDocument.read(data)) { XCTAssertEqual($0.localizedDescription, "This is not a Word file Margin can read.") }
        }
        XCTAssertThrowsError(try WordDocument.read(Data("not a zip".utf8))) { XCTAssertEqual($0.localizedDescription, "This file is not a zip Margin can read.") }
    }
}
