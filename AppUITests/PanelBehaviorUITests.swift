import XCTest

/// The panel in the real menu bar: outside clicks, the pin, ⌘W, Esc from the editor, and the size it reopens at.
final class PanelBehaviorUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    private func openPanel(_ app: XCUIApplication) {
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
    }

    /// 20 points left of the panel's middle, where the click reaches whatever is behind it.
    @MainActor
    private func clickOutside(_ app: XCUIApplication) {
        app.panel.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5)).withOffset(CGVector(dx: -20, dy: 0)).click()
    }

    @MainActor
    func testAnOutsideClickClosesTheUnpinnedPanelButNotAPinnedOne() throws {
        let app = try launchMargin(notes: [(path: "A.md", text: "alpha\n", modified: Date())])
        openPanel(app)
        clickOutside(app)
        XCTAssertTrue(app.panel.waitForNonExistence(timeout: 3), "an outside click closed the panel")

        openPanel(app)
        // A toggle button can read as a checkbox to accessibility, so the glyph is found by its identifier alone.
        app.panel.descendants(matching: .any)["PinButton"].firstMatch.click()
        clickOutside(app)
        sleep(1)
        XCTAssertTrue(app.panel.exists, "a pinned panel stays open")
        app.typeKey("p", modifierFlags: [.command, .control])
        clickOutside(app)
        XCTAssertTrue(app.panel.waitForNonExistence(timeout: 3), "⌃⌘P unpinned it")
    }

    @MainActor
    func testCommandWAndEscFromTheEditorCloseThePanel() throws {
        let app = try launchMargin(notes: [(path: "A.md", text: "alpha\n", modified: Date())])
        openPanel(app)
        app.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(app.panel.waitForNonExistence(timeout: 3), "⌘W closed the panel")

        openPanel(app)
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        editor.click()
        editor.typeKey(.escape, modifierFlags: [])
        XCTAssertTrue(app.panel.waitForNonExistence(timeout: 3), "Esc in the editor, with nothing open in the page, closed the panel")
    }

    @MainActor
    func testThePanelReopensAtTheSizeItWasResizedTo() throws {
        let app = try launchMargin(notes: [(path: "A.md", text: "alpha\n", modified: Date())])
        openPanel(app)
        let before = app.panel.frame.size
        let corner = app.panel.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 1)).withOffset(CGVector(dx: -2, dy: -2))
        corner.press(forDuration: 0.2, thenDragTo: corner.withOffset(CGVector(dx: 80, dy: 40)))
        let resized = app.panel.frame.size
        XCTAssertGreaterThan(resized.width, before.width + 40, "the drag widened the panel")
        app.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(app.panel.waitForNonExistence(timeout: 3))
        openPanel(app)
        XCTAssertEqual(app.panel.frame.size, resized, "the panel reopened at the resized size")
    }
}
