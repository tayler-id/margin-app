import AppKit
import XCTest
@testable import Margin

@MainActor
final class ShortcutSheetTests: XCTestCase {
    func testEveryMenuKeyIsARowWrittenTheWayMacMenusWriteIt() throws {
        let menu = MainMenu.make()
        let rows = ShortcutSheet.rows(menu: menu, field: NoteListController.fieldShortcuts.map(\.row))
        for row in [
            ShortcutRow(keys: "⌘L", action: "Find Notes", place: "Panel"),
            ShortcutRow(keys: "⌘↩", action: "Create Note from Search", place: "Panel"),
            ShortcutRow(keys: "⇧⌘Z", action: "Redo", place: "Panel"),
            ShortcutRow(keys: "⌥⇧⌘V", action: "Paste and Match Style", place: "Panel"),
            ShortcutRow(keys: "⌘+ ⌘=", action: "Bigger", place: "Panel"),
            ShortcutRow(keys: "⌘/", action: "Keyboard Shortcuts", place: "Panel"),
        ] {
            XCTAssertTrue(rows.contains(row), "\(row)")
        }
        let keyed = menu.items.flatMap { $0.submenu?.items ?? [] }.filter { !$0.keyEquivalent.isEmpty }
        for item in keyed {
            XCTAssertTrue(rows.contains { $0.action == item.title && $0.place == "Panel" }, "\(item.title) has a row")
        }
        XCTAssertEqual(Array(rows.drop { $0.place == "Panel" }), NoteListController.fieldShortcuts.map(\.row))
    }

    /// Globe-F and ⌘⇧F sit on hidden items of their own, and Mac menus write Globe-F as fn F.
    func testFullScreenIsOneRowWithBothItsKeys() {
        let rows = ShortcutSheet.rows(menu: MainMenu.make(), field: []).filter { $0.action == "Enter Full Screen" }
        XCTAssertEqual(rows.map(\.keys), ["⌃⌘F fn F ⇧⌘F"])
    }

    func testEverySearchFieldKeyTheSheetListsIsOneTheFieldHandles() {
        let list = NoteListController()
        let field = NSSearchField()
        field.delegate = list
        for (selector, row) in NoteListController.fieldShortcuts {
            XCTAssertTrue(list.control(field, textView: NSTextView(), doCommandBy: selector), row.keys)
            XCTAssertEqual(row.place, "Search field")
        }
    }
}
