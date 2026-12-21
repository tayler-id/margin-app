import XCTest
@testable import Margin

/// M24.10: the callout an imported note opens with.
final class ImportReportTests: XCTestCase {
    func testALinkClimbsOutOfTheNotesFolderAndEncodesWhatALinkCannotHold() {
        XCTAssertEqual(ImportReport.link(fromFolder: "", to: "attachments/Trip plan.rtf"), "attachments/Trip%20plan.rtf")
        XCTAssertEqual(ImportReport.link(fromFolder: "Journal", to: "attachments/x.rtf"), "../attachments/x.rtf")
        XCTAssertEqual(ImportReport.link(fromFolder: "A/B", to: "attachments/x.rtf"), "../../attachments/x.rtf")
        XCTAssertEqual(ImportReport.link(fromFolder: "attachments/sub", to: "attachments/x.rtf"), "../x.rtf")
        XCTAssertEqual(ImportReport.link(fromFolder: "", to: "attachments/(1) <50%>.rtf"), "attachments/%281%29%20%3C50%25%3E.rtf")
    }

    func testTheCalloutNamesTheFileCountsWhatWasNotKeptAndLinksTheOriginal() {
        let document = ImportedDocument(reader: .macOS, body: "", losses: [
            ImportLoss(kind: .color, places: 2), ImportLoss(kind: .highlight, places: 1), ImportLoss(kind: .underline, places: 1), ImportLoss(kind: .raised, places: 3),
            ImportLoss(kind: .alignment, places: 1), ImportLoss(kind: .mergedCells, places: 1), ImportLoss(kind: .embedded, places: 2),
        ], headings: 3)
        XCTAssertEqual(ImportReport.callout(file: "Trip plan.rtf", original: "attachments/Trip%20plan.rtf", document: document, pageLosses: []), """
        > [!note] Imported from Trip plan.rtf
        > Not kept: fonts, sizes and layout, text color in 2 places, highlight in 1 place, underline in 1 place, raised or lowered text in 3 places, the alignment of 1 paragraph, 1 merged table cell, 2 embedded items.
        > 3 headings were worked out from text size.
        > The original is [Trip plan.rtf](attachments/Trip%20plan.rtf).
        """)
    }

    func testWhatThePageCountedIsAddedToWhatTheReaderCounted() {
        let document = ImportedDocument(reader: .html, body: "", losses: [ImportLoss(kind: .underline, places: 1)])
        let page = [ImportLoss(kind: .underline, places: 2), ImportLoss(kind: .color, places: 1), ImportLoss(kind: .images, places: 1), ImportLoss(kind: .alignment, places: 2), ImportLoss(kind: .mergedCells, places: 2), ImportLoss(kind: .embedded, places: 1)]
        XCTAssertEqual(ImportReport.callout(file: "Page.html", original: "../attachments/Page.html", document: document, pageLosses: page), """
        > [!note] Imported from Page.html
        > Not kept: fonts, sizes and layout, text color in 1 place, underline in 3 places, the alignment of 2 paragraphs, 2 merged table cells, 1 embedded item, 1 image left where the file had it.
        > The original is [Page.html](../attachments/Page.html).
        """)
    }

    func testWithNothingCountedOnlyTheFixedLossesAreNamedAndOneHeadingIsSaidAsOne() {
        XCTAssertEqual(ImportReport.callout(file: "a.odt", original: "attachments/a.odt", document: ImportedDocument(reader: .macOS, body: "", headings: 1), pageLosses: [ImportLoss(kind: .images, places: 2)]), """
        > [!note] Imported from a.odt
        > Not kept: fonts, sizes and layout, 2 images left where the file had them.
        > 1 heading was worked out from text size.
        > The original is [a.odt](attachments/a.odt).
        """)
    }

    func testAWordFilesCalloutSaysWhatMacOSDoesNotPassOn() {
        for name in ["Plan.docx", "Plan.DOC"] {
            XCTAssertEqual(ImportReport.callout(file: name, original: "attachments/\(name)", document: ImportedDocument(reader: .macOS, body: ""), pageLosses: []), """
            > [!note] Imported from \(name)
            > Not kept: fonts, sizes and layout.
            > macOS read this Word file for Margin. It passes on no link targets and no heading styles.
            > The original is [\(name)](attachments/\(name)).
            """)
        }
    }

    func testAWordFileMarginReadItselfHasNoSuchLineAndItsOwnCountsAreNamed() {
        let document = ImportedDocument(reader: .word, body: "", losses: [ImportLoss(kind: .embedded, places: 1), ImportLoss(kind: .comments, places: 1), ImportLoss(kind: .trackedChanges, places: 3), ImportLoss(kind: .headersFooters, places: 2)])
        XCTAssertEqual(ImportReport.callout(file: "Plan.docx", original: "attachments/Plan.docx", document: document, pageLosses: []), """
        > [!note] Imported from Plan.docx
        > Not kept: fonts, sizes and layout, 1 embedded item, 1 comment, 3 tracked changes, with what was taken out left out, 2 page headers and footers.
        > The original is [Plan.docx](attachments/Plan.docx).
        """)
        let one = ImportedDocument(reader: .word, body: "", losses: [ImportLoss(kind: .comments, places: 2), ImportLoss(kind: .trackedChanges, places: 1), ImportLoss(kind: .headersFooters, places: 1)])
        XCTAssertEqual(ImportReport.callout(file: "a.docx", original: "attachments/a.docx", document: one, pageLosses: []).components(separatedBy: "\n")[1], "> Not kept: fonts, sizes and layout, 2 comments, 1 tracked change, with what was taken out left out, 1 page header or footer.")
    }

    func testAFileNameCannotBreakOutOfTheCalloutOrItsLink() {
        XCTAssertEqual(ImportReport.callout(file: "a [b] c.rtf", original: "attachments/a%20[b]%20c.rtf", document: ImportedDocument(reader: .macOS, body: ""), pageLosses: []), """
        > [!note] Imported from a \\[b\\] c.rtf
        > Not kept: fonts, sizes and layout.
        > The original is [a \\[b\\] c.rtf](attachments/a%20[b]%20c.rtf).
        """)
        XCTAssertEqual(ImportReport.callout(file: "two\nlines.rtf", original: "attachments/two%0Alines.rtf", document: ImportedDocument(reader: .macOS, body: ""), pageLosses: []).components(separatedBy: "\n").first, "> [!note] Imported from two lines.rtf")
    }
}
