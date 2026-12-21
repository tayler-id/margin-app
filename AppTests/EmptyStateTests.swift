import AppKit
import XCTest
@testable import Margin

/// SPEC "Panel anatomy" U12: an empty folder, a search with no match, and the Create row.
@MainActor
final class EmptyStateTests: XCTestCase {
    private let groceries = NoteMeta(id: NoteID(relativePath: "Groceries.md"), title: "Groceries", folder: "", modified: Date(timeIntervalSince1970: 3000), size: 1)

    private func window(_ view: NSView) -> NSWindow {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 400, height: 500), styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = view
        view.layoutSubtreeIfNeeded()
        return window
    }

    func testTheEmptyViewSaysWhatToDoAndNamesTheHotkeySettingsHolds() {
        let view = EmptyFolderView(hotkey: "⌘⇧M")
        XCTAssertEqual(view.title.stringValue, "No notes yet")
        XCTAssertEqual(view.title.font, NSFont.systemFont(ofSize: 15, weight: .semibold))
        XCTAssertEqual(view.title.textColor, .labelColor)
        XCTAssertEqual(view.instructionText, "Type a title above and press ↩.")
        XCTAssertEqual(view.hints.map(\.keys.keys), [["⌘", "⇧", "M"], ["⌘", "/"], ["⌘", ","]])
        XCTAssertEqual(view.hints.map(\.label.stringValue), ["Open Margin from any app", "Every shortcut", "Settings"])
        XCTAssertEqual(view.hints.first?.label.font, NSFont.systemFont(ofSize: 12))
        XCTAssertEqual(view.hints.first?.label.textColor, .secondaryLabelColor)
        XCTAssertEqual(EmptyFolderView(hotkey: AppSettings.defaultHotkey.description).hints.first?.keys.keys, ["⌃", "⌥", "N"], "the default hotkey")
        XCTAssertEqual(EmptyFolderView(hotkey: nil).hints.map(\.label.stringValue), ["Every shortcut", "Settings"], "no hotkey, no row")
    }

    func testTheEmptyViewSitsTwentyEightDownAndThirtyTwoInWithHintRowsEightApart() throws {
        let view = EmptyFolderView(hotkey: "⌃⌥N")
        view.frame = NSRect(x: 0, y: 0, width: 400, height: 500)
        let held = window(view)
        held.contentView?.layoutSubtreeIfNeeded()
        let title = view.title.convert(view.title.bounds, to: view)
        XCTAssertEqual(title.minX, 32, accuracy: 3, "32 points from the column's leading edge, less the label's own inset")
        XCTAssertEqual(view.bounds.height - title.maxY, 28, accuracy: 1)
        XCTAssertEqual(view.after.alignmentRect(forFrame: view.after.frame).minX - view.key.frame.maxX, 1, "the period sits against the keycap")
        let rows = view.hints.map { $0.label.superview?.frame ?? .zero }.sorted { $0.minY > $1.minY }
        XCTAssertEqual(rows[0].minY - rows[1].maxY, 8, accuracy: 0.5)
        XCTAssertEqual(rows[1].minY - rows[2].maxY, 8, accuracy: 0.5)
    }

    func testAnEmptyFolderSaysNoNotesInTheListAndReportsWhenItFills() {
        let list = NoteListController()
        var empties: [Bool] = []
        list.onEmptyFolder = { empties.append($0) }
        list.show([], query: "", total: 0)
        XCTAssertFalse(list.noNotes.isHidden)
        XCTAssertEqual(list.noNotes.stringValue, "No notes")
        XCTAssertEqual(list.noNotes.font, NSFont.systemFont(ofSize: 12))
        XCTAssertEqual(list.noNotes.textColor, .tertiaryLabelColor)
        XCTAssertEqual(list.footer.count.stringValue, "", "the column says No notes once")
        list.show([], query: "idea", total: 0)
        XCTAssertTrue(list.noNotes.isHidden, "typing a title shows the Create row instead")
        list.show([groceries], query: "", total: 1)
        XCTAssertTrue(list.noNotes.isHidden)
        XCTAssertEqual(empties, [true, false], "reported only when it changes, so typing keeps the view")
    }

    func testASearchWithNoMatchSaysSoAboveTheCreateRow() throws {
        let list = NoteListController()
        let held = window(list.scrollView)
        list.show([], query: "zebra", total: 5)
        list.scrollView.layoutSubtreeIfNeeded()
        XCTAssertEqual(list.items, [.noMatch("No notes match"), .create("zebra")])
        XCTAssertEqual(list.tableView.rect(ofRow: 0).height, 26)
        let cell = try XCTUnwrap(list.tableView.view(atColumn: 0, row: 0, makeIfNecessary: true) as? NoMatchView)
        XCTAssertEqual(cell.label.stringValue, "No notes match")
        XCTAssertEqual(cell.label.font, NSFont.systemFont(ofSize: 12))
        XCTAssertEqual(cell.label.textColor, .tertiaryLabelColor)
        XCTAssertEqual(list.tableView.delegate?.tableView?(list.tableView, shouldSelectRow: 0), false)
        list.follow(NoteID(relativePath: "Plan.md"))
        XCTAssertEqual(list.item(atRow: list.tableView.selectedRow), .create("zebra"), "the highlight passes over the message")
        XCTAssertEqual(list.tableView.rowView(atRow: 0, makeIfNecessary: true)?.accessibilityIdentifier(), "NoMatch")
        withExtendedLifetime(held) {}
    }

    /// M24.191: a search's problem takes the message's place, and goes when the search changes.
    func testASearchWithAProblemSaysItInPlaceOfNoMatch() throws {
        let list = NoteListController()
        let held = window(list.scrollView)
        list.show([], query: "/(/", total: 5, problem: "Invalid pattern")
        list.scrollView.layoutSubtreeIfNeeded()
        XCTAssertEqual(list.items, [.noMatch("Invalid pattern"), .create("/(/")])
        let cell = try XCTUnwrap(list.tableView.view(atColumn: 0, row: 0, makeIfNecessary: true) as? NoMatchView)
        XCTAssertEqual(cell.label.stringValue, "Invalid pattern")
        list.show([], query: "/(a)/", total: 5)
        list.scrollView.layoutSubtreeIfNeeded()
        let after = try XCTUnwrap(list.tableView.view(atColumn: 0, row: 0, makeIfNecessary: true) as? NoMatchView)
        XCTAssertEqual(after.label.stringValue, "No notes match")
        withExtendedLifetime(held) {}
    }

    func testTheCreateRowHasAPlusASemiboldTitleAndAReturnKeycap() throws {
        let list = NoteListController()
        let held = window(list.scrollView)
        list.show([groceries], query: "gro", total: 5)
        list.scrollView.layoutSubtreeIfNeeded()
        let cell = try XCTUnwrap(list.tableView.view(atColumn: 0, row: 1, makeIfNecessary: true) as? CreateCellView)
        cell.layoutSubtreeIfNeeded()
        XCTAssertEqual(cell.title.stringValue, "Create \"gro\"")
        XCTAssertEqual(cell.title.font, NSFont.systemFont(ofSize: 13, weight: .semibold))
        XCTAssertEqual(cell.title.textColor, .labelColor)
        XCTAssertEqual(cell.plus.symbolConfiguration, NSImage.SymbolConfiguration(pointSize: 13, weight: .regular))
        XCTAssertEqual(cell.plus.contentTintColor, .secondaryLabelColor)
        XCTAssertEqual(cell.keycap.keys, ["↩"])
        XCTAssertLessThan(cell.plus.frame.maxX, cell.title.frame.minX, "the plus comes first")
        XCTAssertLessThanOrEqual(cell.title.frame.maxX, cell.keycap.frame.minX, "the keycap sits at the right")
        XCTAssertEqual(cell.bounds.maxX - cell.keycap.frame.maxX, 12, accuracy: 0.5)
        withExtendedLifetime(held) {}
    }

    func testTheEmptyViewFillsTheEditorColumnAndLeavesTheListAlone() throws {
        let list = NoteListController()
        let editor = NSView()
        let panel = PanelController(editor: editor, list: list.view)
        let view = EmptyFolderView(hotkey: nil)
        panel.showEmptyFolder(view)
        let content = try XCTUnwrap(panel.panel.contentView)
        content.layoutSubtreeIfNeeded()
        XCTAssertEqual(view.frame, editor.frame, "it takes the editor's place")
        XCTAssertTrue(editor.isHidden)
        XCTAssertFalse(panel.editorSurface.isHidden, "on the solid surface")
        XCTAssertFalse(list.view.isHidden)
        panel.showEditor()
        XCTAssertTrue(editor.isHidden, "leaving first run keeps the empty view up")
        panel.hideEmptyFolder()
        XCTAssertNil(view.superview)
        XCTAssertFalse(editor.isHidden)
    }

    func testTheEmptyStateFadesInUnlessReduceMotionIsOn() {
        XCTAssertEqual(PanelMotion.fade(reduceMotion: false), 0.12)
        XCTAssertEqual(PanelMotion.fade(reduceMotion: true), 0)
    }
}
