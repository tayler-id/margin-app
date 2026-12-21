import AppKit
import XCTest
@testable import Margin

/// SPEC "Panel anatomy" U8: a row's context menu acts on the row that was clicked, which need not
/// be the selected or open note.
@MainActor
final class RowMenuTests: XCTestCase {
    private var list: NoteListController!
    private var field: NSSearchField!
    private let plan = NoteMeta(id: NoteID(relativePath: "Plan.md"), title: "Plan", folder: "", modified: Date(timeIntervalSince1970: 3000), size: 1)
    private let spec = NoteMeta(id: NoteID(relativePath: "Projects/Spec.md"), title: "Spec", folder: "Projects", modified: Date(timeIntervalSince1970: 2000), size: 1)
    private let idea = NoteMeta(id: NoteID(relativePath: "Idea.md"), title: "Idea", folder: "", modified: Date(timeIntervalSince1970: 1000), size: 1)

    override func setUp() async throws {
        list = NoteListController()
        field = NSSearchField()
        field.delegate = list
        list.searchField = field
        list.show([plan, spec, idea], query: "e")
        list.select(plan.id)
    }

    private func titles(_ menu: NSMenu) -> [String] {
        menu.items.map { $0.isSeparatorItem ? "-" : $0.title }
    }

    private func perform(_ menu: NSMenu, _ title: String) {
        let index = menu.indexOfItem(withTitle: title)
        XCTAssertGreaterThanOrEqual(index, 0, "no \(title) item")
        if index >= 0 { menu.performActionForItem(at: index) }
    }

    func testEachItemActsOnTheClickedRowAndNotTheSelectedOne() throws {
        var acted: [String] = []
        list.onTogglePin = { acted.append("pin \($0.relativePath)") }
        list.onReveal = { acted.append("reveal \($0.relativePath)") }
        list.onCopyWikilink = { acted.append("copy \($0.relativePath)") }
        list.onTrash = { acted.append("trash \($0.relativePath)") }
        list.fillRowMenu(list.rowMenu, row: try XCTUnwrap(list.tableRow(of: idea.id)))
        XCTAssertEqual(titles(list.rowMenu), ["Pin Note", "Rename…", "Reveal in Finder", "Copy Wikilink", "-", "Move to Trash"])
        for title in ["Pin Note", "Reveal in Finder", "Copy Wikilink", "Move to Trash"] { perform(list.rowMenu, title) }
        XCTAssertEqual(acted, ["pin Idea.md", "reveal Idea.md", "copy Idea.md", "trash Idea.md"])
        XCTAssertEqual(list.selectedNote, plan.id, "the items leave the selection alone")
        perform(list.rowMenu, "Rename…")
        XCTAssertEqual([field.stringValue, list.selectedNote?.relativePath], ["Idea", "Idea.md"], "Rename… edits the clicked note's title")
    }

    func testARightClickOpensTheRowsMenuWithANeutralFillAndNoAccentOutline() throws {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 280, height: 400), styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = list.scrollView
        list.scrollView.layoutSubtreeIfNeeded()
        let row = try XCTUnwrap(list.tableRow(of: idea.id))
        let rect = list.tableView.rect(ofRow: row)
        let point = list.tableView.convert(NSPoint(x: rect.midX, y: rect.midY), to: nil)
        let event = try XCTUnwrap(NSEvent.mouseEvent(with: .rightMouseDown, location: point, modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
        let menu = list.tableView.menu(for: event)
        XCTAssertTrue(menu === list.rowMenu)
        XCTAssertEqual(menu?.items.first?.representedObject as? NoteID, idea.id, "the menu acts on the row under the pointer")
        XCTAssertEqual(list.tableView.clickedRow, -1, "NSTableView never marks the row, so it draws no accent outline")
        let rowView = try XCTUnwrap(list.tableView.rowView(atRow: row, makeIfNecessary: false) as? NoteRowView)
        XCTAssertTrue(rowView.isMenuTarget, "the row shows the faint fill while the menu is open")
        list.menuDidClose(list.rowMenu)
        XCTAssertFalse(rowView.isMenuTarget)
        for name in [NSAppearance.Name.aqua, .darkAqua] {
            var fill = NSColor.clear
            NSAppearance(named: name)?.performAsCurrentDrawingAppearance { fill = NoteRowView.menuTargetFill.usingColorSpace(.sRGB) ?? .clear }
            XCTAssertEqual(fill.saturationComponent, 0, "the fill is neutral in \(name.rawValue)")
            XCTAssertGreaterThan(fill.alphaComponent, 0)
        }
    }

    func testAPinnedRowOffersUnpinAndAHeaderOrTheCreateRowOffersNothing() throws {
        list.pinned = [spec.id]
        list.show([plan, spec, idea], query: "e")
        list.fillRowMenu(list.rowMenu, row: try XCTUnwrap(list.tableRow(of: spec.id)))
        XCTAssertEqual(list.rowMenu.items.first?.title, "Unpin Note")
        list.fillRowMenu(list.rowMenu, row: list.items.count - 1)
        XCTAssertEqual(list.items.last, .create("e"))
        XCTAssertEqual(titles(list.rowMenu), [], "the Create row has no menu")
        list.show([plan, spec, idea], query: "")
        XCTAssertEqual(list.items.first, .header("Pinned"))
        list.fillRowMenu(list.rowMenu, row: 0)
        XCTAssertEqual(titles(list.rowMenu), [], "a header has no menu")
    }
}
