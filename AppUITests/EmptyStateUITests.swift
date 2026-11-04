import XCTest

final class EmptyStateUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// U12: after the first-run question, an empty folder shows what to do, and Margin writes no
    /// welcome note. launchMargin checks the editor page, which first run hides, so this launches
    /// on its own.
    @MainActor
    func testAnEmptyFolderPickedOnFirstRunShowsTheEmptyState() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("MarginUITests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let app = XCUIApplication()
        app.launchArguments = ["-MarginFirstRun", "-MarginTrash", root.appendingPathExtension("trash").path, "-MarginNotesRoot", root.path]
        app.launch()
        addTeardownBlock { @MainActor in app.terminate() }
        if !app.panel.waitForExistence(timeout: 2) { app.send("margin://toggle") }
        let use = app.panel.buttons["UseSuggestedFolder"]
        XCTAssertTrue(use.waitForExistence(timeout: 5), "first run asks for the folder")
        use.click()
        XCTAssertTrue(app.panel.staticTexts["No notes yet"].waitForExistence(timeout: 5), "the empty view shows")
        XCTAssertTrue(app.panel.staticTexts["Every shortcut"].exists, "with its hints")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).filter { !$0.hasPrefix(".") }, [], "and no welcome note")
    }
}
