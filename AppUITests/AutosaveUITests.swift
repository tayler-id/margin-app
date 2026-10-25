import XCTest

final class AutosaveUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// Types into the editor and quits at once with ⌘Q, well inside the 400 ms autosave delay.
    /// The text reaches disk only if quit waits for the flush with .terminateLater.
    @MainActor
    func testQuitFlushesUnsavedText() throws {
        let app = try launchMargin(notes: [(path: "Quit.md", text: "start\n", modified: Date())])
        let root = try XCTUnwrap(app.launchArguments.last)
        app.open(try XCTUnwrap(URL(string: "margin://toggle")))
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        let opened = NSPredicate(format: "value CONTAINS 'start'")
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: opened, object: editor)], timeout: 5), .completed, "Quit.md opened")
        editor.click()
        editor.typeKey(.upArrow, modifierFlags: .command)
        editor.typeText("abc")
        app.typeKey("q", modifierFlags: .command)
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 5), "Margin quit")
        let saved = try String(contentsOf: URL(fileURLWithPath: root).appendingPathComponent("Quit.md"), encoding: .utf8)
        XCTAssertEqual(saved, "abcstart\n")
    }
}
