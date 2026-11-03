import XCTest
@testable import Margin

final class NoteNameTests: XCTestCase {
    func testCharactersMacOSForbidsBecomeDashes() {
        XCTAssertEqual(NoteName.clean("Q3: plans/ideas"), "Q3- plans-ideas")
    }

    func testLineBreaksAndTabsBecomeSpacesAndTheEdgesAreTrimmed() {
        XCTAssertEqual(NoteName.clean("  two\nlines\tand a tab \n"), "two lines and a tab")
    }

    func testLeadingDotsGoSoTheNoteIsNotHidden() {
        XCTAssertEqual(NoteName.clean(" ..plan"), "plan")
    }

    func testABlankTitleIsUntitled() {
        XCTAssertEqual(NoteName.clean(" \n "), "Untitled")
        XCTAssertEqual(NoteName.clean("..."), "Untitled")
    }

    func testADecomposedTitleIsComposed() {
        XCTAssertEqual(Array(NoteName.clean("Cafe\u{301}").unicodeScalars), Array("Caf\u{E9}".unicodeScalars))
    }

    func testALongTitleIsCutToLeaveRoomForANumberAndTheExtension() {
        XCTAssertEqual(NoteName.clean(String(repeating: "é", count: 200)), String(repeating: "é", count: 123))
    }
}
