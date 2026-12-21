import XCTest

/// ⌘D turns Focus Mode on and off in the real app (M17.1). The page's half, the dimmed lines and
/// the hidden footer, is web/e2e/focus.spec.ts. This reads what native owns, the note list.
final class FocusModeUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testCommandDHidesTheNoteListAndPutsItBack() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "# Plan\n\nFirst paragraph.\n\nSecond paragraph.\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let list = app.tables["NoteList"]
        XCTAssertTrue(list.waitForExistence(timeout: 5))
        app.typeKey("d", modifierFlags: .command)
        XCTAssertTrue(list.waitForNonExistence(timeout: 5), "⌘D hid the list")
        app.typeKey("d", modifierFlags: .command)
        XCTAssertTrue(list.waitForExistence(timeout: 5), "and ⌘D again put it back")
    }
}
