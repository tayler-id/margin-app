import Foundation
import XCTest
@testable import Margin

/// SPEC "Panel anatomy" U5: date sections for an empty search, one unnamed section in rank order
/// for any text. Toronto's clocks go forward on 8 March 2026, inside the first test's week.
final class ListSectionsTests: XCTestCase {
    private let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Toronto") ?? .gmt
        calendar.locale = Locale(identifier: "en_US")
        return calendar
    }()

    private func date(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 12, _ minute: Int = 0) -> Date {
        calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute)) ?? .distantPast
    }

    private func note(_ name: String, _ modified: Date) -> NoteMeta {
        NoteMeta(id: NoteID(relativePath: name + ".md"), title: name, folder: "", modified: modified, size: 1)
    }

    private func titled(_ sections: [ListSection]) -> [String] {
        sections.map { "\($0.title ?? "none"): " + $0.notes.map { ($0.relativePath as NSString).deletingPathExtension }.joined(separator: " ") }
    }

    func testAnEmptySearchGroupsTwelveNotesByDateWithPinnedFirst() {
        let now = date(2026, 3, 10, 10)
        let notes = [
            note("Pinned", date(2025, 6, 1)),
            note("Morning", date(2026, 3, 10, 9)),
            note("Late", date(2026, 3, 9, 23, 59)),
            note("Clocks", date(2026, 3, 8)),
            note("Week", date(2026, 3, 3)),
            note("Eight", date(2026, 3, 2)),
            note("Thirty", date(2026, 2, 8)),
            note("ThirtyOne", date(2026, 2, 7)),
            note("FirstOfFeb", date(2026, 2, 1, 0, 0)),
            note("EndOfJan", date(2026, 1, 31, 23, 59)),
            note("EndOfYear", date(2025, 12, 31, 23, 59)),
            note("Older", date(2024, 7, 1)),
        ]
        let sections = listSnapshot(notes, query: "", pinned: [NoteID(relativePath: "Pinned.md")], now: now, calendar: calendar)
        XCTAssertEqual(titled(sections), [
            "Pinned: Pinned",
            "Today: Morning",
            "Yesterday: Late",
            "Previous 7 Days: Clocks Week",
            "Previous 30 Days: Eight Thirty",
            "February: ThirtyOne FirstOfFeb",
            "January: EndOfJan",
            "2025: EndOfYear",
            "2024: Older",
        ])
    }

    func testTheThirtyDayWindowReachesIntoLastYearAndAFutureDateIsToday() {
        let now = date(2026, 1, 10)
        let notes = [
            note("Skewed", date(2026, 1, 11)),
            note("Third", date(2026, 1, 3)),
            note("Holiday", date(2025, 12, 20)),
            note("December", date(2025, 12, 1)),
        ]
        XCTAssertEqual(titled(listSnapshot(notes, query: "", pinned: [], now: now, calendar: calendar)), [
            "Today: Skewed",
            "Previous 7 Days: Third",
            "Previous 30 Days: Holiday",
            "2025: December",
        ])
    }

    func testAnEmptySectionDoesNotShowAndNoNotesMeansNoSections() {
        let now = date(2026, 3, 10)
        XCTAssertEqual(titled(listSnapshot([note("Old", date(2026, 1, 5))], query: "", pinned: [], now: now, calendar: calendar)), ["January: Old"])
        XCTAssertEqual(listSnapshot([], query: "", pinned: [], now: now, calendar: calendar), [])
        XCTAssertEqual(listSnapshot([], query: "zebra", pinned: [], now: now, calendar: calendar), [])
    }

    func testASearchShowsOneUnnamedSectionInRankOrderWithAPinnedNoteWhereItRanks() async {
        let index = NoteIndex()
        let now = date(2026, 3, 10)
        let rows = [("Groceries list", "eggs\n", 3.0), ("Plan", "buy groceries saturday\n", 0.0), ("Groceries", "milk\n", 2.0)]
        for (title, text, hoursAgo) in rows {
            await index.update(note(title, now - hoursAgo * 3600), text: text)
        }
        let ranked = await index.search("groceries")
        XCTAssertEqual(ranked.map(\.title), ["Groceries", "Groceries list", "Plan"], "rank puts the newest note last, since only its body matches")
        let sections = listSnapshot(ranked, query: "groceries", pinned: [NoteID(relativePath: "Plan.md")], now: now, calendar: calendar)
        XCTAssertEqual(titled(sections), ["none: Groceries Groceries list Plan"], "no Pinned section and no dates while searching")
    }
}

/// The list draws each section's header as its own row, which selection and the arrow keys pass over.
@MainActor
final class SectionHeaderRowTests: XCTestCase {
    private var list: NoteListController!
    private var window: NSWindow!
    private var field: NSSearchField!
    private let pinnedNote = NoteMeta(id: NoteID(relativePath: "Pinned.md"), title: "Pinned", folder: "", modified: Date(timeIntervalSince1970: 1_000_000_000), size: 1)
    private let morning = NoteMeta(id: NoteID(relativePath: "Morning.md"), title: "Morning", folder: "", modified: Date(timeIntervalSince1970: 1_800_000_000 - 3600), size: 1)
    private let dawn = NoteMeta(id: NoteID(relativePath: "Dawn.md"), title: "Dawn", folder: "", modified: Date(timeIntervalSince1970: 1_800_000_000 - 7200), size: 1)

    override func setUp() async throws {
        list = NoteListController()
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        list.calendar = calendar
        list.now = { Date(timeIntervalSince1970: 1_800_000_000) }
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 280, height: 400), styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = list.scrollView
        field = NSSearchField()
        field.delegate = list
        list.pinned = [pinnedNote.id]
        list.show([pinnedNote, morning, dawn], query: "")
        list.scrollView.layoutSubtreeIfNeeded()
    }

    private func press(_ selector: Selector) {
        _ = list.control(field, textView: NSTextView(), doCommandBy: selector)
    }

    func testHeadersAreTwentySixPointRowsWithATenPointBoldUppercaseLabel() throws {
        XCTAssertEqual(list.rows, [pinnedNote.id, morning.id, dawn.id])
        XCTAssertEqual((0..<list.tableView.numberOfRows).map { list.tableView.rect(ofRow: $0).height }, [26, 70, 26, 70, 70])
        let header = try XCTUnwrap(list.tableView.view(atColumn: 0, row: 2, makeIfNecessary: true) as? SectionHeaderView)
        let text = header.label.attributedStringValue
        XCTAssertEqual(text.string, "TODAY")
        XCTAssertEqual(text.attribute(.font, at: 0, effectiveRange: nil) as? NSFont, NSFont.boldSystemFont(ofSize: 10))
        XCTAssertEqual(text.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? NSColor, .secondaryLabelColor)
        XCTAssertEqual(try XCTUnwrap(text.attribute(.kern, at: 0, effectiveRange: nil) as? Double), 0.4, accuracy: 0.001, "tracked 0.04 em")
        XCTAssertEqual(header.accessibilityLabel(), "Today", "VoiceOver reads the title, not the capitals")
        header.layoutSubtreeIfNeeded()
        let label = header.label.alignmentRect(forFrame: header.label.frame)
        XCTAssertEqual(label.minX, 12)
        XCTAssertEqual(label.maxY - header.label.firstBaselineOffsetFromTop, 7, accuracy: 0.5, "the baseline sits 7 points above the bottom")
        let identifiers = (0..<list.tableView.numberOfRows).map { list.tableView.rowView(atRow: $0, makeIfNecessary: true)?.accessibilityIdentifier() }
        XCTAssertEqual(identifiers, ["SectionHeader", "NoteRow", "SectionHeader", "NoteRow", "NoteRow"])
        let table = list.tableView
        let selectable = (0..<table.numberOfRows).map { table.delegate?.tableView?(table, shouldSelectRow: $0) }
        XCTAssertEqual(selectable, [false, true, false, true, true])
    }

    /// The panel has no size until it first opens. Scrolling to the open note then hid the Pinned
    /// and Today headers above it, which an offscreen render of the panel showed.
    func testSelectingBeforeTheListHasASizeLeavesItAtTheTop() throws {
        let fresh = NoteListController()
        let panel = PanelController(editor: NSView(), list: fresh.view)
        let more = (0..<12).map { NoteMeta(id: NoteID(relativePath: "N\($0).md"), title: "N\($0)", folder: "", modified: morning.modified - Double($0), size: 1) }
        fresh.pinned = [pinnedNote.id]
        fresh.calendar = list.calendar
        fresh.now = list.now
        fresh.show([pinnedNote] + more, query: "")
        fresh.select(more[0].id)
        let content = try XCTUnwrap(panel.panel.contentView)
        content.layoutSubtreeIfNeeded()
        XCTAssertGreaterThan(fresh.tableView.bounds.height, fresh.scrollView.contentView.bounds.height, "the list is taller than the panel")
        XCTAssertEqual(fresh.scrollView.contentView.bounds.minY, 0, "the top of the list shows")
        XCTAssertEqual(fresh.selectedNote, more[0].id)
    }

    func testReachingASectionsFirstNoteShowsItsHeader() throws {
        window.setContentSize(NSSize(width: 280, height: 100))
        list.scrollView.layoutSubtreeIfNeeded()
        let header = list.tableView.rect(ofRow: 2)
        list.select(dawn.id)
        XCTAssertFalse(list.tableView.visibleRect.contains(header), "scrolled past the Today header")
        press(#selector(NSResponder.moveUp(_:)))
        XCTAssertEqual(list.selectedNote, morning.id)
        XCTAssertTrue(list.tableView.visibleRect.contains(header), "↑ brings the header back with its first note")
        list.select(dawn.id)
        list.select(morning.id)
        XCTAssertTrue(list.tableView.visibleRect.contains(header), "and so does following the open note")
    }

    func testTheArrowKeysAndTheFollowedNoteSkipHeaderRows() {
        var shown: [NoteID] = []
        list.onSelect = { shown.append($0) }
        list.select(dawn.id)
        XCTAssertEqual([list.selectedNote, list.tableView.selectedRow] as [AnyHashable?], [dawn.id, 4])
        list.select(pinnedNote.id)
        press(#selector(NSResponder.moveDown(_:)))
        XCTAssertEqual(list.selectedNote, morning.id, "↓ from Pinned passes over the Today header")
        press(#selector(NSResponder.moveUp(_:)))
        press(#selector(NSResponder.moveUp(_:)))
        XCTAssertEqual([list.selectedNote, list.tableView.selectedRow] as [AnyHashable?], [pinnedNote.id, 1], "↑ stops on the first note, not its header")
        XCTAssertEqual(shown, [morning.id, pinnedNote.id])
        var activated: [NoteID] = []
        list.onActivate = { activated.append($0) }
        list.select(nil)
        press(#selector(NSResponder.insertNewline(_:)))
        XCTAssertEqual(activated, [pinnedNote.id], "Return with nothing selected opens the first note")
    }
}
