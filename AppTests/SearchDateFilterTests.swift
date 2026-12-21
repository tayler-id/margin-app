import Foundation
import XCTest
@testable import Margin

/// M24.21: `modified:` and `created:` filter the search field by date.
final class SearchDateFilterTests: XCTestCase {
    private let toronto: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Toronto")!
        return calendar
    }()

    private func day(_ year: Int, _ month: Int, _ date: Int, hour: Int = 0, in calendar: Calendar? = nil) -> Date {
        (calendar ?? toronto).date(from: DateComponents(year: year, month: month, day: date, hour: hour))!
    }

    private var now: Date { day(2026, 11, 13, hour: 15) }

    private func filters(_ raw: String, keys: Set<String> = []) -> [Query.Filter] {
        Query(raw, keys: keys, now: now, calendar: toronto).filters
    }

    func testEachFormOfDateReadsAsTheDaysItCovers() {
        XCTAssertEqual(filters("modified:2026-11-13"), [.date(.modified, from: day(2026, 11, 13), to: day(2026, 11, 14))])
        XCTAssertEqual(filters("created:2026-11"), [.date(.created, from: day(2026, 11, 1), to: day(2026, 12, 1))])
        XCTAssertEqual(filters("modified:2026"), [.date(.modified, from: day(2026, 1, 1), to: day(2027, 1, 1))])
        XCTAssertEqual(filters("modified:today"), [.date(.modified, from: day(2026, 11, 13), to: day(2026, 11, 14))])
        XCTAssertEqual(filters("Modified:yesterday"), [.date(.modified, from: day(2026, 11, 12), to: day(2026, 11, 13))])
        XCTAssertEqual(filters("modified:7d"), [.date(.modified, from: day(2026, 11, 7), to: day(2026, 11, 14))])
        XCTAssertEqual(filters("modified:<2026-11-13"), [.date(.modified, from: nil, to: day(2026, 11, 13))])
        XCTAssertEqual(filters("modified:<=2026-11"), [.date(.modified, from: nil, to: day(2026, 12, 1))])
        XCTAssertEqual(filters("modified:>2026-11-13"), [.date(.modified, from: day(2026, 11, 14), to: nil)])
        XCTAssertEqual(filters("modified:>=2026"), [.date(.modified, from: day(2026, 1, 1), to: nil)])
        XCTAssertEqual(filters("modified:2026-06-29..2026-07-25"), [.date(.modified, from: day(2026, 6, 29), to: day(2026, 7, 26))])
        XCTAssertEqual(filters("created:2026-11..today"), [.date(.created, from: day(2026, 11, 1), to: day(2026, 11, 14))])
    }

    func testAValueThatIsNotADateReadsAsItDidBefore() {
        XCTAssertEqual(Query("modified:soon", now: now, calendar: toronto).terms, [.word("modified"), .word("soon")])
        XCTAssertEqual(filters("modified:2026-02-30"), [])
        XCTAssertEqual(filters("modified:0d"), [])
        XCTAssertEqual(filters("modified:<today..2026"), [])
        XCTAssertEqual(filters("modified:2026-07-25..2026-06-29"), [])
        XCTAssertEqual(filters("created:draft", keys: ["created"]), [.property(key: "created", value: "draft")])
        XCTAssertEqual(Query("\"modified:2026\"", now: now, calendar: toronto).terms, [.phrase("modified 2026")])
        XCTAssertEqual(filters("\"modified:2026\""), [])
    }

    /// Builds an index from (path, text, modified, created) rows, dated on the Mac's own calendar.
    private func index(_ rows: [(String, String, Date, Date?)]) async -> NoteIndex {
        let index = NoteIndex()
        for (path, text, modified, created) in rows {
            let file = path as NSString
            let meta = NoteMeta(id: NoteID(relativePath: path), title: (file.lastPathComponent as NSString).deletingPathExtension, folder: file.deletingLastPathComponent, modified: modified, size: text.utf8.count, created: created)
            await index.update(meta, text: text)
        }
        return index
    }

    private func search(_ index: NoteIndex, _ query: String) async -> [String] {
        await index.search(query).map(\.id.relativePath)
    }

    func testDateFiltersFindNotesByTheirFileDatesAndMixWithWords() async {
        let mac = Calendar.current
        let index = await index([
            ("A.md", "plan alpha\n", day(2026, 11, 13, hour: 10, in: mac), day(2026, 1, 5, in: mac)),
            ("B.md", "plan beta\n", day(2026, 11, 12, hour: 10, in: mac), day(2025, 12, 31, in: mac)),
            ("C.md", "other\n", day(2026, 7, 1, hour: 9, in: mac), day(2026, 7, 1, in: mac)),
            ("D.md", "no creation date\n", day(2026, 7, 2, hour: 9, in: mac), nil),
        ])
        let onTheDay = await search(index, "modified:2026-11-13")
        XCTAssertEqual(onTheDay, ["A.md"])
        let since = await search(index, "modified:>=2026-11-12 plan")
        XCTAssertEqual(since, ["A.md", "B.md"])
        let thisYear = await search(index, "created:2026")
        XCTAssertEqual(thisYear, ["A.md", "C.md"])
        let before = await search(index, "created:<2026")
        XCTAssertEqual(before, ["B.md"])
        let range = await search(index, "modified:2026-06-29..2026-07-25")
        XCTAssertEqual(range, ["D.md", "C.md"])
    }

    func testTodayIsTheMacsToday() async {
        let index = await index([("Now.md", "now\n", Date(), Date()), ("Old.md", "old\n", Date(timeIntervalSince1970: 0), nil)])
        let today = await search(index, "modified:today")
        XCTAssertEqual(today, ["Now.md"])
    }

    /// A front matter date of the same name comes first, and one that is not a date leaves the file's.
    func testAFrontMatterDateComesAheadOfTheFilesDate() async {
        let mac = Calendar.current
        let index = await index([
            ("Kept.md", "---\ncreated: 2020-01-05\nmodified: 2021-03-04T10:00\n---\nbody\n", day(2026, 11, 13, hour: 10, in: mac), day(2026, 11, 13, in: mac)),
            ("Loose.md", "---\ncreated: someday\n---\nbody\n", day(2026, 2, 2, hour: 10, in: mac), day(2026, 2, 2, in: mac)),
            ("Edge.md", "---\ncreated: 2021-01-01\n---\nbody\n", day(2026, 3, 3, hour: 10, in: mac), day(2026, 3, 3, in: mac)),
            ("Odd.md", "---\ncreated: 2026-02-30\n---\nbody\n", day(2025, 5, 5, hour: 10, in: mac), day(2025, 5, 5, in: mac)),
        ])
        let created2020 = await search(index, "created:2020")
        XCTAssertEqual(created2020, ["Kept.md"])
        let created2026 = await search(index, "created:2026")
        XCTAssertEqual(created2026, ["Loose.md"], "2026-02-30 is not a day, so Odd.md reads its file's 2025")
        let modified = await search(index, "modified:2021-03-04")
        XCTAssertEqual(modified, ["Kept.md"])
    }

    func testTheScanReadsEachNotesCreationDate() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("SearchDateFilterTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let file = root.appendingPathComponent("A.md")
        try Data("a\n".utf8).write(to: file)
        let created = Date(timeIntervalSince1970: 1_700_000_000)
        try FileManager.default.setAttributes([.creationDate: created], ofItemAtPath: file.path)
        let scanned = try await NoteStore(root: root).scan()
        XCTAssertEqual(scanned.first?.created, created)
    }
}
