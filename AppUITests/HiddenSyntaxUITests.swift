import XCTest

/// ⌘⇧M switches hidden syntax and the View menu's checkmark (M12b.4). The page's half is
/// web/e2e/hidden-syntax.spec.ts.
final class HiddenSyntaxUITests: XCTestCase {
    @MainActor
    func testCommandShiftMTurnsHiddenSyntaxOffAndTheMenuLosesItsCheckmark() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "# Plan\n\nA **bold** word\n", modified: Date())])
        app.statusItems["MarginStatusItem"].click()
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "the status item opened the panel")
        let item = app.menuBars.menuItems["Hide Markdown Syntax"]
        XCTAssertTrue(item.isSelected, "on by default")
        app.typeKey("m", modifierFlags: [.command, .shift])
        XCTAssertFalse(item.isSelected, "⌘⇧M turned it off")
        app.typeKey("m", modifierFlags: [.command, .shift])
        XCTAssertTrue(item.isSelected, "⌘⇧M turned it back on")
    }
}
