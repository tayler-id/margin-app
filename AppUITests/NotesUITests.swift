import XCTest

final class NotesUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    private func editorText(_ app: XCUIApplication) -> String {
        app.webViews.firstMatch.textViews.firstMatch.value as? String ?? ""
    }

    @MainActor
    func testOpensTheMostRecentNoteThenANoteByURL() throws {
        let app = try launchMargin(notes: [
            (path: "Older.md", text: "Older note body", modified: Date(timeIntervalSince1970: 1_000_000)),
            (path: "Journal/Newest.md", text: "Newest note body", modified: Date(timeIntervalSince1970: 2_000_000)),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 2), "panel opened")
        let newest = NSPredicate(format: "value CONTAINS 'Newest note body'")
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: newest, object: app.webViews.firstMatch.textViews.firstMatch)], timeout: 5), .completed, "the most recent note opened: \(editorText(app))")

        app.send("margin://open?path=Older.md")
        let older = NSPredicate(format: "value CONTAINS 'Older note body'")
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: older, object: app.webViews.firstMatch.textViews.firstMatch)], timeout: 5), .completed, "margin://open opened Older.md: \(editorText(app))")
    }
}
