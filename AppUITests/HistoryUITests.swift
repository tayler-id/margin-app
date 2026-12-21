import XCTest

/// M16.5: ⌘[ and ⌘] go back and forward through the notes opened this session.
final class HistoryUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testCommandBracketsGoBackAndForward() throws {
        let app = try launchMargin(notes: [
            (path: "Apple.md", text: "older\n", modified: Date(timeIntervalSinceNow: -3600)),
            (path: "Banana.md", text: "newer\n", modified: Date()),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let title = app.panel.buttons["NoteTitle"]
        let titled = { (name: String) in
            XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "title == %@", name), object: title)], timeout: 5)
        }
        XCTAssertEqual(titled("Banana"), .completed, "the newest note opens first")
        app.typeText("Apple")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertEqual(titled("Apple"), .completed)
        app.typeKey("[", modifierFlags: .command)
        XCTAssertEqual(titled("Banana"), .completed, "⌘[ goes back")
        app.typeKey("]", modifierFlags: .command)
        XCTAssertEqual(titled("Apple"), .completed, "⌘] goes forward")
    }
}
