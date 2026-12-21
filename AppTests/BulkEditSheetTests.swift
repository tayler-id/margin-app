import XCTest
@testable import Margin

/// The words of the sheet that renames or sets across notes (M28.9). It counts first, as M3.6's link offer does.
@MainActor
final class BulkEditSheetTests: XCTestCase {
    private let one = [NoteID(relativePath: "A.md")]
    private let two = [NoteID(relativePath: "A.md"), NoteID(relativePath: "B.md")]

    func testEachSheetNamesItsFieldsAndItsButton() {
        XCTAssertEqual(BulkEditSheet.text(.renameTag), BulkEditSheet.Text(title: "Rename Tag", first: "Tag", second: "New name", action: "Rename"))
        XCTAssertEqual(BulkEditSheet.text(.renameProperty), BulkEditSheet.Text(title: "Rename Property", first: "Property", second: "New name", action: "Rename"))
        XCTAssertEqual(BulkEditSheet.text(.setProperty), BulkEditSheet.Text(title: "Set Property on Listed Notes", first: "Property", second: "Value", action: "Set"))
    }

    func testTheFieldsMakeTheChange_withSpaceAndAHashTrimmed() {
        XCTAssertEqual(BulkEditSheet.change(.renameTag, first: " #work ", second: "#job", listed: two), .renameTag(from: "work", to: "job"))
        XCTAssertEqual(BulkEditSheet.change(.renameProperty, first: "status ", second: " state", listed: two), .renameProperty(from: "status", to: "state"))
        XCTAssertEqual(BulkEditSheet.change(.setProperty, first: "priority", second: "2", listed: two), .setProperty(key: "priority", value: .number(2), notes: two))
    }

    func testAValueReadsAsANumberOrADayByItsShape_asTheSheetOnThePageReadsIt() {
        XCTAssertEqual(BulkEditSheet.typed("2"), .number(2))
        XCTAssertEqual(BulkEditSheet.typed("-1.5"), .number(-1.5))
        XCTAssertEqual(BulkEditSheet.typed("2026-12-01"), .date("2026-12-01"))
        XCTAssertEqual(BulkEditSheet.typed("in review"), .text("in review"))
        XCTAssertEqual(BulkEditSheet.typed("1e3"), .text("1e3"))
    }

    func testTheCountComesBeforeAnythingChanges() {
        XCTAssertEqual(BulkEditSheet.countLine(.renameTag(from: "work", to: "job"), count: 0), "No note has #work.")
        XCTAssertEqual(BulkEditSheet.countLine(.renameTag(from: "work", to: "job"), count: 1), "1 note has #work.")
        XCTAssertEqual(BulkEditSheet.countLine(.renameTag(from: "work", to: "job"), count: 12), "12 notes have #work.")
        XCTAssertEqual(BulkEditSheet.countLine(.renameTag(from: "", to: "job"), count: 0), "Name the tag to rename.")
        XCTAssertEqual(BulkEditSheet.countLine(.renameProperty(from: "status", to: "state"), count: 3), "3 notes have status.")
        XCTAssertEqual(BulkEditSheet.countLine(.renameProperty(from: "", to: "state"), count: 0), "Name the property to rename.")
        XCTAssertEqual(BulkEditSheet.countLine(.setProperty(key: "priority", value: .number(2), notes: one), count: 1), "Sets priority in the 1 listed note.")
        XCTAssertEqual(BulkEditSheet.countLine(.setProperty(key: "priority", value: .number(2), notes: two), count: 2), "Sets priority in the 2 listed notes.")
        XCTAssertEqual(BulkEditSheet.countLine(.setProperty(key: "priority", value: .number(2), notes: []), count: 0), "The list shows no notes to set.")
    }

    func testTheResultSaysWhatChangedAndWhatWasLeft() {
        let held = [AcrossHeld(id: NoteID(relativePath: "C.md"), reason: "C.md changed on disk, so Margin left it alone.")]
        XCTAssertEqual(BulkEditSheet.doneLine(.renameTag(from: "work", to: "job"), AcrossResult(applied: two, held: [])), "Renamed #work to #job in 2 notes.")
        XCTAssertEqual(BulkEditSheet.doneLine(.renameProperty(from: "status", to: "state"), AcrossResult(applied: one, held: held)), "Renamed status to state in 1 note. C.md changed on disk, so Margin left it alone.")
        XCTAssertEqual(BulkEditSheet.doneLine(.setProperty(key: "priority", value: .number(2), notes: two), AcrossResult(applied: two, held: held + held)), "Set priority in 2 notes. Margin left 2 notes alone.")
        XCTAssertEqual(BulkEditSheet.doneLine(.renameTag(from: "work", to: "job"), AcrossResult(applied: [], held: [])), "No note changed.")
    }
}
