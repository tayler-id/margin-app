import AppKit
import XCTest
@testable import Margin

@MainActor
final class RelatedListTests: XCTestCase {
    private let launch = RelatedNote(id: NoteID(relativePath: "Launch.md"), title: "Launch", folder: "", snippet: "Pricing launch in May.", link: "[[Launch]]")
    private let team = RelatedNote(id: NoteID(relativePath: "Work/Team.md"), title: "Team", folder: "Work", snippet: "Ada writes code for pricing.", link: "[[Team#Roles]]")

    private func laidOut(_ notes: [RelatedNote]) -> RelatedList {
        let list = RelatedList(frame: NSRect(x: 0, y: 0, width: 248, height: 0))
        list.show(notes)
        list.layoutSubtreeIfNeeded()
        return list
    }

    private func descendants(of view: NSView) -> [NSView] {
        view.subviews + view.subviews.flatMap(descendants)
    }

    func testWithNoRowsItTakesNoHeight() {
        XCTAssertEqual(laidOut([]).fittingSize.height, 0)
        let emptied = laidOut([launch, team])
        emptied.show([])
        XCTAssertEqual(emptied.fittingSize.height, 0)
    }

    func testEachNoteIsARowNamedByItsTitleAndPassage() throws {
        let list = laidOut([launch, team])
        XCTAssertGreaterThan(list.fittingSize.height, 0)
        let rows = descendants(of: list).filter { $0.accessibilityIdentifier() == "RelatedRow" }
        XCTAssertEqual(rows.map { $0.accessibilityLabel() }, ["Launch, Pricing launch in May.", "Team, Ada writes code for pricing."])
        let header = try XCTUnwrap(descendants(of: list).compactMap { $0 as? SectionHeaderView }.first)
        XCTAssertEqual(header.label.stringValue, "RELATED")
    }

    /// M41.F1: the list takes at most two fifths of the column, and shows the rows that fit, closest first.
    func testTheRowsThatFitInTwoFifthsOfTheColumn() {
        XCTAssertEqual(RelatedList.rowsThatFit(column: 488, row: 42, chrome: 33), 3)
        XCTAssertEqual(RelatedList.rowsThatFit(column: 900, row: 42, chrome: 33), 5)
        XCTAssertEqual(RelatedList.rowsThatFit(column: 200, row: 42, chrome: 33), 1)
        XCTAssertEqual(RelatedList.rowsThatFit(column: 160, row: 42, chrome: 33), 0)
        XCTAssertEqual(RelatedList.rowsThatFit(column: .infinity, row: 42, chrome: 33), 5)
    }

    func testAShortColumnShowsTheClosestRowsThatFit() {
        let five = (1...5).map { RelatedNote(id: NoteID(relativePath: "\($0).md"), title: "Note \($0)", folder: "", snippet: "Passage \($0).", link: "[[Note \($0)]]") }
        let list = laidOut(five)
        XCTAssertEqual(rowTitles(list), ["Note 1", "Note 2", "Note 3", "Note 4", "Note 5"])
        list.columnHeight = 488
        list.layoutSubtreeIfNeeded()
        XCTAssertEqual(rowTitles(list), ["Note 1", "Note 2", "Note 3"])
        list.columnHeight = 120
        list.layoutSubtreeIfNeeded()
        XCTAssertEqual(rowTitles(list), [])
        XCTAssertEqual(list.fittingSize.height, 0)
        list.columnHeight = 900
        list.layoutSubtreeIfNeeded()
        XCTAssertEqual(rowTitles(list).count, 5)
    }

    /// The window's own height, less the search band, is the column the list shares with the notes.
    func testThePanelTellsTheListItsColumnHeight() {
        let panel = PanelController(editor: NSView(), list: NSView())
        panel.panel.setContentSize(NSSize(width: 760, height: 540))
        XCTAssertEqual(panel.related.columnHeight, 488)
        panel.panel.setContentSize(NSSize(width: 760, height: 900))
        XCTAssertEqual(panel.related.columnHeight, 848)
    }

    private func rowTitles(_ list: RelatedList) -> [String] {
        descendants(of: list).filter { $0.accessibilityIdentifier() == "RelatedRow" }.compactMap { $0.accessibilityLabel()?.components(separatedBy: ",").first }
    }

    func testLinkAndAPressReachTheirNotes() throws {
        let list = laidOut([launch, team])
        var linked: [RelatedNote] = []
        var opened: [NoteID] = []
        list.onLink = { linked.append($0) }
        list.onOpen = { opened.append($0) }
        let buttons = descendants(of: list).compactMap { $0 as? NSButton }.filter { $0.accessibilityIdentifier() == "RelatedLink" }
        XCTAssertEqual(buttons.map { $0.accessibilityLabel() }, ["Link Launch", "Link Team"])
        try XCTUnwrap(buttons.last).performClick(nil)
        XCTAssertEqual(linked, [team])
        let row = try XCTUnwrap(descendants(of: list).first { $0.accessibilityIdentifier() == "RelatedRow" })
        XCTAssertTrue(row.accessibilityPerformPress())
        XCTAssertEqual(opened, [launch.id])
    }
}

