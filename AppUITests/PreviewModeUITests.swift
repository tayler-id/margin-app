import XCTest

/// ⌘1, ⌘2 and ⌘3 in the real app: editor only, editor and preview, preview only.
final class PreviewModeUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testCommandOneTwoAndThreeSwitchTheMode() throws {
        let app = try launchMargin(notes: [(path: "Hello.md", text: "# Hello\n\nworld\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let web = app.webViews.firstMatch
        let editor = web.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        let preview = web.descendants(matching: .any)["Preview"]
        XCTAssertFalse(preview.exists, "editor only by default")
        app.typeKey("2", modifierFlags: .command)
        XCTAssertTrue(preview.waitForExistence(timeout: 5), "⌘2 shows the preview")
        XCTAssertTrue(editor.exists, "and keeps the editor")
        app.typeKey("3", modifierFlags: .command)
        XCTAssertTrue(editor.waitForNonExistence(timeout: 5), "⌘3 hides the editor")
        app.typeKey("1", modifierFlags: .command)
        XCTAssertTrue(preview.waitForNonExistence(timeout: 5), "⌘1 hides the preview")
    }

    /// U11: the header's Split button shows the preview beside the editor, as ⌘2 does.
    @MainActor
    func testTheSplitButtonInTheHeaderShowsThePreview() throws {
        let app = try launchMargin(notes: [(path: "Hello.md", text: "# Hello\n\nworld\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let web = app.webViews.firstMatch
        let editor = web.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        app.panel.buttons["ModeSplit"].click()
        XCTAssertTrue(web.descendants(matching: .any)["Preview"].waitForExistence(timeout: 5), "Split shows the preview")
        XCTAssertTrue(editor.exists, "and keeps the editor")
    }
}
