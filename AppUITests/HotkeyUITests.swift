import XCTest

/// The global hotkey, pressed while another app is in front.
final class HotkeyUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testControlOptionNOpensTheWindowFromAnotherAppAndBringsItForward() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        let finder = XCUIApplication(bundleIdentifier: "com.apple.finder")
        finder.activate()
        XCTAssertTrue(finder.wait(for: .runningForeground, timeout: 5), "Finder is in front")
        finder.typeKey("n", modifierFlags: [.control, .option])
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "⌃⌥N opened the panel over Finder")
        XCTAssertEqual(app.panel.searchFields.firstMatch.value(forKey: "hasKeyboardFocus") as? Bool, true, "with the search field ready to type in")
        app.typeKey("n", modifierFlags: [.control, .option])
        sleep(1)
        XCTAssertTrue(app.panel.exists, "⌃⌥N again leaves the window open (M40.1)")
        finder.activate()
        XCTAssertTrue(finder.wait(for: .runningForeground, timeout: 5), "Finder is in front of the open window")
        finder.typeKey("n", modifierFlags: [.control, .option])
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 5), "⌃⌥N brought Margin's window to the front")
        app.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(app.panel.waitForNonExistence(timeout: 5), "⌘W closed it")
    }
}
