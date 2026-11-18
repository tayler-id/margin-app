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

