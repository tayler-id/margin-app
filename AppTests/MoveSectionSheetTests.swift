import XCTest
@testable import Margin

/// M24.18: the words of the sheet that asks before a section moves to its own note.
@MainActor
final class MoveSectionSheetTests: XCTestCase {
    private func question(_ counts: [(String, Int)]) -> AppModel.SectionMoveQuestion {
        AppModel.SectionMoveQuestion(heading: "Sizes", note: "Sizes.md", notes: counts.map { AppModel.LinkCount(title: $0.0, count: $0.1) })
    }

    func testWithNoLinkTheSheetSaysSoAndOffersMove() {
        XCTAssertEqual(MoveSectionSheet.text(question([])), MoveSectionSheet.Text(
            message: "Move Section to New Note",
            detail: "\"Sizes\" and what is under it move to Sizes.md. No links point into it.",
            buttons: ["Move", "Cancel"]))
    }

    func testTheSheetCountsTheLinksAndListsEachNote() {
        XCTAssertEqual(MoveSectionSheet.text(question([("Plan", 1)])).detail, "\"Sizes\" and what is under it move to Sizes.md. 1 link in 1 note points into it: Plan 1.")
        XCTAssertEqual(MoveSectionSheet.text(question([("Draft", 2), ("Plan", 2), ("Harbour", 1)])), MoveSectionSheet.Text(
            message: "Move Section to New Note",
            detail: "\"Sizes\" and what is under it move to Sizes.md. 5 links in 3 notes point into it: Draft 2, Plan 2, Harbour 1.",
            buttons: ["Move and Update Links", "Move Only", "Cancel"]))
    }

    func testEachButtonMeansWhatItSays() {
        let linked = question([("Plan", 1)])
        XCTAssertEqual([NSApplication.ModalResponse.alertFirstButtonReturn, .alertSecondButtonReturn, .alertThirdButtonReturn].map { MoveSectionSheet.answer($0, to: linked) }, [.moveAndUpdate, .moveOnly, nil])
        XCTAssertEqual([NSApplication.ModalResponse.alertFirstButtonReturn, .alertSecondButtonReturn].map { MoveSectionSheet.answer($0, to: question([])) }, [.moveOnly, nil])
    }

    func testFiveNotesAreListedAndTheRestCounted() {
        let seven = (1...7).map { ("Note \($0)", 1) }
        XCTAssertEqual(MoveSectionSheet.text(question(seven)).detail, "\"Sizes\" and what is under it move to Sizes.md. 7 links in 7 notes point into it: Note 1 1, Note 2 1, Note 3 1, Note 4 1, Note 5 1, and 2 more notes.")
        XCTAssertEqual(MoveSectionSheet.text(question(Array(seven.prefix(6)))).detail, "\"Sizes\" and what is under it move to Sizes.md. 6 links in 6 notes point into it: Note 1 1, Note 2 1, Note 3 1, Note 4 1, Note 5 1, and 1 more note.")
    }
}
