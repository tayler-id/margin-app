import XCTest

final class ExternalChangeUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// Edits the open note's file the way another app would, and checks the editor shows it
    /// without reopening the note.
    @MainActor
    func testAnOutsideEditShowsInTheOpenNote() throws {
        let app = try launchMargin(notes: [(path: "Outside.md", text: "start\n", modified: Date())])
        let root = try XCTUnwrap(app.launchArguments.last)
        app.send("margin://toggle")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        let opened = NSPredicate(format: "value CONTAINS 'start'")
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: opened, object: editor)], timeout: 5), .completed, "Outside.md opened")
        try Data("start\nadded by the shell\n".utf8).write(to: URL(fileURLWithPath: root).appendingPathComponent("Outside.md"))
        let reloaded = NSPredicate(format: "value CONTAINS 'added by the shell'")
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: reloaded, object: editor)], timeout: 5), .completed, "the outside edit shows")
    }
}
