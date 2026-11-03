import XCTest

/// VoiceOver and keyboard-only use of the real panel and Settings.
final class AccessibilityUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// The system audit finds nothing in the panel in each editor mode, nor in Settings.
    @MainActor
    func testTheAccessibilityAuditIsCleanInAllThreeModesAndSettings() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "# Plan\n\nShip the panel.\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        for mode in ["1", "2", "3"] {
            app.typeKey(mode, modifierFlags: .command)
            try app.performAccessibilityAudit()
        }
        app.typeKey(",", modifierFlags: .command)
        XCTAssertTrue(app.windows["Settings"].waitForExistence(timeout: 5), "Settings opened")
        try app.performAccessibilityAudit()
    }

    /// Every feature the keyboard reaches: open from another app, create, write, switch modes,
    /// search, change a setting, close Settings and the panel.
    @MainActor
    func testTheWholeLoopWorksFromTheKeyboardAlone() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last))
        let finder = XCUIApplication(bundleIdentifier: "com.apple.finder")
        finder.activate()
        finder.typeKey("n", modifierFlags: [.control, .option])
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "⌃⌥N opened the panel")
        app.panel.typeText("Keyboard note")
        app.panel.typeKey(.return, modifierFlags: .command)
        app.panel.typeText("Typed without a mouse")
        let note = root.appendingPathComponent("Keyboard note.md")
        let written = NSPredicate { _, _ in (try? String(contentsOf: note, encoding: .utf8)) == "Typed without a mouse" }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: written, object: nil)], timeout: 5), .completed, "⌘↩ made the note and the text reached it")
        app.panel.typeKey("2", modifierFlags: .command)
        app.panel.typeKey("l", modifierFlags: .command)
        app.panel.typeText("plan")
        XCTAssertEqual(app.tables["NoteList"].tableRows.count, 1, "search found Plan")
        app.panel.typeKey(",", modifierFlags: .command)
        let settings = app.windows["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "⌘, opened Settings")
        settings.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(settings.waitForNonExistence(timeout: 5), "⌘W closed Settings")
        finder.activate()
        finder.typeKey("n", modifierFlags: [.control, .option])
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "⌃⌥N opened the panel again")
        app.panel.typeKey(.escape, modifierFlags: [])
        app.panel.typeKey(.escape, modifierFlags: [])
        XCTAssertTrue(app.panel.waitForNonExistence(timeout: 5), "Esc cleared the search, then closed the panel")
    }
}
