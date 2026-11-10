import XCTest

/// M16.2: the footer says how many notes link to the open one, a click lists them, and Enter opens one.
final class BacklinksUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testTheFooterOpensANoteThatLinksHere() throws {
        let app = try launchMargin(notes: [
            (path: "Café.md", text: "Planning, see [[Plan]].\n", modified: Date(timeIntervalSinceNow: -3600)),
            (path: "Plan.md", text: "# Plan\n", modified: Date()),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let page = app.webViews.firstMatch
        let backlinks = page.buttons["1 note links here"]
        XCTAssertTrue(backlinks.waitForExistence(timeout: 10), "Plan, the newest note, shows its backlink")
        backlinks.click()
        let row = page.staticTexts["Café"]
        XCTAssertTrue(row.waitForExistence(timeout: 5), "the list shows Café")
        app.typeKey(.return, modifierFlags: [])
        let title = app.panel.buttons["NoteTitle"]
        let opened = XCTNSPredicateExpectation(predicate: NSPredicate(format: "title == 'Café'"), object: title)
        XCTAssertEqual(XCTWaiter().wait(for: [opened], timeout: 5), .completed, "Enter opens Café")
    }
}
