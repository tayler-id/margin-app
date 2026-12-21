import XCTest
@testable import Margin

/// M24.181: the words of the sheet that asks before a note merges into another.
@MainActor
final class MergeNoteSheetTests: XCTestCase {
    private func question(_ counts: [(String, Int)]) -> AppModel.MergeQuestion {
        AppModel.MergeQuestion(source: "Harbour", target: "Plan", notes: counts.map { AppModel.LinkCount(title: $0.0, count: $0.1) })
    }

    func testWithNoLinkTheSheetSaysSo() {
        XCTAssertEqual(MergeNoteSheet.text(question([])), MergeNoteSheet.Text(
            message: "Merge Harbour into Plan",
            detail: "Harbour's text goes at the end of Plan, and Harbour moves to the Trash. No links point at Harbour.",
            buttons: ["Merge", "Cancel"]))
    }

    func testTheSheetCountsTheLinksAndListsEachNote() {
        XCTAssertEqual(MergeNoteSheet.text(question([("Draft", 1)])).detail, "Harbour's text goes at the end of Plan, and Harbour moves to the Trash. 1 link in 1 note points at Harbour and will point at Plan: Draft 1.")
        XCTAssertEqual(MergeNoteSheet.text(question([("Draft", 3), ("Plan", 1)])).detail, "Harbour's text goes at the end of Plan, and Harbour moves to the Trash. 4 links in 2 notes point at Harbour and will point at Plan: Draft 3, Plan 1.")
    }

    func testFiveNotesAreListedAndTheRestCounted() {
        let seven = (1...7).map { ("Note \($0)", 1) }
        XCTAssertEqual(MergeNoteSheet.text(question(seven)).detail, "Harbour's text goes at the end of Plan, and Harbour moves to the Trash. 7 links in 7 notes point at Harbour and will point at Plan: Note 1 1, Note 2 1, Note 3 1, Note 4 1, Note 5 1, and 2 more notes.")
        XCTAssertEqual(MergeNoteSheet.text(question(Array(seven.prefix(6)))).detail, "Harbour's text goes at the end of Plan, and Harbour moves to the Trash. 6 links in 6 notes point at Harbour and will point at Plan: Note 1 1, Note 2 1, Note 3 1, Note 4 1, Note 5 1, and 1 more note.")
    }

    func testMergeIsTheFirstButtonAndAnythingElseCancels() {
        XCTAssertEqual([NSApplication.ModalResponse.alertFirstButtonReturn, .alertSecondButtonReturn, .abort].map(MergeNoteSheet.answer), [true, false, false])
    }
}
