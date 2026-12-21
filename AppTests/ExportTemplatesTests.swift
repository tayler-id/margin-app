import XCTest
@testable import Margin

/// M24.332: the templates a notes folder offers, the CSS each adds, and the margin it sets.
@MainActor
final class ExportTemplatesTests: XCTestCase {
    private var folder: URL!

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("ExportTemplatesTests-\(UUID().uuidString)")
        let templates = folder.appendingPathComponent(".margin/export")
        try FileManager.default.createDirectory(at: templates, withIntermediateDirectories: true)
        try Data("@page { margin: 1in }\n.preview { color: #222 }\n".utf8).write(to: templates.appendingPathComponent("Letter.css"))
        try Data(".preview { color: red }\n".utf8).write(to: templates.appendingPathComponent("Serif.css"))
        try Data("not a template\n".utf8).write(to: templates.appendingPathComponent("notes.txt"))
        try Data("h1 { margin: 0 }\n".utf8).write(to: templates.appendingPathComponent("Annual report.css"))
        try FileManager.default.createDirectory(at: templates.appendingPathComponent("drafts"), withIntermediateDirectories: true)
        try Data("body { color: blue }\n".utf8).write(to: folder.appendingPathComponent(".margin/Outside.css"))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    func testStandardAndSerifComeFirstThenTheFoldersTemplatesByName() {
        XCTAssertEqual(ExportTemplates.names(in: folder), ["Standard", "Serif", "Annual report", "Letter"])
        XCTAssertEqual(ExportTemplates.names(in: nil), ["Standard", "Serif"])
        XCTAssertEqual(ExportTemplates.names(in: folder.appendingPathComponent("missing")), ["Standard", "Serif"])
    }

    func testEachNameGivesItsCSSAndStandardOrAnUnknownNameGivesNone() {
        XCTAssertEqual(ExportTemplates.css(named: "Standard", in: folder), "")
        XCTAssertEqual(ExportTemplates.css(named: "Serif", in: folder), ExportTemplates.serif, "the built-in Serif, not a file of that name")
        XCTAssertEqual(ExportTemplates.css(named: "Letter", in: folder), "@page { margin: 1in }\n.preview { color: #222 }\n")
        XCTAssertEqual(ExportTemplates.css(named: "Nope", in: folder), "")
        XCTAssertEqual(ExportTemplates.css(named: "../export/Letter", in: folder), "", "a name is one file in the templates folder")
        XCTAssertEqual(ExportTemplates.css(named: "drafts/../../Outside", in: folder), "", "a name never reaches a file outside the templates folder")
    }

    func testThePageMarginIsReadInEachUnitAndHeldToItsRange() {
        XCTAssertEqual(ExportTemplates.margin(of: "@page { margin: 54pt }"), 54)
        XCTAssertEqual(ExportTemplates.margin(of: "@page{margin:1in}"), 72)
        XCTAssertEqual(ExportTemplates.margin(of: "@page { size: letter; margin: 25.4mm; }"), 72, accuracy: 0.001)
        XCTAssertEqual(ExportTemplates.margin(of: "@page { margin: 2.54cm }"), 72, accuracy: 0.001)
        XCTAssertEqual(ExportTemplates.margin(of: "@page { margin: 96px }"), 72)
        XCTAssertEqual(ExportTemplates.margin(of: "@page { margin: 10pt }"), 36)
        XCTAssertEqual(ExportTemplates.margin(of: "@page { margin: 3in }"), 108)
        XCTAssertEqual(ExportTemplates.margin(of: "p { margin: 90pt }"), 36, "a margin outside @page is the text's own")
        XCTAssertEqual(ExportTemplates.margin(of: ""), 36)
        XCTAssertEqual(ExportTemplates.margin(of: ExportTemplates.serif), 54)
    }

    func testTheDocumentCarriesTheTemplateAfterItsOwnStylesAndAPolicy() {
        let html = "<!doctype html><html><head><title>T</title><style>p { color: black }</style></head><body></body></html>"
        let styled = HTMLDocument.templated(html, css: "p { color: #222 }</STYLE><script>alert(1)</script>")
        XCTAssertEqual(styled, "<!doctype html><html><head><title>T</title><style>p { color: black }</style><meta http-equiv=\"Content-Security-Policy\" content=\"style-src 'unsafe-inline'; font-src data:\"><style data-template>p { color: #222 }><script>alert(1)</script></style></head><body></body></html>")
        XCTAssertEqual(HTMLDocument.templated(html, css: ""), html, "Standard leaves the document as it was")
    }
}
