import XCTest

/// M11.6. The open panel makes Margin the active app, so dictation, the emoji picker and Writing
/// Tools reach it.
final class PanelFocusUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testMarginIsInFrontWhileThePanelIsOpenAndFinderIsAfterEsc() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        let finder = XCUIApplication(bundleIdentifier: "com.apple.finder")
        finder.activate()
        XCTAssertTrue(finder.wait(for: .runningForeground, timeout: 5), "Finder is in front")
        finder.typeKey("n", modifierFlags: [.control, .option])
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "⌃⌥N opened the panel over Finder")
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 5), "Margin is the active app while the panel is open")
        app.typeKey(.escape, modifierFlags: [])
        XCTAssertTrue(app.panel.waitForNonExistence(timeout: 5), "Esc closed the panel")
        XCTAssertTrue(finder.wait(for: .runningForeground, timeout: 5), "Finder is in front again")
    }
}
