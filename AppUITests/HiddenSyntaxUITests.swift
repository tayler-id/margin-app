import XCTest

/// ⌘⇧M shows and hides Markdown marks in the real app (M12b.4). XCUITest cannot read a menu
/// item's checkmark, so this reads the editor. The page's half is web/e2e/hidden-syntax.spec.ts.
final class HiddenSyntaxUITests: XCTestCase {
    @MainActor
    func testCommandShiftMShowsTheMarksAndHidesThemAgain() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "# Plan\n\nA **bold** word\n", modified: Date())])
        app.statusItems["MarginStatusItem"].click()
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "the status item opened the panel")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "the editor is on screen")
        let reads = { (mark: Bool) in
            let match = NSPredicate(format: mark ? "value CONTAINS '**bold**'" : "value CONTAINS 'A bold word'")
            return XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: match, object: editor)], timeout: 5)
        }
        XCTAssertEqual(reads(false), .completed, "on by default, so the marks away from the caret are hidden")
        app.typeKey("m", modifierFlags: [.command, .shift])
        XCTAssertEqual(reads(true), .completed, "⌘⇧M showed them")
        app.typeKey("m", modifierFlags: [.command, .shift])
        XCTAssertEqual(reads(false), .completed, "⌘⇧M hid them again")
    }
}
