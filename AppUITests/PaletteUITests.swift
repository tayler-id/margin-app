import XCTest

/// SPEC "Commands". Playwright covers the palette itself, so this runs the half it cannot: a native
/// command from the real menu, reached with the keyboard from the search field.
final class PaletteUITests: XCTestCase {
    @MainActor
    func testThePaletteRunsANativeCommandFromTheSearchField() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "Words\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        XCTAssertTrue(app.noteRows.firstMatch.waitForExistence(timeout: 5), "the list shows the note")
        app.typeKey("a", modifierFlags: [.command, .shift])
        let field = app.comboBoxes["Command"]
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the palette opened")
        app.typeText("show or hide")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertFalse(field.waitForExistence(timeout: 1), "the palette closed")
        XCTAssertTrue(app.noteRows.firstMatch.waitForNonExistence(timeout: 5), "Show or Hide Note List ran")
    }
}
