import XCTest

final class EditorUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testEditShortcutsInTheEditor() throws {
        let app = try launchMargin(notes: [(path: "Blank.md", text: "", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 2), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        let value = { (editor.value as? String ?? "").trimmingCharacters(in: .newlines) }
        editor.click()

        editor.typeText("alpha")
        editor.typeKey("a", modifierFlags: .command)
        editor.typeText("beta")
        XCTAssertEqual(value(), "beta", "⌘A selects all")

        editor.typeKey("a", modifierFlags: .command)
        editor.typeKey("c", modifierFlags: .command)
        editor.typeKey(.rightArrow, modifierFlags: [])
        editor.typeText(" ")
        editor.typeKey("v", modifierFlags: .command)
        XCTAssertEqual(value(), "beta beta", "⌘C then ⌘V pastes")

        editor.typeKey("a", modifierFlags: .command)
        editor.typeKey("x", modifierFlags: .command)
        XCTAssertEqual(value(), "", "⌘X cuts")
        editor.typeKey("v", modifierFlags: .command)
        XCTAssertEqual(value(), "beta beta", "⌘V pastes what ⌘X cut")

        editor.typeKey("z", modifierFlags: .command)
        XCTAssertEqual(value(), "", "⌘Z undoes the paste")
        editor.typeKey("z", modifierFlags: [.command, .shift])
        XCTAssertEqual(value(), "beta beta", "⇧⌘Z redoes it")
    }
}
