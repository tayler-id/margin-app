import XCTest

/// M12.7: ⌥⌘P pins the open note, and an empty search lists it first.
final class PinUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testOptionCommandPPinsANoteToTheTopOfTheList() throws {
        let app = try launchMargin(notes: [
            (path: "Apple.md", text: "older\n", modified: Date(timeIntervalSinceNow: -3600)),
            (path: "Banana.md", text: "newer\n", modified: Date()),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let list = app.panel.tables["NoteList"]
        XCTAssertTrue(list.waitForExistence(timeout: 5), "the list is there")
        let firstTitle = { list.noteRows.element(boundBy: 0).staticTexts.firstMatch.value as? String }
        XCTAssertEqual(firstTitle(), "Banana", "newest first before any pin")
        app.typeText("Apple")
        app.typeKey(.return, modifierFlags: [])
        app.typeKey("p", modifierFlags: [.option, .command])
        app.typeKey("l", modifierFlags: .command)
        app.typeKey(.delete, modifierFlags: [])
        let pinned = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in firstTitle() == "Apple" }, object: nil)
        XCTAssertEqual(XCTWaiter().wait(for: [pinned], timeout: 5), .completed, "the pinned note is first: \(firstTitle() ?? "none")")
    }
}
