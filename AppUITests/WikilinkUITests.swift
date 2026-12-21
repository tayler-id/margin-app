import XCTest

/// `[[` completion and ⌘-click in the real panel: the list holds the folder's notes, Enter writes
/// the wikilink to disk, Esc closes the list before the panel, and ⌘-click opens the note.
final class WikilinkUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testCompletionWritesTheWikilinkAndCommandClickOpensItsNote() throws {
        let app = try launchMargin(notes: [
            (path: "Today.md", text: "", modified: Date()),
            (path: "Groceries.md", text: "oat milk\n", modified: Date(timeIntervalSinceNow: -60)),
        ])
        let root = try XCTUnwrap(app.launchArguments.last)
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let web = app.webViews.firstMatch
        let editor = web.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        editor.click()

        editor.typeText("[[gro")
        let option = web.descendants(matching: .any)["Groceries"].firstMatch
        XCTAssertTrue(option.waitForExistence(timeout: 5), "the list shows Groceries")
        editor.typeKey(.escape, modifierFlags: [])
        XCTAssertTrue(app.panel.exists, "Esc closed the list, not the panel")
        editor.typeKey(.delete, modifierFlags: [])
        editor.typeText("o")
        XCTAssertTrue(option.waitForExistence(timeout: 5), "the list opens again")
        editor.typeKey(.return, modifierFlags: [])

        let today = URL(fileURLWithPath: root).appendingPathComponent("Today.md")
        let linked = NSPredicate { _, _ in (try? String(contentsOf: today, encoding: .utf8)) == "[[Groceries]]" }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: linked, object: nil)], timeout: 5), .completed, "the wikilink reached disk")

        let link = web.staticTexts["Groceries"].firstMatch
        XCTAssertTrue(link.waitForExistence(timeout: 5), "the link text is on screen")
        XCUIElement.perform(withKeyModifiers: .command) { link.click() }
        let opened = NSPredicate(format: "value CONTAINS 'oat milk'")
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: opened, object: editor)], timeout: 5), .completed, "⌘-click opened Groceries.md")
    }
}
