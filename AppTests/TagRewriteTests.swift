import XCTest
@testable import Margin

/// Renaming a tag in one note (M28.9): wherever the index reads it as a tag, and nowhere else.
final class TagRewriteTests: XCTestCase {
    func testTheFrontMatterListKeepsItsStyle() {
        XCTAssertEqual(TagRewrite.rename("---\ntags: [work, home]\n---\nBody\n", from: "work", to: "job"), "---\ntags: [job, home]\n---\nBody\n")
        XCTAssertEqual(TagRewrite.rename("---\ntags:\n  - work\n  - home\n---\n", from: "work", to: "job"), "---\ntags:\n  - job\n  - home\n---\n")
    }

    func testAOneLineTagsValueBecomesAList() {
        XCTAssertEqual(TagRewrite.rename("---\ntags: work home\n---\n", from: "work", to: "job"), "---\ntags: [job, home]\n---\n")
    }

    func testTextTagsChange_withTheTagsUnderIt_andTheirCaseFolded() {
        XCTAssertEqual(TagRewrite.rename("Plan #work, #work/launch and #Work.\n", from: "work", to: "job"), "Plan #job, #job/launch and #job.\n")
    }

    func testCodeAndOtherTagsStayAsTheyAre() {
        let text = "#workshop and #work-items, `see #work` in code\n```\n#work in a fence\n```\n#work\n"
        XCTAssertEqual(TagRewrite.rename(text, from: "work", to: "job"), "#workshop and #work-items, `see #work` in code\n```\n#work in a fence\n```\n#job\n")
    }

    func testANoteWithoutTheTagChangesNothing() {
        XCTAssertNil(TagRewrite.rename("---\ntags: [home]\n---\n#workshop\n", from: "work", to: "job"))
    }

    func testBothPlacesChangeTogether_andCRLFStays() {
        XCTAssertEqual(TagRewrite.rename("---\r\ntags: [work]\r\n---\r\nA #work note\r\n", from: "work", to: "job"), "---\r\ntags: [job]\r\n---\r\nA #job note\r\n")
    }

    /// Folding can change a name's length, as ß folds to ss, so the part under the tag is found by folding, not by count.
    func testATagUnderOneWhoseNameFoldsLongerKeepsItsOwnPart() {
        XCTAssertEqual(TagRewrite.rename("#Straße/plan\n", from: "strasse", to: "road"), "#road/plan\n")
    }

    func testTextOutsideASCIIBeforeATagKeepsTheTagInPlace() {
        XCTAssertEqual(TagRewrite.rename("Café 😀 #work\n", from: "work", to: "job"), "Café 😀 #job\n")
    }
}
