import XCTest
@testable import Margin

@MainActor
final class HeadingRenameSheetTests: XCTestCase {
    func testTheSheetCountsTheLinksBeforeAnythingChanges() {
        XCTAssertEqual(HeadingRenameSheet.text(AppModel.HeadingQuestion(heading: "Goals", links: 3, notes: 2)), HeadingRenameSheet.Text(
            message: "Rename Heading",
            detail: "3 links in 2 notes point to \"Goals\".",
            buttons: ["Rename and Update Links", "Rename Only", "Cancel"]
        ))
        XCTAssertEqual(HeadingRenameSheet.text(AppModel.HeadingQuestion(heading: "Goals", links: 1, notes: 1)).detail, "1 link in 1 note points to \"Goals\".")
    }

    func testAHeadingNoLinkNamesOnlyRenames() {
        XCTAssertEqual(HeadingRenameSheet.text(AppModel.HeadingQuestion(heading: "Goals", links: 0, notes: 0)), HeadingRenameSheet.Text(
            message: "Rename Heading",
            detail: "No links point to \"Goals\".",
            buttons: ["Rename", "Cancel"]
        ))
    }
}
