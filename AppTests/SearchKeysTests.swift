import AppKit
import XCTest
@testable import Margin

/// The search field's keys, sent the way the field editor sends them to its delegate.
@MainActor
final class SearchKeysTests: XCTestCase {
    private var list: NoteListController!
    private var field: NSSearchField!
    private let groceries = NoteMeta(id: NoteID(relativePath: "Groceries.md"), title: "Groceries", folder: "", modified: Date(timeIntervalSince1970: 3000), size: 1)
    private let gross = NoteMeta(id: NoteID(relativePath: "Gross.md"), title: "Gross", folder: "", modified: Date(timeIntervalSince1970: 2000), size: 1)

    override func setUp() async throws {
        list = NoteListController()
        field = NSSearchField()
        field.delegate = list
        field.stringValue = "gro"
        list.show([groceries, gross], query: "gro")
    }

    @discardableResult
    private func press(_ selector: Selector) -> Bool {
        list.control(field, textView: NSTextView(), doCommandBy: selector)
    }

    func testDownAndUpMoveTheSelectionAndShowEachNote() {
        var shown: [NoteID] = []
        list.onSelect = { shown.append($0) }
        list.select(groceries.id)
        XCTAssertTrue(press(#selector(NSResponder.moveDown(_:))), "the list takes ↓")
        XCTAssertEqual(list.tableView.selectedRow, 1)
        press(#selector(NSResponder.moveDown(_:)))
        XCTAssertEqual(list.tableView.selectedRow, 2, "the Create row is last")
        press(#selector(NSResponder.moveDown(_:)))
        XCTAssertEqual(list.tableView.selectedRow, 2, "↓ stops at the last row")
        XCTAssertTrue(press(#selector(NSResponder.moveUp(_:))), "the list takes ↑")
        XCTAssertEqual(list.tableView.selectedRow, 1)
        XCTAssertEqual(shown, [gross.id, gross.id], "each note row shows its note; the Create row shows none")
    }

    func testEnterOnANoteRowMovesFocusIntoItsEditor() {
        var activated: [NoteID] = []
        list.onActivate = { activated.append($0) }
        list.select(gross.id)
        XCTAssertTrue(press(#selector(NSResponder.insertNewline(_:))))
        XCTAssertEqual(activated, [gross.id])
    }

    func testEnterWithNothingSelectedActsOnTheFirstRow() {
        var activated: [NoteID] = []
        list.onActivate = { activated.append($0) }
        list.select(nil)
        press(#selector(NSResponder.insertNewline(_:)))
        XCTAssertEqual(activated, [groceries.id])
    }

    func testEnterOnTheCreateRowCreatesTheNote() {
        var created: [String] = []
        list.onCreate = { created.append($0) }
        list.tableView.selectRowIndexes([2], byExtendingSelection: false)
        press(#selector(NSResponder.insertNewline(_:)))
        XCTAssertEqual(created, ["gro"])
    }

    func testTheCreateRowAppearsUnlessATitleEqualsTheSearch() throws {
        XCTAssertEqual(list.createTitle, "gro")
        XCTAssertEqual(list.tableView.numberOfRows, 3)
        let row = try XCTUnwrap(list.tableView.view(atColumn: 0, row: 2, makeIfNecessary: true) as? NoteCellView)
        XCTAssertEqual(row.title.stringValue, "Create \"gro\"")
        list.show([groceries], query: "GROCERIES")
        XCTAssertNil(list.createTitle, "a title that equals the search, in any case, needs no Create row")
        XCTAssertEqual(list.tableView.numberOfRows, 1)
        list.show([groceries, gross], query: "  ")
        XCTAssertNil(list.createTitle, "blank search text offers nothing to create")
    }

    func testEscClearsTheSearchFirstThenClosesThePanel() {
        var searched: [String] = []
        var closed = 0
        list.onSearch = { searched.append($0) }
        list.onClose = { closed += 1 }
        XCTAssertTrue(press(#selector(NSResponder.cancelOperation(_:))))
        XCTAssertEqual(field.stringValue, "")
        XCTAssertEqual(searched, [""])
        XCTAssertEqual(closed, 0, "the first Esc only clears")
        press(#selector(NSResponder.cancelOperation(_:)))
        XCTAssertEqual(closed, 1)
    }

    func testOtherCommandsStayWithTheFieldEditor() {
        XCTAssertFalse(press(#selector(NSResponder.moveLeft(_:))))
    }

    func testCommandEnterCreatesANoteFromTheSearchText() {
        var created: [String] = []
        list.onCreate = { created.append($0) }
        list.createFromSearch("Groceries")
        list.createFromSearch("   ")
        XCTAssertEqual(created, ["Groceries"], "even when a note matches; blank text creates nothing")
    }

    func testCommandNEmptiesTheFieldAndAsksForATitle() {
        var searched: [String] = []
        list.onSearch = { searched.append($0) }
        field.placeholderString = "Search or create"
        list.beginNewNote(in: field)
        XCTAssertEqual([field.stringValue, field.placeholderString], ["", "Title for new note"])
        XCTAssertEqual(searched, [""], "the list shows every note again")
    }

    func testEnterAfterCommandNCreatesTheTypedTitleEvenWhenANoteHasIt() {
        var created: [String] = []
        var activated: [NoteID] = []
        list.onCreate = { created.append($0) }
        list.onActivate = { activated.append($0) }
        field.placeholderString = "Search or create"
        list.beginNewNote(in: field)
        field.stringValue = "Groceries "
        list.show([groceries], query: "Groceries ")
        XCTAssertTrue(press(#selector(NSResponder.insertNewline(_:))))
        XCTAssertEqual(created, ["Groceries"])
        XCTAssertEqual(field.placeholderString, "Search or create", "the field searches again")
        press(#selector(NSResponder.insertNewline(_:)))
        XCTAssertEqual([created.count, activated.count], [1, 1], "the next Enter opens the matching note")
    }

    func testEnterAfterCommandNWithNoTitleStillCreatesANote() {
        var created: [String] = []
        list.onCreate = { created.append($0) }
        list.beginNewNote(in: field)
        press(#selector(NSResponder.insertNewline(_:)))
        XCTAssertEqual(created, [""], "the store names a blank title Untitled")
    }

    func testEscOrLeavingTheFieldAfterCommandNGoesBackToSearching() {
        var closed = 0
        list.onClose = { closed += 1 }
        field.placeholderString = "Search or create"
        list.beginNewNote(in: field)
        XCTAssertEqual(field.placeholderString, "Title for new note")
        press(#selector(NSResponder.cancelOperation(_:)))
        XCTAssertEqual(field.placeholderString, "Search or create")
        XCTAssertEqual(closed, 0, "Esc on the empty field ends the new note and leaves the panel open")
        list.beginNewNote(in: field)
        list.controlTextDidEndEditing(Notification(name: NSControl.textDidEndEditingNotification, object: field))
        RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.05))
        XCTAssertEqual(field.placeholderString, "Search or create")
        press(#selector(NSResponder.cancelOperation(_:)))
        XCTAssertEqual(closed, 1, "and the next Esc closes as usual")
    }

    func testCommandNIsAMenuKey() throws {
        let items = MainMenu.make().items.flatMap { $0.submenu?.items ?? [] }
        let new = try XCTUnwrap(items.first { $0.keyEquivalent == "n" && $0.keyEquivalentModifierMask == .command })
        XCTAssertEqual([new.title, new.action.map(NSStringFromSelector)], ["New Note", "newNote:"])
    }

    func testCommandLAndCommandEnterAreMenuKeys() throws {
        let items = MainMenu.make().items.flatMap { $0.submenu?.items ?? [] }
        let focus = try XCTUnwrap(items.first { $0.keyEquivalent == "l" && $0.keyEquivalentModifierMask == .command })
        XCTAssertEqual(focus.action, #selector(AppDelegate.focusSearch(_:)))
        let create = try XCTUnwrap(items.first { $0.keyEquivalent == "\r" && $0.keyEquivalentModifierMask == .command })
        XCTAssertEqual(create.action, #selector(AppDelegate.createFromSearch(_:)))
    }

    func testFocusSearchPutsTheCaretInTheSearchFieldWithItsTextSelected() {
        let panel = PanelController(editor: NSTextView())
        panel.searchField.stringValue = "gro"
        panel.panel.makeFirstResponder(panel.panel.contentView?.subviews.last)
        XCTAssertNil(panel.searchField.currentEditor())
        panel.focusSearch()
        XCTAssertEqual(panel.searchField.currentEditor()?.selectedRange, NSRange(location: 0, length: 3))
    }

    func testCommandOneTwoAndThreePickTheEditorMode() throws {
        let items = MainMenu.make().items.flatMap { $0.submenu?.items ?? [] }
        let keyed = { (key: String) in items.first { $0.keyEquivalent == key && $0.keyEquivalentModifierMask == .command }?.action }
        XCTAssertEqual(keyed("1"), #selector(AppDelegate.showEditor(_:)))
        XCTAssertEqual(keyed("2"), #selector(AppDelegate.showEditorAndPreview(_:)))
        XCTAssertEqual(keyed("3"), #selector(AppDelegate.showPreview(_:)))
    }
}
