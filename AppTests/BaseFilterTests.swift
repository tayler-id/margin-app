import XCTest
@testable import Margin

final class BaseFilterTests: XCTestCase {
    private static let zone = TimeZone(identifier: "America/New_York")!

    private static func day(_ text: String, hour: Int = 9) -> Date {
        var parts = DateComponents()
        let numbers = text.split(separator: "-").compactMap { Int($0) }
        (parts.year, parts.month, parts.day, parts.hour) = (numbers[0], numbers[1], numbers[2], hour)
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return calendar.date(from: parts)!
    }

    private static let notes = [
        BaseNote(name: "Plan", folder: "Projects", modified: day("2026-11-01"), properties: NoteProperties(properties: ["status": .text("draft"), "priority": .number(2), "due": .date("2026-11-10"), "done": .bool(false), "authors": .list([.text("Ann"), .text("Bo")]), "title": .text("Launch Plan"), "started": .text("2026-11-03T08:00:00")], tags: ["work", "project/alpha"])),
        BaseNote(name: "Groceries", folder: "", modified: day("2026-10-01"), properties: NoteProperties(properties: ["status": .text("done"), "priority": .number(1)], tags: ["home"])),
        BaseNote(name: "Draft", folder: "Projects/Old", modified: day("2026-11-07"), properties: NoteProperties(properties: ["status": .text("draft")], tags: ["Urgent"])),
        BaseNote(name: "Projects notes", folder: "ProjectsArchive", modified: day("2026-09-01"), properties: NoteProperties(properties: [:], tags: ["projects"])),
    ]

    private func names(_ filter: BaseFilter?) -> BaseMatch {
        BaseEvaluator.evaluate(filter, over: Self.notes, today: "2026-11-07", timeZone: Self.zone)
    }

    private func check(_ test: String, _ expected: [String], file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(names(.test(test)), BaseMatch(notes: expected), test, file: file, line: line)
    }

    func testNoFilterHoldsEveryNote() {
        XCTAssertEqual(names(nil), BaseMatch(notes: ["Plan", "Groceries", "Draft", "Projects notes"]))
    }

    func testHasTagMatchesAnyTagItNamesWhateverTheCaseAndTheTagsInsideIt() {
        check(#"file.hasTag("work")"#, ["Plan"])
        check(#"file.hasTag("project")"#, ["Plan"])
        check(#"file.hasTag("HOME")"#, ["Groceries"])
        check(#"file.hasTag("work", "home")"#, ["Plan", "Groceries"])
        check(#"file.hasTag("proj")"#, [])
        check(#"file.hasTag("urgent")"#, ["Draft"])
    }

    func testInFolderMatchesTheFolderAndTheFoldersInsideIt() {
        check(#"file.inFolder("Projects")"#, ["Plan", "Draft"])
        check(#"file.inFolder("Projects/Old")"#, ["Draft"])
        check(#"file.inFolder("")"#, ["Plan", "Groceries", "Draft", "Projects notes"])
    }

    func testComparisonsReadEachTypeAndAMissingValueComparesFalse() {
        check(#"status == "draft""#, ["Plan", "Draft"])
        check(#"status != "draft""#, ["Groceries", "Projects notes"])
        check("priority > 1", ["Plan"])
        check("priority <= 1", ["Groceries"])
        check("priority >= 1", ["Plan", "Groceries"])
        check("done == false", ["Plan"])
        check(#"note.status == "done""#, ["Groceries"])
        check(#"note["status"] == "done""#, ["Groceries"])
        check(#"title < "M""#, ["Plan"])
    }

    func testDatesCompareWithTodayAndWithDateText() {
        check("due > today()", ["Plan"])
        check(#"due < "2026-11-07""#, [])
        check(#"file.mtime > "2026-10-15""#, ["Plan", "Draft"])
        check("file.mtime < today()", ["Plan", "Groceries", "Projects notes"])
        // A date with a time is text after M28.2, and still compares with a day.
        check(#"started > "2026-11-01""#, ["Plan"])
    }

    /// A change late on the 6th in New York is on the 7th in UTC, so this holds only in the Mac's own zone.
    func testTheLastChangeReadsInThisMacsTimeZone() {
        let late = BaseNote(name: "Late", folder: "", modified: Self.day("2026-11-06", hour: 22), properties: NoteProperties())
        XCTAssertEqual(BaseEvaluator.evaluate(.test("file.mtime < today()"), over: [late], today: "2026-11-07", timeZone: Self.zone), BaseMatch(notes: ["Late"]))
    }

    func testTheFileFieldsReadTheNote() {
        check(#"file.name == "Plan""#, ["Plan"])
        check(#"file.folder == """#, ["Groceries"])
        check(#"file.tags.contains("home")"#, ["Groceries"])
        check(#"authors.contains("Ann")"#, ["Plan"])
        check(#"title.contains("plan")"#, ["Plan"])
    }

    func testListsCombineAsAndOrAndNone() {
        XCTAssertEqual(names(.and([.test(#"file.hasTag("work")"#), .test(#"status == "draft""#)])), BaseMatch(notes: ["Plan"]))
        XCTAssertEqual(names(.or([.test(#"file.hasTag("home")"#), .test(#"file.inFolder("Projects/Old")"#)])), BaseMatch(notes: ["Groceries", "Draft"]))
        XCTAssertEqual(names(.not([.test(#"status == "draft""#), .test(#"file.hasTag("home")"#)])), BaseMatch(notes: ["Projects notes"]))
    }

    func testATestCanJoinTestsWithAndOrAndNot() {
        check(#"status == "draft" && priority > 1"#, ["Plan"])
        check(#"status == "done" || file.inFolder("Projects/Old")"#, ["Groceries", "Draft"])
        check(#"!file.hasTag("work") && (status == "draft" || priority == 1)"#, ["Groceries", "Draft"])
        // A missing value reads as false, so only the note with no status is left.
        check("!status", ["Projects notes"])
    }

    func testATestMarginCannotReadHoldsNoNotesAndSaysWhich() {
        XCTAssertEqual(names(.test(#"now() > "2026-01-01""#)), BaseMatch(unreadable: [#"now() > "2026-01-01""#]))
        XCTAssertEqual(names(.and([.test(#"file.hasTag("work")"#), .test("file.links.length > 2")])), BaseMatch(unreadable: ["file.links.length > 2"]))
        XCTAssertEqual(names(.test(#"status == "draft"#)), BaseMatch(unreadable: [#"status == "draft"#]))
        XCTAssertEqual(names(.test("priority >")), BaseMatch(unreadable: ["priority >"]))
        XCTAssertEqual(names(.test(#"status "draft""#)), BaseMatch(unreadable: [#"status "draft""#]))
        XCTAssertEqual(names(.test("file.size > 100")), BaseMatch(unreadable: ["file.size > 100"]))
    }
}
