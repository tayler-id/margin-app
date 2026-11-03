import XCTest

/// The Settings window, in the real app.
final class SettingsUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// ⌘, shows the notes folder, and Choose… switches the list to another folder.
    @MainActor
    func testCommandCommaShowsTheNotesFolderAndChooseSwitchesToAnother() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last))
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try Data("gamma\n".utf8).write(to: other.appendingPathComponent("Gamma.md"))

        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        app.typeKey(",", modifierFlags: .command)
        let settings = app.windows["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "⌘, opened Settings")
        let path = settings.staticTexts["NotesFolderPath"]
        XCTAssertTrue(path.waitForExistence(timeout: 5))
        XCTAssertTrue((path.value as? String ?? path.label).hasSuffix(root.lastPathComponent), "Settings shows the notes folder")

        settings.buttons["ChooseNotesFolder"].click()
        // Margin's own panel also reads as a dialog, so the open panel is found by its button.
        let use = app.buttons["Use Folder"]
        XCTAssertTrue(use.waitForExistence(timeout: 5), "the open panel appeared")
        app.typeKey("g", modifierFlags: [.command, .shift])
        app.typeText(other.path + "\n")
        use.click()

        let switched = NSPredicate { _, _ in (path.value as? String ?? path.label).hasSuffix(other.lastPathComponent) }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: switched, object: nil)], timeout: 5), .completed, "Settings shows the new folder")
        if !app.panel.exists { app.send("margin://toggle") }
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "the panel is open")
        let rows = app.tables["NoteList"].tableRows
        let listed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count == 1"), object: rows)
        XCTAssertEqual(XCTWaiter().wait(for: [listed], timeout: 5), .completed, "the list holds the new folder's one note")
        XCTAssertTrue(rows.firstMatch.staticTexts["Gamma"].exists, "and it is Gamma")
    }
}
